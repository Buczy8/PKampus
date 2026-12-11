/**
 * NFR-PERF-01 - full HTTP path latency of PKampus read endpoints (Grafana k6).
 *
 * Measured path:
 *   k6 client -> Caddy (TLS termination) -> Spring Security
 *   (JWT signature, revocation cache, 45 s authenticated-user cache)
 *   -> PostgreSQL 16 -> DTO -> JSON -> Caddy -> k6
 *
 * Run: ./Docs/benchmarks/run_http_perf.sh
 * Env: BASE_URL, EMAIL, PASSWORD, VUS, DURATION (see runner / docs).
 *
 * setup() logs in ONCE before measured VUs start. Bucket4j allows only
 * 5 logins/min per IP, so a login inside default() would hit HTTP 429.
 * setup() also warms the user cache, JPA and Postgres buffers but tags those
 * requests separately, so they never pollute the reported percentiles.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'https://api.pkampus.me').replace(/\/$/, '');
const EMAIL = __ENV.EMAIL || 'student.kowalski@student.pk.edu.pl';
const PASSWORD = __ENV.PASSWORD || 'pkampus'; // demo seed from V13, not a secret
const VUS = Number(__ENV.VUS || 10);
const DURATION = __ENV.DURATION || '2m';

/**
 * k6's http_req_duration = sending + waiting + receiving. It deliberately
 * EXCLUDES TCP connect and TLS handshake, i.e. it does not cover Caddy's TLS
 * termination. This trend adds those phases from Response.timings and is the
 * client-observed "full path" latency.
 */
const fullRequest = new Trend('full_request_ms', true);

export const options = {
  scenarios: {
    normal_load: {
      executor: 'constant-vus',
      vus: VUS,
      duration: DURATION,
      gracefulStop: '5s',
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    // NFR-PERF-01: backend response (Caddy -> Security -> DB -> JSON) < 200 ms.
    'http_req_duration{endpoint:schedule}': ['p(95)<200', 'p(99)<200'],
    'http_req_duration{endpoint:posts}': ['p(95)<200', 'p(99)<200'],
    // Full client path incl. TCP/TLS handshake (only on new connections).
    'full_request_ms{endpoint:schedule}': ['p(95)<200'],
    'full_request_ms{endpoint:posts}': ['p(95)<200'],
    'checks': ['rate==1'],
  },
};

function isoDateDaysAhead(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Europe/Warsaw is UTC+1/+2. `from = UTC today + 1` is never before Warsaw
// "today" (even at 23:xx UTC), and `to = UTC today + 5` stays within the
// 7-day horizon validated by LaundryBookingValidator.validateScheduleRange.
const SCHEDULE_FROM = isoDateDaysAhead(1);
const SCHEDULE_TO = isoDateDaysAhead(5);

export function setup() {
  const login = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'auth-login' },
    },
  );

  const loginOk = check(login, {
    'login: status 200': (r) => r.status === 200,
    'login: envelope success': (r) => {
      try {
        return r.json('success') === true && typeof r.json('data.token') === 'string';
      } catch (e) {
        return false;
      }
    },
  });

  if (!loginOk) {
    throw new Error(
      `Login failed (HTTP ${login.status}): ${login.body}. ` +
      'Check EMAIL/PASSWORD and the Bucket4j limit of 5 logins/min per IP.',
    );
  }

  const headers = {
    Authorization: `Bearer ${login.json('data.token')}`,
    Accept: 'application/json',
  };

  // Warm AuthenticatedUserCache (45 s), JPA/Hibernate and Postgres caches.
  // Distinct endpoint tags keep these samples out of measured percentiles.
  http.get(
    `${BASE_URL}/api/v1/laundry/schedule?from=${SCHEDULE_FROM}&to=${SCHEDULE_TO}`,
    { headers, tags: { endpoint: 'warmup-schedule' } },
  );
  http.get(`${BASE_URL}/api/v1/posts?page=0&size=20`, {
    headers,
    tags: { endpoint: 'warmup-posts' },
  });

  // Access JWT TTL is 15 min: keep DURATION well below it (default: 2 min).
  return { headers };
}

function measuredGet(name, url, headers) {
  const res = http.get(url, { headers, tags: { endpoint: name } });
  const t = res.timings;
  fullRequest.add(
    t.blocked + t.connecting + t.tls_handshaking + t.sending + t.waiting + t.receiving,
    { endpoint: name },
  );
  check(res, {
    [`${name}: status 200`]: (r) => r.status === 200,
    [`${name}: envelope success`]: (r) => {
      try {
        return r.json('success') === true && r.json('data') != null;
      } catch (e) {
        return false;
      }
    },
  });
}

export default function (data) {
  measuredGet(
    'schedule',
    `${BASE_URL}/api/v1/laundry/schedule?from=${SCHEDULE_FROM}&to=${SCHEDULE_TO}`,
    data.headers,
  );
  measuredGet('posts', `${BASE_URL}/api/v1/posts?page=0&size=20`, data.headers);
  sleep(1); // ~1 iteration/s per VU => modest, repeatable load
}
