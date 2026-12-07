import { getTableColumns } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';

import type { AttributeDataType, ResourceDefinition } from './pbac.registry';

const resourceTables = new Map<string, PgTable>();

/** Table identities are kept out of the JSON registry exposed to clients. */
export function getPolicyTable(resource: string): PgTable | undefined {
  return resourceTables.get(resource);
}

/** Derive policy attribute types from real table columns and reject unknown keys at build time. */
export function definePolicyResource<
  T extends PgTable,
  const Actions extends readonly string[],
  const Resource extends string,
>(input: {
  table: T;
  resource: Resource;
  displayName: string;
  description: string;
  actions: Actions;
  attributes: readonly (keyof T['_']['columns'] & string)[];
}): Omit<ResourceDefinition, 'resource' | 'actions'> & {
  resource: Resource;
  actions: Array<Actions[number]>;
} {
  const columns = getTableColumns(input.table);
  resourceTables.set(input.resource, input.table);
  return {
    resource: input.resource,
    displayName: input.displayName,
    description: input.description,
    actions: [...input.actions],
    attributes: input.attributes.map((key) => {
      const column = columns[key];
      if (!column) throw new Error(`Missing policy column ${input.resource}.${key}`);
      const type = column.dataType;
      if (!['string', 'number', 'boolean', 'date', 'array'].includes(type)) {
        throw new Error(`Unsupported policy column type ${input.resource}.${key}`);
      }
      return {
        name: key,
        path: `resource.${key}`,
        type: type as AttributeDataType,
        description: `${input.displayName}: ${key}`,
      };
    }),
  };
}
