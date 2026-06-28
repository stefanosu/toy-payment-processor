import { Router } from 'express';
import { idempotencyMiddleware } from '../middleware/idempotency';
import { chargeHandler } from '../handlers/charge';
import { refundHandler } from '../handlers/refund';
import { listPaymentsHandler } from '../handlers/listPayments';
import { getPaymentHandler } from '../handlers/getPayment';
import { listRefundsHandler } from '../handlers/listRefunds';

export const paymentsRouter = Router();

paymentsRouter.get('/', listPaymentsHandler);
paymentsRouter.get('/:id/refunds', listRefundsHandler);
paymentsRouter.get('/:id', getPaymentHandler);
paymentsRouter.post('/', idempotencyMiddleware, chargeHandler);
paymentsRouter.post('/:id/refund', idempotencyMiddleware, refundHandler);
