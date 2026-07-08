import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createTestApp, resetStores, createPayment } from './helpers';

describe('Refund Endpoint', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetStores();
  });

  describe('Partial refund sequences', () => {
    it('processes sequential partial refunds correctly (300 + 300 + 400 = 1000)', async () => {
      const payment = createPayment(1000, 'succeeded');

      // First refund: 300 cents
      const res1 = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 300 });
      expect(res1.status).toBe(201);
      expect(res1.body.amount).toBe(300);

      // Check payment status after first refund
      const check1 = await request(app).get(`/payments/${payment.id}`);
      expect(check1.body.status).toBe('partially_refunded');
      expect(check1.body.refundedAmount).toBe(300);

      // Second refund: 300 cents
      const res2 = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 300 });
      expect(res2.status).toBe(201);

      // Check payment status after second refund
      const check2 = await request(app).get(`/payments/${payment.id}`);
      expect(check2.body.status).toBe('partially_refunded');
      expect(check2.body.refundedAmount).toBe(600);

      // Third refund: 400 cents (should fully refund)
      const res3 = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 400 });
      expect(res3.status).toBe(201);

      // Check payment is fully refunded
      const check3 = await request(app).get(`/payments/${payment.id}`);
      expect(check3.body.status).toBe('refunded');
      expect(check3.body.refundedAmount).toBe(1000);
    });

    it('transitions status: succeeded → partially_refunded → refunded', async () => {
      const payment = createPayment(500, 'succeeded');

      // Initial status
      expect(payment.status).toBe('succeeded');

      // Partial refund
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 200 });

      const afterPartial = await request(app).get(`/payments/${payment.id}`);
      expect(afterPartial.body.status).toBe('partially_refunded');

      // Full refund of remaining
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 300 });

      const afterFull = await request(app).get(`/payments/${payment.id}`);
      expect(afterFull.body.status).toBe('refunded');
    });
  });

  describe('Over-refund rejection', () => {
    it('rejects refund exceeding remaining balance with 422', async () => {
      const payment = createPayment(1000, 'succeeded');

      // First refund: 600 cents
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 600 });

      // Second refund: 500 cents (only 400 remaining)
      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 500 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('500');
      expect(res.body.error).toContain('400');
    });

    it('error message includes exact remaining balance', async () => {
      const payment = createPayment(1000, 'succeeded');

      // Refund 750 cents
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 750 });

      // Try to refund 300 cents (only 250 remaining)
      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 300 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('250');
    });
  });

  describe('Boundary cases', () => {
    it('refund exactly remaining balance succeeds', async () => {
      const payment = createPayment(1000, 'succeeded');

      // Refund 600
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 600 });

      // Refund exactly 400 remaining
      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 400 });

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(400);
    });

    it('refund 1 cent over remaining balance fails', async () => {
      const payment = createPayment(1000, 'succeeded');

      // Refund 600
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 600 });

      // Try to refund 401 (1 cent over remaining 400)
      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 401 });

      expect(res.status).toBe(422);
    });

    it('multiple small refunds sum correctly (no precision loss)', async () => {
      const payment = createPayment(1000, 'succeeded');

      // 333 + 333 + 334 = 1000
      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 333 });

      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 333 });

      await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 334 });

      const check = await request(app).get(`/payments/${payment.id}`);
      expect(check.body.refundedAmount).toBe(1000);
      expect(check.body.status).toBe('refunded');
    });
  });

  describe('Invalid refund targets', () => {
    it('cannot refund failed payment → 422', async () => {
      const payment = createPayment(1000, 'failed');

      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 100 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('failed');
    });

    it('cannot refund pending payment → 422', async () => {
      const payment = createPayment(1000, 'pending');

      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 100 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('pending');
    });

    it('cannot refund already-fully-refunded payment → 422', async () => {
      const payment = createPayment(1000, 'refunded', 1000);

      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: 100 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('refunded');
    });
  });

  describe('Refund not found', () => {
    it('returns 404 for non-existent payment', async () => {
      const res = await request(app)
        .post('/payments/pay_nonexistent/refund')
        .send({ amount: 100 });

      expect(res.status).toBe(404);
    });
  });

  describe('Money precision in refunds', () => {
    it('handles large refund amounts correctly', async () => {
      const largeAmount = 100_000_000_00; // $100 million in cents
      const payment = createPayment(largeAmount, 'succeeded');

      const res = await request(app)
        .post(`/payments/${payment.id}/refund`)
        .send({ amount: largeAmount });

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(largeAmount);
    });
  });
});
