import { Router } from 'express';
import { idempotencyMiddleware } from '../middleware/idempotency';
import { chargeHandler } from '../handlers/charge';
import { refundHandler } from '../handlers/refund';

export const paymentsRouter = Router();

paymentsRouter.post('/', idempotencyMiddleware, chargeHandler);
paymentsRouter.post('/:id/refund', idempotencyMiddleware, refundHandler);
