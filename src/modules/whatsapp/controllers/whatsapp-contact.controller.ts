import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import * as contactRepo from '../repositories/whatsapp-contact.repository';
import { normalizePhoneNumber } from '../utils/phone-number.util';
import {
  contactConsentSchema,
  createContactSchema,
  listContactsSchema,
} from '../validators/whatsapp.dto';

export const listContacts = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const { search, limit, offset } = listContactsSchema.parse(req.valid?.query ?? req.query);
  const contacts = await contactRepo.listContacts(tenantId, search, limit, offset);
  AppResponse.ok(contacts, 'Contacts fetched successfully').send(res);
});

export const getContact = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const id = req.params.id as string;
  const contact = await contactRepo.findContactById(tenantId, id);
  if (!contact) throw AppError.notFound('Contact not found');
  AppResponse.ok(contact, 'Contact fetched successfully').send(res);
});

export const createContact = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const data = createContactSchema.parse(req.valid?.body ?? req.body);
  const contact = await contactRepo.createContact({
    ...data,
    tenantId,
    phoneNumber: normalizePhoneNumber(data.phoneNumber),
  });
  AppResponse.created(contact, 'Contact created successfully').send(res);
});

export const updateConsent = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenant!.id;
  const id = req.params.id as string;
  const data = contactConsentSchema.parse(req.valid?.body ?? req.body);
  const consent = await contactRepo.upsertConsent({
    tenantId,
    contactId: id,
    purpose: data.purpose,
    status: data.status,
    consentSource: data.consentSource ?? 'ADMIN',
  });
  const readable = await contactRepo.findContactById(tenantId, id);
  AppResponse.ok(
    readable ? consent : { contactId: id, purpose: data.purpose, status: data.status },
    'Consent updated successfully',
  ).send(res);
});
