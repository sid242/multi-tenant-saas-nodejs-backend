/**
 * Canonical platform permission keys adhering to the strict `resource:action` naming standard.
 * Platform permissions govern internal SaaS staff operations, distinct from tenant-user permissions.
 */
export const PLATFORM_PERMISSIONS = {
  BLOG_SCHEDULE: 'blog:schedule',
  BLOG_DELETE: 'blog:delete',
  BLOG_REVIEW: 'blog:review',
  BLOG_TAXONOMY: 'blog:manage_taxonomy',
  BLOG_AUTHORS: 'blog:manage_authors',
  BLOG_MEDIA: 'blog:manage_media',
  BLOG_READ: 'blog:read',
  BLOG_CREATE: 'blog:create',
  BLOG_UPDATE: 'blog:update',
  BLOG_PUBLISH: 'blog:publish',

  // Dynamic FAQs
  FAQ_READ: 'faq:read',
  FAQ_CREATE: 'faq:create',
  FAQ_UPDATE: 'faq:update',
  FAQ_PUBLISH: 'faq:publish',

  // Platform Staff Management
  STAFF_READ: 'platform_staff:read',
  STAFF_CREATE: 'platform_staff:create',
  STAFF_UPDATE: 'platform_staff:update',
  STAFF_DISABLE: 'platform_staff:disable',

  // Platform User Groups Management
  GROUPS_READ: 'platform_groups:read',
  GROUPS_CREATE: 'platform_groups:create',
  GROUPS_UPDATE: 'platform_groups:update',
  GROUPS_DELETE: 'platform_groups:delete',
  GROUPS_MANAGE_MEMBERS: 'platform_groups:manage_members',

  // Platform Roles & Permissions Catalog
  ROLES_READ: 'platform_roles:read',
  ROLES_MANAGE: 'platform_roles:manage',
  PERMISSIONS_READ: 'platform_permissions:read',

  // Platform User Administration
  USERS_READ: 'platform_users:read',
  USERS_UPDATE: 'platform_users:update',
  USERS_SUSPEND: 'platform_users:suspend',

  // RBAC Catalog Management
  RBAC_CATALOG_MANAGE: 'rbac_catalog:manage',

  // Tenant Lifecycle Oversight
  TENANTS_READ: 'tenants:read',
  TENANTS_CREATE: 'tenants:create',
  TENANTS_MANAGE: 'tenants:manage',
  TENANTS_SUSPEND: 'tenants:suspend',
  TENANTS_DELETE: 'tenants:delete',

  // Audited Customer Support Delegation
  SUPPORT_START: 'tenant_support:start',
  SUPPORT_APPROVE: 'tenant_support:approve',
  SUPPORT_END: 'tenant_support:end',
  SUPPORT_WRITE: 'tenant_support:write',
  SUPPORT_IMPERSONATE: 'tenant_support:impersonate',
  SUPPORT_END_ANY: 'tenant_support:end_any',

  // Billing & Subscriptions
  BILLING_READ: 'billing:read',
  BILLING_MANAGE: 'billing:manage',
  BILLING_GRANT_PLAN: 'billing:grant_plan',
  COUPONS_READ: 'coupons:read',
  COUPONS_CREATE: 'coupons:create',
  COUPONS_UPDATE: 'coupons:update',
  COUPONS_DELETE: 'coupons:delete',

  // Audit Logs & Diagnostics
  AUDIT_READ: 'platform_audit:read',
  HEALTH_READ: 'system_health:read',

  // Database Operations Control Plane
  DATABASE_OPERATE: 'database:operate',

  // Notifications Platform Broadcast
  NOTIFICATIONS_BROADCAST: 'notifications:broadcast',

  // Feature Flags Control Plane
  FEATURE_FLAGS_READ: 'feature_flags:read',
  FEATURE_FLAGS_MANAGE: 'feature_flags:manage',

  // Announcements & Changelog Control Plane
  ANNOUNCEMENTS_READ: 'announcements:read',
  ANNOUNCEMENTS_MANAGE: 'announcements:manage',

  // System Maintenance Control Plane
  MAINTENANCE_MANAGE: 'maintenance:manage',

  // Privacy, Legal Holds & Data Governance
  LEGAL_HOLD_READ: 'tenant_legal_hold:read',
  LEGAL_HOLD_MANAGE: 'tenant_legal_hold:manage',
  PRIVACY_MANAGE: 'platform_privacy:manage',

  // Platform Analytics & Metrics
  METRICS_READ: 'platform_metrics:read',

  // Support Tickets & Feedback Oversight
  SUPPORT_TICKETS_READ: 'support_tickets:read',
  SUPPORT_TICKETS_MANAGE: 'support_tickets:manage',
  FEEDBACK_READ: 'feedback:read',

  // Internal Platform Staff Chat
  CHAT_READ: 'platform_chat:read',
  CHAT_WRITE: 'platform_chat:write',
  CHAT_MANAGE: 'platform_chat:manage',

  // Geo Reference Data
  GEO_READ: 'geo:read',

  // Platform Task Management & Calendar (separate catalogue; same 7 keys)
  TASKS_READ: 'tasks:read',
  TASKS_CREATE: 'tasks:create',
  TASKS_UPDATE: 'tasks:update',
  TASKS_DELETE: 'tasks:delete',
  TASKS_ASSIGN: 'tasks:assign',
  TASKS_COMMENT: 'tasks:comment',
  TASKS_MANAGE: 'tasks:manage',

  // Platform Email Templates & WhatsApp Business
  EMAIL_TEMPLATES_READ: 'platform_email_templates:read',
  EMAIL_TEMPLATES_MANAGE: 'platform_email_templates:manage',
  WHATSAPP_READ: 'platform_whatsapp:read',
  WHATSAPP_MANAGE: 'platform_whatsapp:manage',
} as const;

