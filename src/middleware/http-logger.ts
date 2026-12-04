import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pinoHttp } from 'pino-http';

import { logger } from '@/config/logger';

type LoggableRequest = IncomingMessage & {
  id?: string | number | object;
  user?: { id?: string };
  tenant?: { id?: string };
  staff?: { id?: string };
  supportSession?: { staffId?: string };
  isSupportSession?: boolean;
};

/**
 * Retrieves log custom props.
 * @param req - Input parameter.
 */
export function getLogCustomProps(req: IncomingMessage): Record<string, unknown> {
  const typedReq = req as LoggableRequest;
  return {
    userId: typedReq.user?.id,
    tenantId: typedReq.tenant?.id,
    staffId: typedReq.staff?.id ?? typedReq.supportSession?.staffId,
    isSupportSession: Boolean(typedReq.isSupportSession),
  };
}

export const httpLogger = pinoHttp({
  logger,
  // Reuse the LB/proxy request id when present so a request can be traced across services.
  genReqId: (req: IncomingMessage, res: ServerResponse): string => {
    const id = (req.headers['x-request-id'] as string) || randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  autoLogging: {
    ignore: (req: IncomingMessage) =>
      Boolean(
        req.url?.startsWith('/health') || req.url === '/metrics' || req.url?.startsWith('/docs'),
      ),
  },
  customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) =>
    err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
  serializers: {
    req: (req: LoggableRequest) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
  },
  customProps: getLogCustomProps,
});
