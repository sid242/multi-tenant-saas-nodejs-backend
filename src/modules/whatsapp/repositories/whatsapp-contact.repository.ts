import { and, desc, eq, getTableColumns, ilike, sql } from 'drizzle-orm';

import {
  whatsAppContactConsents,
  whatsAppContacts,
  type NewWhatsAppContactConsentRecord,
  type NewWhatsAppContactRecord,
  type WhatsAppConsentPurpose,
  type WhatsAppContactConsentRecord,
  type WhatsAppContactRecord,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';
import { escapeLike } from '@/lib/utils';
import {
  enforceRelatedResourceAction,
  resourceActionFlag,
  resourcePolicyWhere,
  resourceRequest,
} from '@/modules/pbac/pbac.resource-scope';

import { WHATSAPP_PERMISSIONS as P } from '../whatsapp.permissions';
import { whatsAppOrgScope } from '../whatsapp.policy';

/**
 * Handles contact read scope.
 * @param tenantId - Input parameter.
 */
export async function contactReadScope(tenantId: string) {
  const req = resourceRequest();
  if (req && !req.permissions?.includes('*') && !req.permissions?.includes(P.CONTACT_READ))
    return sql`false`;
  return resourcePolicyWhere(
    tenantId,
    'whatsapp-contacts',
    getTableColumns(whatsAppContacts),
    'read',
  );
}

async function contactActions(tenantId: string) {
  return {
    canManageConsent: await resourceActionFlag(
      tenantId,
      'whatsapp-contacts',
      'update-consent',
      getTableColumns(whatsAppContacts),
      P.CONTACT_MANAGE,
    ),
  };
}

/**
 * Finds contact by phone number.
 * @param tenantId - Input parameter.
 * @param phoneNumber - Input parameter.
 */
export async function findContactByPhoneNumber(
  tenantId: string,
  phoneNumber: string,
): Promise<WhatsAppContactRecord | undefined> {
  const [contact] = await tenantDb()
    .select({ ...getTableColumns(whatsAppContacts), ...(await contactActions(tenantId)) })
    .from(whatsAppContacts)
    .where(
      and(
        eq(whatsAppContacts.tenantId, tenantId),
        eq(whatsAppContacts.phoneNumber, phoneNumber),
        await contactReadScope(tenantId),
      ),
    )
    .limit(1);
  return contact;
}

/**
 * Finds contact by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findContactById(
  tenantId: string,
  id: string,
): Promise<WhatsAppContactRecord | undefined> {
  const [contact] = await tenantDb()
    .select({ ...getTableColumns(whatsAppContacts), ...(await contactActions(tenantId)) })
    .from(whatsAppContacts)
    .where(
      and(
        eq(whatsAppContacts.id, id),
        eq(whatsAppContacts.tenantId, tenantId),
        await contactReadScope(tenantId),
      ),
    )
    .limit(1);
  return contact;
}

/**
 * Creates contact.
 * @param data - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function createContact(
  data: NewWhatsAppContactRecord,
  actorUserId?: string,
): Promise<WhatsAppContactRecord> {
  const actor = resourceRequest()?.user?.id ?? actorUserId;
  const createdByMemberId = await resolveActorMemberId(data.tenantId, actor, tenantDb());
  const scope = await whatsAppOrgScope(data.tenantId, actor, data);
  const values = { ...data, ...scope, createdByMemberId };
  await enforceRelatedResourceAction('whatsapp-contacts', 'create', P.CONTACT_MANAGE, values);
  const [created] = await tenantDb()
    .insert(whatsAppContacts)
    .values(values)
    .onConflictDoNothing({ target: [whatsAppContacts.tenantId, whatsAppContacts.phoneNumber] })
    .returning();
  if (!created) throw AppError.conflict('Contact could not be created');
  return created!;
}

/**
 * Lists contacts.
 * @param tenantId - Input parameter.
 * @param search - Input parameter.
 * @param limit - Input parameter.
 * @param offset - Input parameter.
 */
export async function listContacts(
  tenantId: string,
  search?: string,
  limit = 50,
  offset = 0,
): Promise<WhatsAppContactRecord[]> {
  const conditions = [eq(whatsAppContacts.tenantId, tenantId), await contactReadScope(tenantId)];
  if (search) {
    conditions.push(ilike(whatsAppContacts.displayName, `%${escapeLike(search)}%`));
  }

  return tenantDb()
    .select({ ...getTableColumns(whatsAppContacts), ...(await contactActions(tenantId)) })
    .from(whatsAppContacts)
    .where(and(...conditions))
    .orderBy(desc(whatsAppContacts.createdAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Finds consent.
 * @param tenantId - Input parameter.
 * @param contactId - Input parameter.
 * @param purpose - Input parameter.
 */
export async function findConsent(
  tenantId: string,
  contactId: string,
  purpose: WhatsAppConsentPurpose,
): Promise<WhatsAppContactConsentRecord | undefined> {
  // A hidden opt-out must never be interpreted as missing consent by a sender.
  if (resourceRequest() && !(await findContactById(tenantId, contactId)))
    throw AppError.forbidden('Contact is unavailable');
  const [consent] = await tenantDb()
    .select()
    .from(whatsAppContactConsents)
    .where(
      and(
        eq(whatsAppContactConsents.tenantId, tenantId),
        eq(whatsAppContactConsents.contactId, contactId),
        eq(whatsAppContactConsents.purpose, purpose),
      ),
    )
    .limit(1);
  return consent;
}

/**
 * Upserts consent.
 * @param data - Input parameter.
 */
export async function upsertConsent(
  data: NewWhatsAppContactConsentRecord,
): Promise<WhatsAppContactConsentRecord> {
  const [parent] = await tenantDb()
    .select()
    .from(whatsAppContacts)
    .where(
      and(eq(whatsAppContacts.tenantId, data.tenantId), eq(whatsAppContacts.id, data.contactId)),
    )
    .limit(1);
  if (!parent) throw AppError.notFound('Contact not found');
  await enforceRelatedResourceAction(
    'whatsapp-contacts',
    'update-consent',
    P.CONTACT_MANAGE,
    parent,
  );
  const actor = await resolveActorMemberId(data.tenantId, resourceRequest()?.user?.id, tenantDb());
  const now = new Date();
  const revokedAt = data.status === 'OPTED_OUT' ? now : null;
  const [record] = await tenantDb()
    .insert(whatsAppContactConsents)
    .values({
      ...data,
      createdByMemberId: actor,
      updatedByMemberId: actor,
      revokedAt,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        whatsAppContactConsents.tenantId,
        whatsAppContactConsents.contactId,
        whatsAppContactConsents.purpose,
      ],
      set: {
        status: data.status,
        consentSource: data.consentSource,
        evidenceReference: data.evidenceReference,
        revokedAt,
        consentedAt: data.status === 'OPTED_IN' ? now : sql`${whatsAppContactConsents.consentedAt}`,
        updatedByMemberId: actor,
        updatedAt: now,
      },
    })
    .returning();
  return record!;
}

/**
 * Handles opt out contact.
 * @param tenantId - Input parameter.
 * @param contactId - Input parameter.
 * @param reason - Input parameter.
 */
export async function optOutContact(
  tenantId: string,
  contactId: string,
  reason: string,
): Promise<void> {
  const purposes: WhatsAppConsentPurpose[] = ['MARKETING', 'TRANSACTIONAL', 'AUTHENTICATION'];
  for (const purpose of purposes) {
    await upsertConsent({
      tenantId,
      contactId,
      purpose,
      status: 'OPTED_OUT',
      consentSource: 'INBOUND_KEYWORD',
      evidenceReference: reason,
    });
  }
}
