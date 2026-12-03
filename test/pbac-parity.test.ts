import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { boolean, pgTable, text } from 'drizzle-orm/pg-core';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import type { Policy } from '@/db/schema/access/policies';
import { compilePoliciesToSqlScope } from '@/modules/pbac/pbac.compiler';
import {
  evaluateAttributeCondition,
  evaluatePolicies,
  resolvePath,
} from '@/modules/pbac/pbac.evaluator';
import { arePolicyConditionsValid } from '@/modules/pbac/pbac.registry';
import type { ActorContext, ConditionOperator } from '@/modules/pbac/pbac.types';
import { createPolicyDto } from '@/modules/policies/policies.dto';

const rows = pgTable('pbac_parity_fixture', {
  id: text('id').primaryKey(),
  departmentId: text('departmentId'),
  status: text('status'),
  name: text('name'),
  isConfidential: boolean('isConfidential'),
});
const actor: ActorContext = {
  userId: 'user',
  memberId: 'member',
  roleKeys: [],
  departmentId: null,
};
function policy(
  conditions: unknown,
  effect: Policy['effect'] = 'allow',
  priority = 0,
  tenantId: string | null = 'tenant',
): Policy {
  return {
    id: `${effect}-${priority}`,
    name: 'Parity',
    tenantId,
    resource: 'leads',
    action: 'read',
    conditions,
    effect,
    priority,
    isActive: true,
    description: null,
    createdBy: null,
    updatedBy: null,
    createdByMemberId: null,
    updatedByMemberId: null,
    createdByStaffId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('unresolved dynamic attributes fail closed for every operator', () => {
  const operators: ConditionOperator[] = [
    '$eq',
    '$ne',
    '$in',
    '$nin',
    '$gt',
    '$gte',
    '$lt',
    '$lte',
    '$contains',
    '$startsWith',
    '$isNull',
    '$isNotNull',
  ];
  for (const operator of operators) {
    assert.equal(
      evaluateAttributeCondition(
        { attribute: 'resource.departmentId', operator, value: 'actor.departmentId' },
        { actor, resource: { departmentId: null } },
      ),
      false,
      operator,
    );
  }
  assert.equal(
    evaluateAttributeCondition(
      { attribute: 'resource.departmentId', operator: '$isNull', value: null },
      { actor, resource: { departmentId: null } },
    ),
    true,
  );
  assert.equal(resolvePath('actor.constructor', { actor }), undefined);
  assert.equal(resolvePath('actor.__proto__.userId', { actor }), undefined);
});

test('policy writes reject unregistered and prototype attributes', () => {
  for (const attribute of ['resource.missing', 'resource.__proto__', 'actor.memberId']) {
    assert.equal(
      createPolicyDto.safeParse({
        name: 'Invalid',
        resource: 'leads',
        action: 'read',
        conditions: { attribute, operator: '$eq', value: 'x' },
      }).success,
      false,
    );
  }
  assert.equal(
    arePolicyConditionsValid('leads', {
      attribute: 'resource.status',
      operator: '$eq',
      value: 'actor.attributes.constructor',
    }),
    false,
  );
});

test('SQL query scopes equal in-memory decisions against real PostgreSQL', async () => {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`CREATE TEMP TABLE "pbac_parity_fixture" (id text PRIMARY KEY, "departmentId" text, status text, name text, "isConfidential" boolean) ON COMMIT DROP`,
    );
    const records = [
      { id: 'null', departmentId: null, status: null, name: null, isConfidential: false },
      {
        id: 'open',
        departmentId: 'sales',
        status: 'OPEN',
        name: 'A_% Company',
        isConfidential: false,
      },
      {
        id: 'secret',
        departmentId: 'sales',
        status: 'CLOSED',
        name: 'Another',
        isConfidential: true,
      },
    ];
    await tx.insert(rows).values(records);
    const attr = (operator: ConditionOperator, value: string | string[] | null) => ({
      attribute: 'resource.departmentId',
      operator,
      value,
    });
    const cases: Policy[][] = [
      [],
      [policy({})],
      [policy({ always: true })],
      ...(['$eq', '$ne', '$in', '$nin', '$isNull', '$isNotNull'] as const).flatMap((operator) => [
        [policy(attr(operator, 'actor.departmentId'))],
        [policy(attr(operator, operator === '$in' || operator === '$nin' ? ['sales'] : null))],
      ]),
      [policy({ none: [attr('$eq', 'sales')] })],
      [
        policy({
          all: [
            attr('$isNotNull', null),
            {
              any: [
                { attribute: 'resource.status', operator: '$eq', value: 'OPEN' },
                { attribute: 'resource.isConfidential', operator: '$eq', value: true },
              ],
            },
          ],
        }),
      ],
      [
        policy({ always: true }, 'allow', 100),
        policy({ attribute: 'resource.isConfidential', operator: '$eq', value: true }, 'deny', 1),
      ],
      [
        policy({ always: true }, 'allow', 100),
        policy(
          { attribute: 'resource.isConfidential', operator: '$eq', value: true },
          'deny',
          1,
          null,
        ),
      ],
      [
        policy({ always: true }),
        policy({ attribute: 'resource.missing', operator: '$eq', value: 'x' }, 'deny'),
      ],
      [
        policy({ always: true }),
        policy({ none: [{ attribute: 'resource.missing', operator: '$eq', value: 'x' }] }, 'deny'),
      ],
      [policy({ attribute: 'resource.name', operator: '$contains', value: '_%' })],
    ];
    for (const departmentId of [null, 'sales']) {
      const context = { ...actor, departmentId };
      for (const policies of cases) {
        const scope = compilePoliciesToSqlScope(policies, getTableColumns(rows), context);
        for (const record of records) {
          const matches = await tx
            .select({ id: rows.id })
            .from(rows)
            .where(and(eq(rows.id, record.id), scope.sqlClause));
          assert.equal(
            matches.length > 0 && !scope.hasDenyAll,
            evaluatePolicies(policies, { actor: context, resource: record }).allowed,
            JSON.stringify({ record, policies, departmentId }),
          );
        }
      }
    }
  });
});
