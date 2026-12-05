import { Router } from 'express';

import * as whatsAppWebhookController from './whatsapp-webhook.controller';

const router: Router = Router();

router.get('/whatsapp', whatsAppWebhookController.verifyWebhook);
router.post('/whatsapp', whatsAppWebhookController.handleWebhook);

export default router;
