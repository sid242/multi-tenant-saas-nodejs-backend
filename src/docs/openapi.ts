import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi';

import { bearerAuth, ErrorEnvelope, registry, SuccessEnvelope } from '@/docs/helpers';
import { registerAddressesDocs } from '@/docs/routes/addresses.docs';
import { registerAnalyticsDocs } from '@/docs/routes/analytics.docs';
import { registerAuthDocs } from '@/docs/routes/auth.docs';
import { registerAuthorizationDocs } from '@/docs/routes/authorization.docs';
import { registerChatDocs } from '@/docs/routes/chat.docs';
import { registerCouponDocs } from '@/docs/routes/coupons.docs';
import { registerEmailTemplatesDocs } from '@/docs/routes/email-templates.docs';
import { registerFilesDocs } from '@/docs/routes/files.docs';
import { registerFoundationSecurityDocs } from '@/docs/routes/foundation-security.docs';
import { registerGeoDocs } from '@/docs/routes/geo.docs';
import { registerGroupsDocs } from '@/docs/routes/groups.docs';
import { registerHealthDocs } from '@/docs/routes/health.docs';
import { registerLeadsDocs } from '@/docs/routes/leads.docs';
import { registerNotificationsDocs } from '@/docs/routes/notifications.docs';
import { registerPlatformAuthDocs } from '@/docs/routes/platform-auth.docs';
import { registerPublicApiDocs } from '@/docs/routes/public-api.docs';
import { registerRbacDocs } from '@/docs/routes/rbac.docs';
import { registerSearchDocs } from '@/docs/routes/search.docs';
import { registerSsoDocs } from '@/docs/routes/sso.docs';
import { registerTenantsDocs } from '@/docs/routes/tenants.docs';
import { registerUsersDocs } from '@/docs/routes/users.docs';
import { registerWhatsAppDocs } from '@/docs/routes/whatsapp.docs';

// ---------------------------------------------------------------------------
// Register Domain Documentation Modules
// ---------------------------------------------------------------------------
registerHealthDocs(registry);
registerUsersDocs(registry);
registerAuthDocs(registry);
registerAuthorizationDocs(registry);
registerFilesDocs(registry);
registerEmailTemplatesDocs(registry);
registerTenantsDocs(registry);
registerGroupsDocs(registry);
registerLeadsDocs(registry);
registerRbacDocs(registry);
registerGeoDocs(registry);
registerCouponDocs(registry);
registerAddressesDocs(registry);
registerAnalyticsDocs(registry);
registerWhatsAppDocs(registry);
registerNotificationsDocs(registry);
registerSearchDocs(registry);
registerChatDocs(registry);
registerSsoDocs(registry);
registerPublicApiDocs(registry);
registerPlatformAuthDocs(registry);
registerFoundationSecurityDocs(registry);

// ---------------------------------------------------------------------------
// OpenAPI Document Builder
// ---------------------------------------------------------------------------
/** Handles generate open api document. */
export function generateOpenApiDocument() {
  const generator = new OpenApiGeneratorV3(registry.definitions);

  return generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Node Scalable Foundation API',
      version: '1.0.0',
      description:
        'Production-grade RESTful API with PostgreSQL, Redis caching, BullMQ queues, AWS S3/SES, and WebSockets.',
      contact: {
        name: 'Backend Engineering Team',
      },
    },
    servers: [
      {
        url: '/',
        description: 'Current Environment Server',
      },
    ],
    tags: [
      { name: 'Auth', description: 'Authentication, registration, JWT tokens & password recovery' },
      { name: 'Users', description: 'User profile management & administrative user directory' },
      {
        name: 'Tenants',
        description: 'Multi-tenant organization lifecycle and membership management',
      },
      {
        name: 'RBAC',
        description: 'Dynamic Role-Based Access Control and custom permission assignment',
      },
      { name: 'Files', description: 'S3 direct presigned uploads, confirmation & downloads' },
      { name: 'Health', description: 'Operational liveness & readiness health probes' },
      { name: 'Geo', description: 'Administrative location reference data and geospatial queries' },
      { name: 'Addresses', description: 'User, tenant, and member physical address management' },
    ],
  });
}

export const openApiDocument = generateOpenApiDocument();

export { registry, bearerAuth, SuccessEnvelope, ErrorEnvelope };
