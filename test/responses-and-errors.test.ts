import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';

import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { errorHandler } from '@/middleware/error';

test('wrapped unique violations return safe 409 envelopes without database internals', () => {
  let status = 0;
  let body: unknown;
  const response = {
    status(value: number) {
      status = value;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
  } as unknown as Response;
  const cause = Object.assign(new Error('private database detail'), {
    code: '23505',
    constraint: 'User_email_unique',
  });
  errorHandler(
    new Error('private SQL', { cause }),
    { id: 'request-123' } as Request,
    response,
    (() => {}) as NextFunction,
  );
  assert.equal(status, 409);
  assert.equal((body as { error: { code: string } }).error.code, 'CONFLICT');
  assert.ok(!JSON.stringify(body).includes('private'));
  assert.ok(!JSON.stringify(body).includes('User_email_unique'));
});

test('cyclic causes terminate and a real database outage remains a 500', () => {
  const cause: { cause?: unknown; code: string } = { code: 'ECONNREFUSED' };
  cause.cause = cause;
  let status = 0;
  const response = {
    status(value: number) {
      status = value;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  errorHandler(cause, {} as Request, response, (() => {}) as NextFunction);
  assert.equal(status, 500);
});

test('AppResponse.ok returns 200 envelope with requestId', () => {
  const response = AppResponse.ok({ id: '123', name: 'Alice' }, 'Fetched profile');
  const json = response.toJSON('req-abc-123');

  assert.equal(response.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.message, 'Fetched profile');
  assert.deepEqual(json.data, { id: '123', name: 'Alice' });
  assert.equal(json.requestId, 'req-abc-123');
});

test('AppResponse.created returns 201 envelope with meta and requestId', () => {
  const response = AppResponse.created({ id: '456' }, 'Created resource', { version: 1 });
  const json = response.toJSON('req-xyz-789');

  assert.equal(response.status, 201);
  assert.equal(json.success, true);
  assert.equal(json.message, 'Created resource');
  assert.deepEqual(json.data, { id: '456' });
  assert.deepEqual(json.meta, { version: 1 });
  assert.equal(json.requestId, 'req-xyz-789');
});

test('AppError static constructors produce correct status codes and codes', () => {
  const badReq = AppError.badRequest('Invalid fields', { field: 'name' });
  assert.equal(badReq.status, 400);
  assert.equal(badReq.code, 'BAD_REQUEST');
  assert.deepEqual(badReq.details, { field: 'name' });

  const unauthorized = AppError.unauthorized('Token expired');
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.code, 'UNAUTHORIZED');

  const forbidden = AppError.forbidden();
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.code, 'FORBIDDEN');

  const notFound = AppError.notFound();
  assert.equal(notFound.status, 404);
  assert.equal(notFound.code, 'NOT_FOUND');

  const conflict = AppError.conflict('Email taken');
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, 'CONFLICT');
});
