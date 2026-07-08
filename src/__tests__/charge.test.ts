import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createTestApp, resetStores, setFailureRate } from './helpers';

describe('Charge Endpoint', () => {
  const app = createTestApp();

  beforeEach(() => {
    resetStores();
  });

  describe('Integer cents enforcement', () => {
    it('rejects decimal amounts with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: 10.99 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('integer');
    });

    it('accepts integer amounts with 201', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: 1099 });

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(1099);
      expect(res.body.id).toMatch(/^pay_/);
    });
  });

  describe('Boundary validation', () => {
    it('rejects zero amount with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: 0 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('greater than 0');
    });

    it('rejects negative amount with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: -100 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('greater than 0');
    });

    it('rejects amount exceeding MAX_SAFE_INTEGER with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: Number.MAX_SAFE_INTEGER + 1 });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('maximum safe integer');
    });

    it('accepts MAX_SAFE_INTEGER as valid amount', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: Number.MAX_SAFE_INTEGER });

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(Number.MAX_SAFE_INTEGER);
    });
  });

  describe('Type validation', () => {
    it('rejects string amount with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: '1000' });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('must be a number');
    });

    it('rejects null amount with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ amount: null });

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('must be a number');
    });

    it('rejects undefined amount with 422', async () => {
      const res = await request(app)
        .post('/payments')
        .send({});

      expect(res.status).toBe(422);
      expect(res.body.error).toContain('must be a number');
    });
  });

  describe('Failure simulation determinism', () => {
    it('all charges succeed when simulateFailureRate = 0', async () => {
      setFailureRate(0);

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(app).post('/payments').send({ amount: 100 })
        )
      );

      for (const res of results) {
        expect(res.status).toBe(201);
        expect(res.body.status).toBe('succeeded');
      }
    });

    it('all charges fail when simulateFailureRate = 1', async () => {
      setFailureRate(1);

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(app).post('/payments').send({ amount: 100 })
        )
      );

      for (const res of results) {
        expect(res.status).toBe(201);
        expect(res.body.status).toBe('failed');
      }
    });

    it('failed charges still create payment records', async () => {
      setFailureRate(1);

      const res = await request(app)
        .post('/payments')
        .send({ amount: 500 });

      expect(res.status).toBe(201);
      expect(res.body.id).toMatch(/^pay_/);
      expect(res.body.amount).toBe(500);
      expect(res.body.status).toBe('failed');
      expect(res.body.createdAt).toBeDefined();
    });
  });

  describe('Money precision', () => {
    it('handles large amounts correctly (millions of cents)', async () => {
      const largeAmount = 100_000_000_00; // $100 million in cents

      const res = await request(app)
        .post('/payments')
        .send({ amount: largeAmount });

      expect(res.status).toBe(201);
      expect(res.body.amount).toBe(largeAmount);
    });
  });
});
