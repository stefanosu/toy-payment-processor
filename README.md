# Toy Payment Processor

A minimal Express/TypeScript payment processor built to explore real engineering decisions in a constrained scope. No database, no auth, no multi-currency — just charges, refunds, and idempotent retries.

## Design Decisions

Each decision was a deliberate tradeoff, not a default:

| Operation | Choice | Why |
|-----------|--------|-----|
| **Charge outcome** | Configurable random failure rate | Exercises failure paths and retry logic. A processor that always succeeds teaches nothing about idempotency. |
| **Refund model** | First-class Refund entity | Audit trail, per-refund idempotency, matches how Stripe models it. |
| **Idempotency** | Express middleware | Handled once for all routes. Handlers stay clean. Tradeoff: requires `res.json()` monkey-patching. |

See [plan.md](./plan.md) for the full design rationale and rejected alternatives.

## Quick Start

```bash
npm install
npm run dev
```

Server runs on `http://localhost:3001`.

## API

### Create a charge

```bash
curl -X POST http://localhost:3001/payments \
  -H "Content-Type: application/json" \
  -d '{"amount": 1099}'
```

### Refund a payment

```bash
curl -X POST http://localhost:3001/payments/{id}/refund \
  -H "Content-Type: application/json" \
  -d '{"amount": 500}'
```

### Idempotent requests

Add an `Idempotency-Key` header. Same key + same body = cached response replayed. Same key + different body = 422 error.

```bash
curl -X POST http://localhost:3001/payments \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: my-unique-key" \
  -d '{"amount": 1099}'
```

## Key Implementation Details

- **Money as integer cents** — `1099` = $10.99. Avoids IEEE-754 float bugs.
- **Failure simulation** — `simulateFailureRate` config (default 0.2). Set to 0 for guaranteed success.
- **No persistence** — In-memory Maps. Restart clears everything.

## Scope (Intentionally Limited)

What's not here, on purpose:
- Database / persistence
- Authentication
- Multi-currency
- Webhooks
- Async processing

The constraints force honest decisions. A toy that tries to be production-ready teaches neither thing well.