export type PlatformPermissionKey =
  (typeof PLATFORM_PERMISSIONS)[keyof typeof PLATFORM_PERMISSIONS];

export interface PlatformPermissionDefinition {
  key: PlatformPermissionKey;
  name: string;
  description: string;
  resource: string;
  action: string;
}

export const PLATFORM_PERMISSION_CATALOGUE: PlatformPermissionDefinition[] = [
  {
    key: PLATFORM_PERMISSIONS.BLOG_AUTHORS,
    name: 'Manage blog authors',
    description: 'Manage public author profiles',
    resource: 'blog',
    action: 'manage_authors',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_MEDIA,
    name: 'Manage blog media',
    description: 'Upload and verify editorial images',
    resource: 'blog',
    action: 'manage_media',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_TAXONOMY,
    name: 'Manage blog taxonomy',
    description: 'Manage editorial categories and tags',
    resource: 'blog',
    action: 'manage_taxonomy',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_DELETE,
    name: 'Delete posts',
    description: 'Soft-delete blog posts',
    resource: 'blog',
    action: 'delete',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_REVIEW,
    name: 'Review posts',
    description: 'Approve or request editorial changes',
    resource: 'blog',
    action: 'review',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_SCHEDULE,
    name: 'Schedule blog posts',
    description: 'Schedule platform article publication',
    resource: 'blog',
    action: 'schedule',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_READ,
    name: 'View blog',
    description: 'View platform blog posts',
    resource: 'blog',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_CREATE,
    name: 'Create blog drafts',
    description: 'Create platform blog drafts',
    resource: 'blog',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_UPDATE,
    name: 'Edit blog posts',
    description: 'Edit platform blog posts',
    resource: 'blog',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.BLOG_PUBLISH,
    name: 'Publish blog posts',
    description: 'Publish, unpublish or archive blog posts',
    resource: 'blog',
    action: 'publish',
  },
  {
    key: PLATFORM_PERMISSIONS.FAQ_READ,
    name: 'View FAQs',
    description: 'View platform FAQ entries',
    resource: 'faq',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.FAQ_CREATE,
    name: 'Create FAQs',
    description: 'Create new FAQ drafts',
    resource: 'faq',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.FAQ_UPDATE,
    name: 'Edit FAQs',
    description: 'Edit and reorder FAQ entries',
    resource: 'faq',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.FAQ_PUBLISH,
    name: 'Publish FAQs',
    description: 'Publish, unpublish or archive FAQ entries',
    resource: 'faq',
    action: 'publish',
  },
  {
    key: PLATFORM_PERMISSIONS.STAFF_READ,
    name: 'View Platform Staff',
    description: 'Inspect internal SaaS staff directory, status, and assigned roles',
    resource: 'platform_staff',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.STAFF_CREATE,
    name: 'Create Platform Staff',
    description: 'Invite or provision new internal SaaS platform staff members',
    resource: 'platform_staff',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.STAFF_UPDATE,
    name: 'Update Platform Staff',
    description: 'Modify staff profiles, status, or assigned platform role',
    resource: 'platform_staff',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.STAFF_DISABLE,
    name: 'Disable Platform Staff',
    description: 'Immediately revoke staff access and suspend active sessions',
    resource: 'platform_staff',
    action: 'disable',
  },
  {
    key: PLATFORM_PERMISSIONS.GROUPS_READ,
    name: 'View Platform Groups',
    description: 'Inspect platform staff user groups and member rosters',
    resource: 'platform_groups',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.GROUPS_CREATE,
    name: 'Create Platform Group',
    description: 'Create new platform staff user groups',
    resource: 'platform_groups',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.GROUPS_UPDATE,
    name: 'Update Platform Group',
    description: 'Modify platform user group details and status',
    resource: 'platform_groups',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.GROUPS_DELETE,
    name: 'Archive Platform Group',
    description: 'Archive or soft delete platform user groups',
    resource: 'platform_groups',
    action: 'delete',
  },
  {
    key: PLATFORM_PERMISSIONS.GROUPS_MANAGE_MEMBERS,
    name: 'Manage Platform Group Members',
    description: 'Add or remove platform staff members from platform user groups',
    resource: 'platform_groups',
    action: 'manage_members',
  },
  {
    key: PLATFORM_PERMISSIONS.ROLES_READ,
    name: 'View Platform Roles',
    description: 'List internal platform staff roles and effective permissions',
    resource: 'platform_roles',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.ROLES_MANAGE,
    name: 'Manage Platform Roles',
    description: 'Create, update, or configure permission grants for platform roles',
    resource: 'platform_roles',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.PERMISSIONS_READ,
    name: 'View Permission Catalogue',
    description: 'Inspect canonical resource:action permissions catalogue',
    resource: 'platform_permissions',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.TENANTS_READ,
    name: 'View All Tenants',
    description: 'Inspect customer tenant metadata, database modes, and plans',
    resource: 'tenants',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.TENANTS_MANAGE,
    name: 'Manage & Provision Tenants',
    description:
      'Provision new tenant workspaces, configure database modes, or update tenant metadata',
    resource: 'tenants',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.TENANTS_SUSPEND,
    name: 'Suspend/Reactivate Tenants',
    description: 'Change tenant operational status between active and suspended',
    resource: 'tenants',
    action: 'suspend',
  },
  {
    key: PLATFORM_PERMISSIONS.TENANTS_DELETE,
    name: 'Close / Delete Tenants',
    description: 'Permanently close and deactivate tenant workspaces',
    resource: 'tenants',
    action: 'delete',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_START,
    name: 'Initiate Tenant Support Session',
    description: 'Start a time-bound, purpose-limited, audited customer support session',
    resource: 'tenant_support',
    action: 'start',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_APPROVE,
    name: 'Approve Tenant Support Access',
    description: 'Approve another operator’s time-bound support request',
    resource: 'tenant_support',
    action: 'approve',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_END,
    name: 'Terminate Tenant Support Session',
    description: 'Explicitly end an active support session and record the outcome',
    resource: 'tenant_support',
    action: 'end',
  },
  {
    key: PLATFORM_PERMISSIONS.BILLING_READ,
    name: 'View Billing & Subscriptions',
    description: 'Inspect tenant subscription tiers, invoices, and payment statuses',
    resource: 'billing',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.COUPONS_READ,
    name: 'View coupons',
    description: 'View discount codes',
    resource: 'coupons',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.COUPONS_CREATE,
    name: 'Create coupons',
    description: 'Create discount codes',
    resource: 'coupons',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.COUPONS_UPDATE,
    name: 'Update coupons',
    description: 'Update discount codes',
    resource: 'coupons',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.COUPONS_DELETE,
    name: 'Delete coupons',
    description: 'Delete discount codes',
    resource: 'coupons',
    action: 'delete',
  },
  {
    key: PLATFORM_PERMISSIONS.BILLING_GRANT_PLAN,
    name: 'Grant subscription plans',
    description: 'Grant trials and complimentary or permanent plans',
    resource: 'billing',
    action: 'grant_plan',
  },
  {
    key: PLATFORM_PERMISSIONS.BILLING_MANAGE,
    name: 'Manage Billing Configurations',
    description: 'Modify subscription plans, apply billing credits, or update payment config',
    resource: 'billing',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.AUDIT_READ,
    name: 'View Platform Audit Trail',
    description: 'Query security and compliance audit records across the platform',
    resource: 'platform_audit',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.HEALTH_READ,
    name: 'View System Health & Diagnostics',
    description:
      'Inspect operational health checks, BullMQ queue status, and container diagnostics',
    resource: 'system_health',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.DATABASE_OPERATE,
    name: 'Operate Tenant Databases',
    description:
      'Execute high-impact database operations: provisioning, migrations, switchovers, rollbacks, and restores',
    resource: 'database',
    action: 'operate',
  },
  {
    key: PLATFORM_PERMISSIONS.USERS_READ,
    name: 'View Global Users',
    description: 'Inspect global user identities, verification statuses, and activity',
    resource: 'platform_users',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.USERS_UPDATE,
    name: 'Update Global Users',
    description: 'Modify user profiles and metadata',
    resource: 'platform_users',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.USERS_SUSPEND,
    name: 'Suspend Global Users',
    description: 'Suspend or deactivate global customer user accounts',
    resource: 'platform_users',
    action: 'suspend',
  },
  {
    key: PLATFORM_PERMISSIONS.RBAC_CATALOG_MANAGE,
    name: 'Manage System RBAC Catalog',
    description: 'Create, update, or remove system domain modules and default permissions',
    resource: 'rbac_catalog',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.TENANTS_CREATE,
    name: 'Provision Tenants',
    description: 'Create and provision new tenant workspaces',
    resource: 'tenants',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_WRITE,
    name: 'Full Support Access',
    description: 'Execute write operations during an active tenant support delegation session',
    resource: 'tenant_support',
    action: 'write',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_IMPERSONATE,
    name: 'Impersonate Tenant Member',
    description: 'Act as a specific tenant member within an audited support session',
    resource: 'tenant_support',
    action: 'impersonate',
  },
  {
    key: PLATFORM_PERMISSIONS.SUPPORT_END_ANY,
    name: 'End Any Support Session',
    description: 'Terminate any active support session across the platform',
    resource: 'tenant_support',
    action: 'end_any',
  },
  {
    key: PLATFORM_PERMISSIONS.NOTIFICATIONS_BROADCAST,
    name: 'Broadcast System Notifications',
    description:
      'Dispatch platform-wide and targeted broadcast notifications to users and workspaces',
    resource: 'notifications',
    action: 'broadcast',
  },
  {
    key: PLATFORM_PERMISSIONS.LEGAL_HOLD_READ,
    name: 'View Tenant Legal Holds',
    description: 'Inspect active and historical legal holds on tenant workspaces',
    resource: 'tenant_legal_hold',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.LEGAL_HOLD_MANAGE,
    name: 'Manage Tenant Legal Holds',
    description: 'Place or release legal holds on tenant workspaces preventing data deletion',
    resource: 'tenant_legal_hold',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.PRIVACY_MANAGE,
    name: 'Manage Data Privacy & Deletions',
    description: 'Oversee DSAR export requests, account deletion requests, and tenant purges',
    resource: 'platform_privacy',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.METRICS_READ,
    name: 'View Platform Metrics',
    description: 'Inspect executive KPIs, MRR/ARR, tenant growth, and platform storage usage',
    resource: 'platform_metrics',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.GEO_READ,
    name: 'View Geo Reference Data',
    description:
      'Browse and filter global/national geo hierarchy, states, districts, cities, and PIN codes',
    resource: 'geo',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.CHAT_READ,
    name: 'Read Platform Chat',
    description: 'View internal platform staff channels, direct messages, and message history',
    resource: 'platform_chat',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.CHAT_WRITE,
    name: 'Send Platform Chat Messages',
    description: 'Send messages, react, share attachments, and create staff channels or DMs',
    resource: 'platform_chat',
    action: 'write',
  },
  {
    key: PLATFORM_PERMISSIONS.CHAT_MANAGE,
    name: 'Manage Platform Chat Channels',
    description: 'Manage internal platform chat channels, membership, pins, and moderation',
    resource: 'platform_chat',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_READ,
    name: 'View Platform Tasks',
    description: 'View platform tasks the visibility rules allow',
    resource: 'tasks',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_CREATE,
    name: 'Create Platform Tasks',
    description: 'Create new platform tasks',
    resource: 'tasks',
    action: 'create',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_UPDATE,
    name: 'Update Platform Tasks',
    description: 'Edit platform task details, status, and schedule',
    resource: 'tasks',
    action: 'update',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_DELETE,
    name: 'Delete Platform Tasks',
    description: 'Soft-delete and restore platform tasks',
    resource: 'tasks',
    action: 'delete',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_ASSIGN,
    name: 'Assign Platform Tasks',
    description: 'Add or remove active platform staff on tasks',
    resource: 'tasks',
    action: 'assign',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_COMMENT,
    name: 'Comment on Platform Tasks',
    description: 'Comment on visible platform tasks',
    resource: 'tasks',
    action: 'comment',
  },
  {
    key: PLATFORM_PERMISSIONS.TASKS_MANAGE,
    name: 'Manage All Platform Tasks',
    description: 'Act on all platform tasks',
    resource: 'tasks',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_READ,
    name: 'Read platform email templates',
    description: 'View platform and tenant email templates and delivery logs',
    resource: 'platform_email_templates',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.EMAIL_TEMPLATES_MANAGE,
    name: 'Manage platform email templates',
    description: 'Create, update, publish, test-send, and delete email templates',
    resource: 'platform_email_templates',
    action: 'manage',
  },
  {
    key: PLATFORM_PERMISSIONS.WHATSAPP_READ,
    name: 'Read platform WhatsApp',
    description: 'View platform and tenant WhatsApp Business accounts, templates, and messages',
    resource: 'platform_whatsapp',
    action: 'read',
  },
  {
    key: PLATFORM_PERMISSIONS.WHATSAPP_MANAGE,
    name: 'Manage platform WhatsApp',
    description: 'Connect WhatsApp accounts, manage templates, and send messages',
    resource: 'platform_whatsapp',
    action: 'manage',
  },
];

