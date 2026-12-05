import 'express';

export interface AuthenticatedUser {
  id: string;
  status?: string;
  authMethod?: string;
}

export interface AuthenticatedStaff {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string | null;
  department?: string | null;
  jobTitle?: string | null;
  roleId: string;
  roleKey: string;
  roleName?: string;
  permissions: string[];
}

export interface AuthenticatedTenant {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'TRIALING' | 'DEACTIVATED';
  plan: string;
  databaseMode?: 'shared' | 'dedicated';
  metadata?: Record<string, unknown> | null;
}

export interface TenantMembershipContext {
  id: string;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  roles: string[];
  roleIds?: string[];
  groupIds?: string[];
  groupSlugs?: string[];
  departmentId?: string | null;
  regionId?: string | null;
}

export interface PlatformSupportSessionContext {
  id: string;
  sessionId: string;
  staffId: string;
  tenantId: string;
  mode: 'TENANT_SCOPED' | 'AS_MEMBER';
  scope: 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN';
  targetUserId?: string | null;
  targetMemberId?: string | null;
  reason?: string;
  expiresAt: Date;
}

export interface ImpersonatorContext {
  userId: string;
  role: string;
  reason: string;
  sessionId: string;
}

export interface ValidatedRequestData {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

export interface AuthenticatedApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  tenantId: string;
}

declare global {
  namespace Express {
    interface Request {
      id?: string;
      user?: AuthenticatedUser;
      staff?: AuthenticatedStaff;
      staffSessionId?: string;
      apiKey?: AuthenticatedApiKey;
      supportSession?: PlatformSupportSessionContext;
      isSupportSession?: boolean;
      impersonator?: ImpersonatorContext;
      isImpersonated?: boolean;
      tenant?: AuthenticatedTenant;
      tenantId?: string;
      membership?: TenantMembershipContext;
      permissions?: string[];
      authMethod?: string;
      tokenIat?: number;
      sid?: string;
      actorContext?: import('@/modules/access/pbac/engine/pbac.types').ActorContext;
      policyScopeRequired?: { resource: string; action: string };
      policyScopeApplied?: boolean;
      db?: import('@/config/db').Database;
      valid?: ValidatedRequestData;
      rawBody?: Buffer;
      log?: import('pino').Logger;
    }
  }
}
