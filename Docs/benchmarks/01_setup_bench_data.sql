-- Idempotent benchmark fixture. Creates only DATA rows (no schema changes).
-- Fixed UUIDs make cleanup (04_cleanup.sql) exact and safe.
\set ON_ERROR_STOP on

BEGIN;

-- Dedicated RESIDENT in DS-1 (no real seed user is modified).
INSERT INTO users (
    id, email, password_hash, first_name, last_name, phone_number,
    role, status, dormitory_id
)
VALUES (
    '00000000-0000-4000-8000-0000000000b2',
    'perf-bench@pkampus.local',
    '$2a$12$benchmarkbenchmarkbenchmarkbenchmarkbenchmarkbenchmarkbench',
    'Perf', 'Bench', '000000000', 'RESIDENT', 'ACTIVE',
    '11111111-1111-1111-1111-111111111111'
)
ON CONFLICT (id) DO NOTHING;

-- Dedicated machine so seed rows never touch demo bookings.
INSERT INTO laundry_machines (id, dormitory_id, machine_identifier, floor_location, status)
VALUES (
    '00000000-0000-4000-8000-0000000000b1',
    '11111111-1111-1111-1111-111111111111',
    'PERF-BENCH', 'Benchmark', 'AVAILABLE'
)
ON CONFLICT (id) DO NOTHING;

-- 10 000 non-overlapping 3h slots, one per Warsaw day at 10:00 (grid: 07:00 + 3h).
-- DO NOTHING catches the exclusion constraint, so re-running is safe.
INSERT INTO laundry_bookings (machine_id, user_id, start_time, end_time, status)
SELECT
    '00000000-0000-4000-8000-0000000000b1'::uuid,
    '00000000-0000-4000-8000-0000000000b2'::uuid,
    ((g.d::date + TIME '10:00') AT TIME ZONE 'Europe/Warsaw'),
    ((g.d::date + TIME '10:00') AT TIME ZONE 'Europe/Warsaw') + INTERVAL '3 hours',
    'CONFIRMED'
FROM generate_series(
    (current_date + 1)::timestamp,
    (current_date + 10000)::timestamp,
    INTERVAL '1 day'
) AS g(d)
ON CONFLICT DO NOTHING;

COMMIT;

SELECT
    (SELECT count(*) FROM laundry_bookings
      WHERE machine_id = '00000000-0000-4000-8000-0000000000b1'::uuid) AS bench_rows,
    (SELECT count(*) FROM laundry_bookings) AS all_laundry_rows;
