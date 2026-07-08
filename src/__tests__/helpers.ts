import express, { Request, Response, NextFunction } from 'express';
import { paymentsRouter } from '../routes/payments';
import { paymentStore } from '../store/paymentStore';
import { refundStore } from '../store/refundStore';
import { idempotencyStore } from '../store/idempotencyStore';
import { AppError } from '../errors/AppError';
import { Payment, PaymentStatus } from '../models/payment';
import { randomUUID } from 'crypto';

/**
 * Reset all stores between tests to ensure isolation.
 */
export function resetStores(): void {
  paymentStore._reset();
  refundStore._reset();
  idempotencyStore._reset();
  paymentStore.config.simulateFailureRate = 0;
}

/**
 * Create a test Express app instance with all routes configured.
 * Does not call listen() — suitable for supertest.
 */
export function createTestApp(): express.Express {
  const app = express();
  app.use(express.json());

  app.use('/payments', paymentsRouter);

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Unexpected error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

/**
 * Helper to create a payment directly in the store with a known state.
 * Useful for setting up test preconditions.
 */
export function createPayment(
  amount: number,
  status: PaymentStatus = 'succeeded',
  refundedAmount = 0,
): Payment {
  const now = new Date().toISOString();
  const payment: Payment = {
    id: `pay_${randomUUID()}`,
    amount,
    status,
    refundedAmount,
    createdAt: now,
    updatedAt: now,
  };
  paymentStore.set(payment);
  return payment;
}

/**
 * Set the failure simulation rate for testing.
 */
export function setFailureRate(rate: number): void {
  paymentStore.config.simulateFailureRate = rate;
}
