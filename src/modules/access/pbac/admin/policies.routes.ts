import { Router } from 'express';

import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { requirePermission } from '@/modules/access/guards/rbac';
import { requireTenant } from '@/modules/access/guards/tenant';

import * as controller from './policies.controller';
import * as dto from './policies.dto';
import {
  requirePolicyCreate,
  requirePolicyDelete,
  requirePolicyGet,
  requirePolicyList,
  requirePolicyMetadataRead,
  requirePolicyUpdate,
} from './policies.guard';

const router: Router = Router();

// All policy routes require user authentication and tenant resolution
router.use(requireAuth, requireTenant);

// Policy CRUD
router.get(
  '/',
  requirePermission('roles:read'),
  requirePolicyList,
  validate({ query: dto.listPoliciesQueryDto }),
  controller.listPolicies,
);

router.post(
  '/',
  requirePermission('roles:update'),
  requirePolicyCreate,
  validate({ body: dto.createPolicyDto }),
  controller.createPolicy,
);

// PBAC Registry (for dynamic UI builder)
router.get(
  '/registry',
  requirePermission('roles:read'),
  requirePolicyMetadataRead,
  controller.getPolicyRegistry,
);

// Policy Templates (expands into normal Policy rows)
router.post(
  '/from-template',
  requirePermission('roles:update'),
  requirePolicyCreate,
  validate({ body: dto.createPolicyFromTemplateDto }),
  controller.createPolicyFromTemplate,
);

// PBAC Dry-Run Evaluation (for UI test panel)
router.post(
  '/evaluate',
  requirePermission('roles:read'),
  requirePolicyMetadataRead,
  validate({ body: dto.evaluatePolicyDto }),
  controller.evaluateDryRun,
);

router.get(
  '/:policyId',
  requirePermission('roles:read'),
  validate({ params: dto.policyIdParamDto }),
  requirePolicyGet,
  controller.getPolicy,
);

router.patch(
  '/:policyId',
  requirePermission('roles:update'),
  validate({ params: dto.policyIdParamDto, body: dto.updatePolicyDto }),
  requirePolicyUpdate,
  controller.updatePolicy,
);

router.delete(
  '/:policyId',
  requirePermission('roles:delete'),
  validate({ params: dto.policyIdParamDto }),
  requirePolicyDelete,
  controller.deletePolicy,
);

// Role-Policy Associations
router.post(
  '/:policyId/roles/:roleId',
  requirePermission('roles:update'),
  validate({ params: dto.policyRoleParamDto }),
  requirePolicyUpdate,
  controller.attachPolicyToRole,
);

router.delete(
  '/:policyId/roles/:roleId',
  requirePermission('roles:update'),
  validate({ params: dto.policyRoleParamDto }),
  requirePolicyUpdate,
  controller.detachPolicyFromRole,
);

router.get(
  '/roles/:roleId',
  requirePermission('roles:read'),
  validate({ params: dto.roleIdParamDto }),
  requirePolicyMetadataRead,
  controller.getPoliciesForRole,
);

export default router;
