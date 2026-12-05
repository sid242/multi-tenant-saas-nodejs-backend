import type { Request } from 'express';
import { z } from 'zod';

import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

import { PoliciesRepository } from './policies.repository';

const policiesRepo = new PoliciesRepository();

async function policyTarget(req: Request) {
  const policyId = z.string().uuid().parse(req.params?.policyId);
  return policiesRepo.findPolicyById(req.tenant!.id, policyId);
}

export const requirePolicyList = requireResourcePolicy({
  resource: 'policies',
  action: 'read',
});

export const requirePolicyMetadataRead = requireResourcePolicy({
  resource: 'policies',
  action: 'read',
  getTargetResource: (req: Request) => ({ tenantId: req.tenant!.id }),
});

export const requirePolicyGet = requireResourcePolicy({
  resource: 'policies',
  action: 'read',
  getTargetResource: policyTarget,
});

export const requirePolicyCreate = requireResourcePolicy({
  resource: 'policies',
  action: 'create',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    tenantId: req.tenant!.id,
    createdByMemberId: req.membership?.id,
  }),
});

export const requirePolicyUpdate = requireResourcePolicy({
  resource: 'policies',
  action: 'update',
  getTargetResource: policyTarget,
});

export const requirePolicyDelete = requireResourcePolicy({
  resource: 'policies',
  action: 'delete',
  getTargetResource: policyTarget,
});
