import { createHash } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { idempotencyStore } from '../store/idempotencyStore';

/**
 * Builds a deterministic fingerprint from the request's method, path, and
 * body. Headers are intentionally excluded — they are transport metadata, not
 * business semantics.
 */
function buildFingerprint(req: Request): string {
  const payload = `${req.method}:${req.path}:${JSON.stringify(req.body ?? {})}`;
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Idempotency middleware for POST routes.
 *
 * Behaviour:
 *   - No `Idempotency-Key` header → pass through (request is not idempotent).
 *   - Key found, fingerprint matches → replay cached response immediately.
 *   - Key found, fingerprint differs → 422 (key reused for a different request).
 *   - Key not found → monkey-patch `res.json` to capture the outgoing body,
 *     then store the record after the handler responds.
 *
 * Keys are global (no auth scope) and live forever in memory.
 */
export function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const key = req.headers['idempotency-key'];

  if (!key || typeof key !== 'string') {
    next();
    return;
  }

  const fingerprint = buildFingerprint(req);
  const existing = idempotencyStore.get(key);

  if (existing) {
    if (existing.requestFingerprint !== fingerprint) {
      res.status(422).json({
        error: 'Idempotency key reused for a different request body or path.',
      });
      return;
    }
    // Replay the original response verbatim.
    res.status(existing.responseStatus).json(existing.responseBody);
    return;
  }

  // No existing record — intercept res.json to capture the response body
  // before it is written to the wire, then persist the idempotency record.
  const originalJson = res.json.bind(res) as Response['json'];

  res.json = function (body: unknown): Response {
    idempotencyStore.set({
      key,
      requestFingerprint: fingerprint,
      responseStatus: res.statusCode,
      responseBody: body,
      createdAt: new Date().toISOString(),
    });
    return originalJson(body);
  };

  next();
}
