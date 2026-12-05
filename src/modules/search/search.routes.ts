import { Router } from 'express';

import { searchLimiter } from '@/middleware/rate-limit';
import { validate } from '@/middleware/validate';
import { requireAuth } from '@/modules/access/guards/auth';
import { resolveTenantContext } from '@/modules/access/guards/tenant';
import { requirePolicyReadContext } from '@/modules/access/pbac/context/pbac.resource-scope';

import * as controller from './search.controller';
import { searchQueryDto } from './search.dto';

const router = Router();

router.use(requireAuth);
router.use(resolveTenantContext);
router.use(searchLimiter);
router.use(requirePolicyReadContext);

router.get('/', validate({ query: searchQueryDto }), controller.handleGlobalSearch);

export default router;
