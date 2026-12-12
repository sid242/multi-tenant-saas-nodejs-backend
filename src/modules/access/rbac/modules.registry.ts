import { groupsModuleDefinition } from '@/modules/access/groups/groups.permissions';
import { rbacModuleDefinition } from '@/modules/access/rbac/rbac.permissions';
import { addressesModuleDefinition } from '@/modules/addresses/addresses.permissions';
import { analyticsModuleDefinition } from '@/modules/analytics/analytics.permissions';
import { auditModuleDefinition } from '@/modules/audit/audit.permissions';
import { billingModuleDefinition } from '@/modules/billing/billing.permissions';
import { chatModuleDefinition } from '@/modules/chat/chat.permissions';
import { developersModuleDefinition } from '@/modules/developers/developers.permissions';
import { emailTemplatesModuleDefinition } from '@/modules/email-templates/email-templates.permissions';
import { filesModuleDefinition } from '@/modules/files/files.permissions';
import {
  onboardingModuleDefinition,
  supportModuleDefinition,
} from '@/modules/onboarding/onboarding.permissions';
import {
  isModuleInstalled,
  optionalModuleKeys,
  optionalModules,
} from '@/modules/optional-modules/registry';
import { orgModuleDefinition } from '@/modules/organization/org.permissions';
import { tasksModuleDefinition } from '@/modules/tasks/tasks.permissions';
import {
  membersModuleDefinition,
  tenantsModuleDefinition,
} from '@/modules/tenants/tenants.permissions';
import { whatsappModuleDefinition } from '@/modules/whatsapp/whatsapp.permissions';

import type { DomainModuleDefinition } from './modules.types';

export const SYSTEM_MODULE_DEFINITIONS: DomainModuleDefinition[] = [
  filesModuleDefinition,
  emailTemplatesModuleDefinition,
  tenantsModuleDefinition,
  membersModuleDefinition,
  groupsModuleDefinition,
  orgModuleDefinition,
  billingModuleDefinition,
  rbacModuleDefinition,
  auditModuleDefinition,
  addressesModuleDefinition,
  developersModuleDefinition,
  analyticsModuleDefinition,
  onboardingModuleDefinition,
  supportModuleDefinition,
  chatModuleDefinition,
  whatsappModuleDefinition,
  tasksModuleDefinition,
  ...optionalModuleKeys.filter(isModuleInstalled).map((key) => optionalModules[key].catalog),
];

// Platform-only modules must never seed tenant permissions.
export { couponsModuleDefinition } from '@/modules/coupons/coupons.permissions';
