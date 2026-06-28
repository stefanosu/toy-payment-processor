# Design Decisions — Before & After

Reference summary of choices made while building the toy payment processor.  
**Original design doc:** `DESIGN.md` / `plan.md`

---

## Scope (implicit — never changed)

| Area | Before (open) | After (locked) |
|------|---------------|----------------|
| Stack | Node/TypeScript + Express | Express 5, TypeScript strict, CommonJS, `ts-node-dev` |
| Storage | DB vs in-memory | **In-memory only** — `Map` stores, no persistence |
| Out of scope | Auth, multi-currency, webhooks, etc. | **Explicitly excluded** — charge, refund, idempotency only |
| Money representation | Float dollars vs integer cents | **Integer cents** — e.g. `1099` = $10.99 (no floats) |

---

## Decision 1: Charge outcome

**Your choice: Option B**

### Before (3 options on the table)

| Option | Approach | Pros | Cons |
|--------|----------|------|------|
| **A** | Instant settle — always `succeeded` | Simple, no state machine | Unrealistic; can't test failure/retry paths |
| **B** | Configurable random failure rate | Exercises failure + idempotency replay | Non-deterministic unless rate set to 0 or 1 |
| **C** | Caller sends `forceOutcome: 'succeed' \| 'fail'` | Fully deterministic tests | Test scaffolding leaks into API |

### After (what shipped)

- `paymentStore.config.simulateFailureRate` (default **0.2** = 20% failure)
- On charge: `Math.random() < simulateFailureRate` → `status: 'failed'`, else `'succeeded'`
- Tunable in `src/index.ts` (set to `0` or `1` for deterministic dev/test)
- **Endpoint:** `POST /payments` with body `{ "amount": number }`

---

## Decision 2: Refund model

**Your choice: Option B**

### Before (3 options on the table)

| Option | Approach | Pros | Cons |
|--------|----------|------|------|
| **A** | Track refunds only on `Payment` (`refundedAmount`, `status`) | Minimal storage | No refund history; hard to idempotent per refund |
| **B** | First-class `Refund` entity in separate store | Audit trail; Stripe-like; per-refund idempotency | Two sources of truth — must keep `Payment` in sync |
| **C** | Event-sourced `RefundEvent[]` on Payment | Single source of truth | Overkill for a toy |

### After (what shipped)

- Separate `refundStore`: `Map<string, Refund>` with `ref_<uuid>` IDs
- Handler writes **both** `Refund` record and mutates `Payment.refundedAmount` + `status`
- Refundable statuses: `succeeded`, `partially_refunded` only
- Over-refund rejected with 422 (no silent clamping)
- **Endpoint:** `POST /payments/:id/refund` with body `{ "amount": number }`
- **Read (added later):** `GET /payments/:id/refunds`

---

## Decision 3: Idempotency boundary

**Your choice: Option A**

### Before (3 options on the table)

| Option | Approach | Pros | Cons |
|--------|----------|------|------|
| **A** | Express middleware | Handlers stay clean; apply only to POST routes | Must monkey-patch `res.json()` to capture body |
| **B** | Inside each route handler | Explicit, no patching | Repetitive; easy to forget on new routes |
| **C** | Higher-order `withIdempotency()` wrapper | Testable without HTTP | Extra indirection |

### After (what shipped)

- `idempotencyMiddleware` on `POST /payments` and `POST /payments/:id/refund`
- Optional `Idempotency-Key` header — no header = pass through (not idempotent)
- Fingerprint: `SHA-256(method + path + JSON.stringify(body))` — headers excluded
- Key found + fingerprint match → replay cached response
- Key found + fingerprint mismatch → **422**
- Keys are global (no auth scope); live forever in memory (no TTL)

---

## Cross-cutting rules (accepted from design, not A/B/C choices)

These were documented as requirements in the design phase and implemented as specified:

| Rule | Behavior |
|------|----------|
| Invalid amounts | 422 — must be integer cents, > 0, ≤ `MAX_SAFE_INTEGER` |
| Missing payment | 404 on refund / GET by id |
| Refund failed payment | 422 |
| Idempotency replay of failed charge | Returns same failure; caller needs new key to retry |
| Error shape | `{ "error": "message" }` via `AppError` + global handler |

---

## Post-design extensions (after initial implementation)

These were **not** in the original design doc — added in a follow-up session:

| Decision | Before | After |
|----------|--------|-------|
| Read API | Write-only (`POST` only) | **Option A:** `GET /health`, `GET /payments`, `GET /payments/:id`, `GET /payments/:id/refunds` |
| API docs / browser UX | No UI; browser `GET /` → 404 | **Swagger UI** at `/api-docs`; `GET /` redirects there |
| Default port | 3000 | **3001** (3000 conflict on your machine) |
| OpenAPI spec | None | Hand-written `src/openapi/openapi.json` |

---

## Quick reference — your picks at a glance

```
Charge:      B  →  random failure rate (simulateFailureRate)
Refund:      B  →  first-class Refund entity + synced Payment state
Idempotency: A  →  Express middleware + res.json() capture
```

### Resulting architecture

```
POST /payments              → idempotencyMiddleware → chargeHandler
POST /payments/:id/refund   → idempotencyMiddleware → refundHandler
GET  /payments              → listPaymentsHandler
GET  /payments/:id          → getPaymentHandler
GET  /payments/:id/refunds  → listRefundsHandler
GET  /health                → healthHandler
GET  /api-docs              → Swagger UI
```

### Tradeoffs you accepted

1. **Charge B** — Tests need `simulateFailureRate = 0` or `1` for determinism.
2. **Refund B** — Must always update `Payment` and `Refund` together (sync risk in theory; fine in single-process sync JS).
3. **Idempotency A** — `res.json()` patching is awkward but keeps handlers unaware of idempotency.

---

## What you did *not* choose

For future reference if revisiting:

- Charge **A** or **C**
- Refund **A** or **C**
- Idempotency **B** or **C**
- Tier 3 extras: admin reset, stats dashboard, config API, automated tests (still open)
