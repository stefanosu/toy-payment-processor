#!/usr/bin/env bash
# Demo test sequence for payment processor — outputs screenshot-ready results.
# Usage: ./scripts/run-demo-tests.sh [port]
set -euo pipefail

PORT="${1:-3099}"
BASE="http://localhost:${PORT}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${ROOT}/demo-output"
mkdir -p "$OUT"

pretty_json() {
  python3 -m json.tool 2>/dev/null || cat
}

banner() {
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  $1"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
}

save_case() {
  local num="$1"
  local file="$OUT/case-${num}.txt"
  {
    echo "CASE ${num}: ${CASE_TITLE}"
    echo "HTTP ${HTTP_STATUS}"
    echo "--- Request ---"
    echo "${REQUEST_DESC}"
    echo "--- Response ---"
    echo "${RESPONSE_BODY}" | pretty_json
  } > "$file"
  echo "  → saved to demo-output/case-${num}.txt"
}

kill_port() {
  lsof -ti ":${PORT}" | xargs kill -9 2>/dev/null || true
  for _ in $(seq 1 10); do
    if ! lsof -ti ":${PORT}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.3
  done
}

start_server() {
  local rate="$1"
  kill_port
  pkill -f "ts-node-dev.*src/index.ts" 2>/dev/null || true
  sleep 1
  cd "$ROOT"
  SIMULATE_FAILURE_RATE="$rate" PORT="$PORT" npx ts-node-dev --respawn src/index.ts \
    > "${OUT}/server-${rate}.log" 2>&1 &
  for _ in $(seq 1 30); do
    if curl -s "${BASE}/health" >/dev/null 2>&1; then
      local logged_rate
      logged_rate=$(grep "simulateFailureRate:" "${OUT}/server-${rate}.log" | tail -1 || true)
      echo "  Server up (${logged_rate:-rate=${rate}})"
      return 0
    fi
    sleep 0.5
  done
  echo "Server failed to start on port ${PORT}. Check demo-output/server-${rate}.log"
  exit 1
}

stop_server() {
  kill_port
  pkill -f "ts-node-dev.*src/index.ts" 2>/dev/null || true
  sleep 1
}

curl_case() {
  HTTP_STATUS=$(curl -s -w "%{http_code}" -o /tmp/demo-response.json "$@")
  RESPONSE_BODY=$(cat /tmp/demo-response.json)
}

echo "Demo tests → port ${PORT}, output → demo-output/"
echo "Note: POST /payments and POST /refund return 201 (Created), not 200."

# ── Case 1: Charge success (failure rate 0) ──────────────────────────────────
banner "CASE 1 — Charge success (simulateFailureRate=0)"
start_server "0"
CASE_TITLE="Charge success"
REQUEST_DESC="POST /payments
Body: { \"amount\": 1099 }"
curl_case -X POST "${BASE}/payments" \
  -H "Content-Type: application/json" \
  -d '{"amount": 1099}'
save_case "1"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json
stop_server

# ── Case 2: Charge simulated failure (failure rate 1) ────────────────────────
banner "CASE 2 — Charge simulated failure (simulateFailureRate=1)"
start_server "1"
CASE_TITLE="Charge simulated failure"
REQUEST_DESC="POST /payments
Body: { \"amount\": 1099 }"
curl_case -X POST "${BASE}/payments" \
  -H "Content-Type: application/json" \
  -d '{"amount": 1099}'
save_case "2"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json
stop_server

# ── Cases 3–6: single session (failure rate 0) ─────────────────────────────
banner "CASES 3–6 — Idempotency + refunds (simulateFailureRate=0, same session)"
start_server "0"

# Case 3a: first charge with idempotency key
banner "CASE 3a — Idempotency replay: first request (Idempotency-Key: demo-1)"
CASE_TITLE="Idempotency first request"
REQUEST_DESC="POST /payments
Headers: Idempotency-Key: demo-1
Body: { \"amount\": 1099 }"
curl_case -X POST "${BASE}/payments" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{"amount": 1099}'
save_case "3a"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json
PAY_ID=$(python3 -c "import json; print(json.load(open('/tmp/demo-response.json'))['id'])")

# Case 3b: replay same key + body
banner "CASE 3b — Idempotency replay: identical request (same payment ID expected)"
CASE_TITLE="Idempotency replay"
REQUEST_DESC="POST /payments  (same as 3a)
Headers: Idempotency-Key: demo-1
Body: { \"amount\": 1099 }"
curl_case -X POST "${BASE}/payments" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{"amount": 1099}'
save_case "3b"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json
REPLAY_ID=$(python3 -c "import json; print(json.load(open('/tmp/demo-response.json'))['id'])")
if [ "$PAY_ID" = "$REPLAY_ID" ]; then
  echo "✓ Same payment ID — replay confirmed (no double charge)"
else
  echo "✗ IDs differ: ${PAY_ID} vs ${REPLAY_ID}"
fi

# Case 4: key mismatch
banner "CASE 4 — Idempotency mismatch (demo-1, different amount → 422)"
CASE_TITLE="Idempotency key mismatch"
REQUEST_DESC="POST /payments
Headers: Idempotency-Key: demo-1
Body: { \"amount\": 2000 }  ← different from 1099"
curl_case -X POST "${BASE}/payments" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-1" \
  -d '{"amount": 2000}'
save_case "4"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json

# Case 5: normal refund
banner "CASE 5 — Refund normal case (payment ${PAY_ID}, refund 500)"
CASE_TITLE="Refund success"
REQUEST_DESC="POST /payments/${PAY_ID}/refund
Body: { \"amount\": 500 }"
curl_case -X POST "${BASE}/payments/${PAY_ID}/refund" \
  -H "Content-Type: application/json" \
  -d '{"amount": 500}'
save_case "5"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json

banner "CASE 5b — Refund history (GET /payments/${PAY_ID}/refunds)"
CASE_TITLE="Refund history"
REQUEST_DESC="GET /payments/${PAY_ID}/refunds"
curl_case "${BASE}/payments/${PAY_ID}/refunds"
save_case "5b"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json

# Case 6: over-refund (1099 - 500 = 599 remaining, try 600)
banner "CASE 6 — Over-refund rejection (refund 600, only 599 remaining → 422)"
CASE_TITLE="Over-refund rejection"
REQUEST_DESC="POST /payments/${PAY_ID}/refund
Body: { \"amount\": 600 }  ← exceeds remaining 599"
curl_case -X POST "${BASE}/payments/${PAY_ID}/refund" \
  -H "Content-Type: application/json" \
  -d '{"amount": 600}'
save_case "6"
echo "HTTP ${HTTP_STATUS}"
echo "${RESPONSE_BODY}" | pretty_json

stop_server

# ── Restore normal dev server on 3001 ─────────────────────────────────────────
banner "Restarting dev server (simulateFailureRate=0.2, port 3001)"
cd "$ROOT"
SIMULATE_FAILURE_RATE=0.2 PORT=3001 npx ts-node-dev --respawn src/index.ts \
  > "${OUT}/server-dev.log" 2>&1 &
sleep 3
echo "Dev server restored at http://localhost:3001 (simulateFailureRate=0.2)"

banner "DONE — screenshot files in demo-output/"
ls -1 "$OUT"/case-*.txt
