---
name: Toy Payment Processor Design
overview: Design a minimal Express/TypeScript payment processor with charge, refund, and idempotent retry handling using in-memory storage only. No DB, no auth, no multi-currency.
todos:
  - id: decide-charge
    content: "DECIDED: Charge B — configurable random failure rate"
    status: pending
  - id: decide-refund
    content: "DECIDED: Refund B — first-class Refund entity"
    status: pending
  - id: decide-idempotency
    content: "DECIDED: Idempotency A — Express middleware with res.json() interception"
    status: pending
  - id: scaffold
    content: "Scaffold src/ directory: models, store, errors, routes, handlers, middleware"
    status: completed
  - id: implement-charge
    content: Implement POST /payments — validation, simulateFailureRate config, Payment creation
    status: completed
  - id: implement-refund
    content: Implement POST /payments/:id/refund — first-class Refund entity, sync Payment state
    status: completed
  - id: implement-idempotency
    content: Implement idempotencyMiddleware — fingerprint, short-circuit replay, res.json() capture
    status: completed
  - id: wire-express
    content: Wire routes + middleware into Express app in src/index.ts
    status: completed
isProject: false
---

# Toy Payment Processor — Design Plan

Express 5 is already in `package.json`. The stack is TypeScript strict mode, CommonJS, `ts-node-dev` for dev. Everything below lives in `src/`.

---

## Core Data Models

### Payment

The central entity. Every charge creates one.

```typescript
type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded' | 'partially_refunded';

interface Payment {
  id: string;                  // e.g. "pay_<uuid>"
  amount: number;              // integer cents — avoids float hell
  status: PaymentStatus;
  refundedAmount: number;      // cumulative cents refunded
  createdAt: string;           // ISO timestamp
  updatedAt: string;
}
```

**Key decision — amount as integer cents vs float:**
- Storing cents as integers (`1099` = $10.99) eliminates IEEE-754 rounding bugs. This is not optional in fintech, even for a toy.

### Idempotency Key Record

Sits in a separate in-memory map, keyed by the caller-supplied idempotency key.

```typescript
interface IdempotencyRecord {
  key: string;
  requestFingerprint: string;  // hash of method + path + body
  responseStatus: number;
  responseBody: unknown;
  createdAt: string;
}
```

### Refund

Two design options differ on whether this is a first-class entity (see below). Minimal form:

```typescript
interface Refund {
  id: string;              // "ref_<uuid>"
  paymentId: string;
  amount: number;          // integer cents
  createdAt: string;
}
```

---

## Operation 1: Charge

`POST /payments`

Body: `{ amount: number, idempotencyKey?: string }`

Returns: `Payment`

### Edge Cases

