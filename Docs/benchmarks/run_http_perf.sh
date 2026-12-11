#!/usr/bin/env bash
# NFR-PERF-01: end-to-end HTTP latency of PKampus read endpoints (Grafana k6).
# Usage: ./Docs/benchmarks/run_http_perf.sh
# Optional env: BASE_URL, EMAIL, PASSWORD, VUS, DURATION
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPT="$ROOT/Docs/benchmarks/07_http_perf.js"
OUT="$ROOT/Docs/benchmarks/http_perf_results.txt"

command -v k6 >/dev/null 2>&1 || {
    echo "k6 is required: https://grafana.com/docs/k6/latest/set-up/install-k6/" >&2
    exit 1
}

: "${BASE_URL:=https://api.pkampus.me}"
: "${EMAIL:=student.kowalski@student.pk.edu.pl}"
: "${PASSWORD:=pkampus}"   # demo account from migration V13
: "${VUS:=10}"
: "${DURATION:=2m}"

export BASE_URL EMAIL PASSWORD VUS DURATION

echo "BASE_URL=$BASE_URL  VUS=$VUS  DURATION=$DURATION  EMAIL=$EMAIL"
echo "setup() performs exactly 1 login (Bucket4j limit: 5 logins/min per IP)."
echo "Results are saved to: $OUT"

# Local Caddy with `tls internal` uses a self-signed certificate:
# INSECURE_TLS=1 adds --insecure-skip-tls-verify (never needed for the prod domain).
K6_FLAGS=()
if [[ "${INSECURE_TLS:-0}" == "1" ]]; then
    K6_FLAGS+=(--insecure-skip-tls-verify)
fi

# pipefail keeps k6's non-zero exit code (failed threshold) even with tee.
k6 run "${K6_FLAGS[@]}" "$SCRIPT" 2>&1 | tee "$OUT"
