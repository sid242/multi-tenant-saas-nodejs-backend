import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import { issueSocketTicket, socketTicketDto } from './socket-tickets';

export const createSocketTicket = asyncHandler(async (req, res) => {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : undefined;
  if (!token) throw AppError.unauthorized();
  try {
    const ticket = await issueSocketTicket(token, socketTicketDto.parse(req.body));
    AppResponse.ok({ token: ticket }, 'Socket connection ticket issued').send(res);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (
      error instanceof Error &&
      ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error.name)
    )
      throw AppError.unauthorized('Unable to authorize socket connection');
    throw error;
  }
});
