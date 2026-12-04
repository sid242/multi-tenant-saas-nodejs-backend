import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter.js';
import { ExpressAdapter } from '@bull-board/express';
import type { Router } from 'express';

import { allQueues } from '@/queues/index';

/**
 * Handles bull board router.
 * @param basePath - Input parameter.
 */
export function bullBoardRouter(basePath = '/admin/queues'): Router {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(basePath);
  createBullBoard({
    queues: allQueues.map(
      (q) =>
        new BullMQAdapter(q) as unknown as Parameters<typeof createBullBoard>[0]['queues'][number],
    ),
    serverAdapter,
  });
  return serverAdapter.getRouter() as Router;
}