- **amount ≤ 0** — reject with 422. Zero-amount charges are meaningless and a footgun.
- **amount not an integer** — reject. Enforce cents-only at the boundary.
- **amount overflows safe integer** — `Number.MAX_SAFE_INTEGER` is ~9 quadrillion cents; technically safe for a toy but worth a max-value guard.
- **idempotency key replay with different body** — should return 422, not re-run the charge. The key is scoped to one specific request shape.
- **concurrent duplicate requests before the first completes** — in a single-process in-memory system this is not a real risk (Node's event loop serializes synchronous ops), but worth noting for the design.

### Design Options

**Option A: Synchronous "instant settle" — charge always succeeds immediately**
- Pros: Simple. No async state machine. Status is always `succeeded` after creation.
- Cons: Unrealistic. No way to exercise failure paths or pending states. Harder to test retry logic.

**Option B: Configurable random failure rate**
- Add an optional `simulateFailureRate: number` (0–1) to the store config. On charge, roll a random number; if it exceeds the threshold, set status to `failed`.
- Pros: Lets you exercise failure branches and idempotency replays against failed charges. More interesting toy.
- Cons: Non-deterministic — hard to write deterministic tests without seeding the RNG or injecting the failure flag per-request.

**Option C: Caller-controlled outcome via request body**
- Add an optional `forceOutcome: 'succeed' | 'fail'` field to the charge request.
- Pros: Fully deterministic. Tests can be 100% reliable. No magic config.
- Cons: Leaks test scaffolding into the production API surface. Feels slightly wrong even for a toy.

---

## Operation 2: Refund

`POST /payments/:id/refund`

Body: `{ amount: number }`

Returns: `Refund` (or updated `Payment` — see options)

### Edge Cases

- **Refunding a non-existent payment** — 404.
- **Refunding a failed payment** — 422. You can't refund money that was never taken.
- **Refunding an already-fully-refunded payment** — 422. Check `refundedAmount >= payment.amount`.
- **Partial refund exceeds remaining balance** — `refundAmount > (payment.amount - payment.refundedAmount)` — 422, not a silent clamp. Silently clamping the refund amount is a real bug vector.
- **amount ≤ 0** — 422, same as charge.
- **Multiple concurrent partial refunds** — again, non-issue in single-process Node, but in real systems this is where you need atomic compare-and-swap or a DB transaction.
- **Refunding a `pending` payment** — debatable. In the real world you'd void, not refund. For a toy with no async processing, you likely want to disallow it.

### Design Options

**Option A: Refunds are tracked only on the Payment (no Refund entity)**
- `payment.refundedAmount += amount` and update `payment.status`. No separate `Refund` record.
- Pros: Minimal. No extra storage. Sufficient if you only care about current state.
- Cons: Loses refund history entirely. Can't answer "show me all refunds for this payment" or replay events. Harder to make individual refunds idempotent.

**Option B: Refunds are a first-class entity stored separately**
- `Map<string, Refund>` in the store alongside `Map<string, Payment>`. Each refund gets its own `id`.
- Pros: Audit trail. Individual refunds can carry their own idempotency key. Matches how real processors (Stripe) work.
- Cons: More storage types to manage. `Payment.status` and `refundedAmount` must stay in sync with the refund log — two sources of truth can diverge if you're not careful.

**Option C: Event-sourced refunds (derive state from a log)**
- Store a `RefundEvent[]` list on the Payment. Compute `refundedAmount` and `status` on read by summing the log.
- Pros: Single source of truth. No sync bug possible between derived state and raw events. Natural audit trail.
- Cons: More complex reads. Total overkill for a toy, but educational if that's the goal.

---

## Operation 3: Idempotency

This is a cross-cutting concern, not just a separate endpoint. It intercepts charge (and optionally refund) requests before they hit business logic.

### Core Mechanism

```
request arrives with Idempotency-Key header
  → look up key in IdempotencyStore
  → if found:
      → compare requestFingerprint (hash of method + path + body)
      → if fingerprint matches: return cached response (same status + body)
      → if fingerprint differs: return 422 "Key reused for different request"
  → if not found:
      → execute handler
      → store { key, fingerprint, responseStatus, responseBody }
      → return response
```

### Edge Cases

- **Idempotency key with no body change but different headers** — headers should not be part of the fingerprint (they're metadata, not request semantics), except possibly `Content-Type`.
- **Idempotency key on a refund** — do you want refunds to be idempotent? They should be, but then each refund needs its own key, separate from the original charge key.
- **Key collision (two different callers happen to use the same key)** — in a real system keys are scoped to an API key/merchant. With no auth, there's no scope. For a toy, document that keys are global and trust the caller to use UUIDs.
- **Idempotency key TTL / eviction** — keys live forever in memory. For a toy, this is fine but worth noting: a real system evicts after ~24h.
- **First request fails mid-flight (process crash)** — not applicable in this toy (synchronous in-memory), but the design should be aware that you must not store the idempotency record until the handler completes successfully.
- **Replay of a failed charge** — the cached response will return the failure. Caller must use a new key to retry with intent to succeed. This is intentional Stripe behavior.

### Design Options

**Option A: Idempotency as Express middleware**
- A `idempotencyMiddleware` wraps routes. It intercepts the request, checks the store, and either short-circuits with the cached response or calls `next()`, then stores the result on the way out.
- Pros: Completely decoupled from business logic. Route handlers are unaware of idempotency. Easy to apply selectively (only POST routes).
- Cons: Intercepting `res.json()` to capture the response body requires monkey-patching the response object — awkward but standard pattern.

**Option B: Idempotency handled inside each route handler**
- Each handler explicitly calls `idempotencyStore.check(key)` at the top and `idempotencyStore.save(key, result)` at the bottom.
- Pros: Explicit and readable. No response monkey-patching. Easy to handle per-route nuances (e.g. refund idempotency works differently from charge).
- Cons: Repetitive. Easy to forget in a new handler. Business logic and infrastructure are mixed.

**Option C: Idempotency as a service wrapper around the handler function**
- A `withIdempotency(key, fingerprint, handlerFn)` higher-order function that wraps the async business logic function, not the HTTP layer.
- Pros: Testable in isolation without HTTP. Clean separation. Handler function is pure business logic.
- Cons: Slightly more indirection. Caller must extract key and fingerprint before invoking the wrapper.

---

## Confirmed Decisions

| Operation | Choice | Key Implication |
|---|---|---|
| Charge | **B** — random failure rate | `simulateFailureRate` config on the store; non-deterministic but exercises all paths |
| Refund | **B** — first-class Refund entity | Separate `Map<string, Refund>`; `Payment` state kept in sync manually |
| Idempotency | **A** — Express middleware | `res.json()` monkey-patched to capture body; handler code stays clean |

---

## Final File Layout

```
src/
  index.ts                  ← Express app setup, route mounting, failure rate config
  routes/
    payments.ts             ← POST /payments, POST /payments/:id/refund
  handlers/
    charge.ts               ← creates Payment, rolls failure rate, returns result
    refund.ts               ← validates, creates Refund, syncs Payment state
  store/
    paymentStore.ts         ← Map<string, Payment> + simulateFailureRate config
    refundStore.ts          ← Map<string, Refund>
    idempotencyStore.ts     ← Map<string, IdempotencyRecord>
  models/
    payment.ts              ← Payment interface + PaymentStatus type
    refund.ts               ← Refund interface
    idempotency.ts          ← IdempotencyRecord interface
  middleware/
    idempotency.ts          ← checks key → short-circuit or next() → capture + store
  errors/
    AppError.ts             ← class AppError extends Error { status: number }
```

### Key implementation notes

**Charge handler flow:**
1. Validate `amount` — integer, > 0, ≤ `Number.MAX_SAFE_INTEGER`
2. Generate `id = "pay_" + crypto.randomUUID()`
3. Roll `Math.random() < simulateFailureRate` → status `'failed'` or `'succeeded'`
4. Insert into `paymentStore`
5. Return 201 with the `Payment`

**Refund handler flow:**
1. Look up `payment` by `:id` — 404 if missing
2. Guard: status must be `'succeeded'` or `'partially_refunded'` — 422 otherwise
3. Validate `amount` — integer, > 0, ≤ `(payment.amount - payment.refundedAmount)` — 422 if over
4. Create `Refund` record, insert into `refundStore`
5. Mutate `payment.refundedAmount += amount`; set status to `'refunded'` or `'partially_refunded'`; update `payment.updatedAt`
6. Return 201 with the `Refund`

**Idempotency middleware flow:**
```
const key = req.headers['idempotency-key']
if (!key) → next()   // key is optional; no key = not idempotent
fingerprint = sha256(method + path + JSON.stringify(body))
record = idempotencyStore.get(key)
if record:
  if record.fingerprint !== fingerprint → res.status(422).json(...)
  else → res.status(record.responseStatus).json(record.responseBody)   // replay
else:
  // monkey-patch res.json to capture the outgoing body
  const originalJson = res.json.bind(res)
  res.json = (body) => {
    idempotencyStore.set(key, { key, fingerprint, responseStatus: res.statusCode, responseBody: body, createdAt })
    return originalJson(body)
  }
  next()
```

**AppError shape:**
```typescript
class AppError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
```
Express 5 automatically forwards thrown errors to error-handling middleware, so handlers can `throw new AppError(422, "...")` directly.