export const PLATFORM_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  SUPPORT_STAFF: 'SUPPORT_STAFF',
  BILLING_STAFF: 'BILLING_STAFF',
  TECHNICAL_SUPPORT: 'TECHNICAL_SUPPORT',
  READ_ONLY_AUDITOR: 'READ_ONLY_AUDITOR',
} as const;

export type PlatformRoleKey = (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES];

export const SYSTEM_PLATFORM_ROLES = {
  SUPER_ADMIN: {
    key: PLATFORM_ROLES.SUPER_ADMIN,
    name: 'Super Administrator',
    description: 'Full unconstrained platform control, staff lifecycle, security, and settings',
    permissions: Object.values(PLATFORM_PERMISSIONS),
  },
  SUPPORT_STAFF: {
    key: PLATFORM_ROLES.SUPPORT_STAFF,
    name: 'Customer Support Staff',
    description:
      'View tenant metadata, manage tickets, initiate controlled tenant support sessions',
    permissions: [
      PLATFORM_PERMISSIONS.TENANTS_READ,
      PLATFORM_PERMISSIONS.USERS_READ,
      PLATFORM_PERMISSIONS.SUPPORT_START,
      PLATFORM_PERMISSIONS.SUPPORT_END,
      PLATFORM_PERMISSIONS.SUPPORT_WRITE,
      PLATFORM_PERMISSIONS.AUDIT_READ,
      PLATFORM_PERMISSIONS.HEALTH_READ,
      PLATFORM_PERMISSIONS.CHAT_READ,
      PLATFORM_PERMISSIONS.CHAT_WRITE,
      PLATFORM_PERMISSIONS.TASKS_READ,
      PLATFORM_PERMISSIONS.TASKS_CREATE,
      PLATFORM_PERMISSIONS.TASKS_UPDATE,
    ],
  },
  BILLING_STAFF: {
    key: PLATFORM_ROLES.BILLING_STAFF,
    name: 'Billing & Finance Staff',
    description: 'Manage subscription tiers, invoices, and billing configurations',
    permissions: [
      PLATFORM_PERMISSIONS.TENANTS_READ,
      PLATFORM_PERMISSIONS.BILLING_READ,
      PLATFORM_PERMISSIONS.BILLING_MANAGE,
      PLATFORM_PERMISSIONS.COUPONS_READ,
      PLATFORM_PERMISSIONS.COUPONS_CREATE,
      PLATFORM_PERMISSIONS.COUPONS_UPDATE,
      PLATFORM_PERMISSIONS.COUPONS_DELETE,
      PLATFORM_PERMISSIONS.AUDIT_READ,
      PLATFORM_PERMISSIONS.CHAT_READ,
      PLATFORM_PERMISSIONS.CHAT_WRITE,
      PLATFORM_PERMISSIONS.TASKS_READ,
      PLATFORM_PERMISSIONS.TASKS_CREATE,
      PLATFORM_PERMISSIONS.TASKS_UPDATE,
    ],
  },
  TECHNICAL_SUPPORT: {
    key: PLATFORM_ROLES.TECHNICAL_SUPPORT,
    name: 'Technical Operations & Support',
    description: 'Inspect system health, diagnostics, job queues, and time-bound troubleshooting',
    permissions: [
      PLATFORM_PERMISSIONS.HEALTH_READ,
      PLATFORM_PERMISSIONS.TENANTS_READ,
      PLATFORM_PERMISSIONS.SUPPORT_START,
      PLATFORM_PERMISSIONS.SUPPORT_END,
      PLATFORM_PERMISSIONS.CHAT_READ,
      PLATFORM_PERMISSIONS.CHAT_WRITE,
      PLATFORM_PERMISSIONS.TASKS_READ,
      PLATFORM_PERMISSIONS.TASKS_CREATE,
      PLATFORM_PERMISSIONS.TASKS_UPDATE,
    ],
  },
  READ_ONLY_AUDITOR: {
    key: PLATFORM_ROLES.READ_ONLY_AUDITOR,
    name: 'Compliance & Security Auditor',
    description: 'Read-only access to audit logs, staff rosters, roles, and compliance records',
    permissions: [
      PLATFORM_PERMISSIONS.AUDIT_READ,
      PLATFORM_PERMISSIONS.STAFF_READ,
      PLATFORM_PERMISSIONS.ROLES_READ,
      PLATFORM_PERMISSIONS.PERMISSIONS_READ,
      PLATFORM_PERMISSIONS.TENANTS_READ,
      PLATFORM_PERMISSIONS.BILLING_READ,
      PLATFORM_PERMISSIONS.HEALTH_READ,
      PLATFORM_PERMISSIONS.LEGAL_HOLD_READ,
      PLATFORM_PERMISSIONS.CHAT_READ,
      PLATFORM_PERMISSIONS.GEO_READ,
      PLATFORM_PERMISSIONS.TASKS_READ,
    ],
  },
} as const;
