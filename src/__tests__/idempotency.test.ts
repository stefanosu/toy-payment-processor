import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createTestApp, resetStores } from './helpers';

describe('Idempotency Middleware', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetStores();
  });

  describe('Replay correctness', () => {
    it('same key + same body returns identical response', async () => {
      const idempotencyKey = 'test-key-1';
      const body = { amount: 1000 };

      // First request
      const res1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send(body);

      expect(res1.status).toBe(201);
      const payment1 = res1.body;

      // Second request with same key and body
      const res2 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send(body);

      expect(res2.status).toBe(201);
      const payment2 = res2.body;

      // Should return identical response
      expect(payment2.id).toBe(payment1.id);
      expect(payment2.amount).toBe(payment1.amount);
      expect(payment2.status).toBe(payment1.status);
      expect(payment2.createdAt).toBe(payment1.createdAt);
      expect(payment2.updatedAt).toBe(payment1.updatedAt);
    });

    it('cached response replayed without re-executing handler', async () => {
      const idempotencyKey = 'test-key-replay';
      const body = { amount: 500 };

      // First request
      const res1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send(body);

      const originalId = res1.body.id;

      // Multiple subsequent requests should all return the same ID
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/payments')
          .set('Idempotency-Key', idempotencyKey)
          .send(body);

        expect(res.body.id).toBe(originalId);
      }

      // Verify only one payment was created (check list endpoint)
      const listRes = await request(app).get('/payments');
      const payments = listRes.body.data.filter(
        (p: { id: string }) => p.id === originalId
      );
      expect(payments.length).toBe(1);
    });
  });

  describe('Mismatch rejection', () => {
    it('same key + different amount returns 422', async () => {
      const idempotencyKey = 'test-key-mismatch-amount';

      // First request
      await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 1000 });

      // Second request with same key but different amount
      const res = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 2000 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('reused');
    });

    it('same key + different path returns 422', async () => {
      const idempotencyKey = 'test-key-mismatch-path';

      // First request - create a payment
      const createRes = await request(app)
        .post('/payments')
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 1000 });

      const paymentId = createRes.body.id;

      // Second request with same key but different path (refund)
      const res = await request(app)
        .post(`/payments/${paymentId}/refund`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ amount: 100 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('reused');
    });
  });

  describe('No key behavior', () => {
    it('requests without Idempotency-Key create new resources each time', async () => {
      const body = { amount: 100 };

      // Multiple requests without idempotency key
      const res1 = await request(app).post('/payments').send(body);
      const res2 = await request(app).post('/payments').send(body);
      const res3 = await request(app).post('/payments').send(body);

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);
      expect(res3.status).toBe(201);

      // Each should have a unique ID
      expect(res1.body.id).not.toBe(res2.body.id);
      expect(res2.body.id).not.toBe(res3.body.id);
      expect(res1.body.id).not.toBe(res3.body.id);
    });
  });

  describe('Edge cases', () => {
    it('empty string key is treated as no key (creates new resources)', async () => {
      const body = { amount: 100 };

      const res1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', '')
        .send(body);

      const res2 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', '')
        .send(body);

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);
      expect(res1.body.id).not.toBe(res2.body.id);
    });

    it('very long keys work correctly', async () => {
      const longKey = 'a'.repeat(1000);
      const body = { amount: 100 };

      const res1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', longKey)
        .send(body);

      expect(res1.status).toBe(201);

      const res2 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', longKey)
        .send(body);

      expect(res2.status).toBe(201);
      expect(res2.body.id).toBe(res1.body.id);
    });

    it('different keys with same body create separate resources', async () => {
      const body = { amount: 100 };

      const res1 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', 'key-a')
        .send(body);

      const res2 = await request(app)
        .post('/payments')
        .set('Idempotency-Key', 'key-b')
        .send(body);

      expect(res1.status).toBe(201);
      expect(res2.status).toBe(201);
      expect(res1.body.id).not.toBe(res2.body.id);
    });

    it('idempotency works for refund endpoint too', async () => {
      // Create a payment first
      const paymentRes = await request(app)
        .post('/payments')
        .send({ amount: 1000 });
      const paymentId = paymentRes.body.id;

      const refundKey = 'refund-idempotency-key';
      const refundBody = { amount: 200 };

      // First refund
      const ref1 = await request(app)
        .post(`/payments/${paymentId}/refund`)
        .set('Idempotency-Key', refundKey)
        .send(refundBody);

      expect(ref1.status).toBe(201);
      const refundId = ref1.body.id;

      // Same key, same body - should return cached response
      const ref2 = await request(app)
        .post(`/payments/${paymentId}/refund`)
        .set('Idempotency-Key', refundKey)
        .send(refundBody);

      expect(ref2.status).toBe(201);
      expect(ref2.body.id).toBe(refundId);

      // Verify only one refund was created
      const refundsRes = await request(app).get(
        `/payments/${paymentId}/refunds`
      );
      expect(refundsRes.body.data.length).toBe(1);
    });
  });
});
