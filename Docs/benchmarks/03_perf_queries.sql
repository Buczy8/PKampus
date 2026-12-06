-- EXPLAIN ANALYZE for the hot booking queries. Data from 01_setup_bench_data.sql.
-- \gset variables are harmless in psql; pgbench is not used for this file.
\set ON_ERROR_STOP on
\set machine_id 00000000-0000-4000-8000-0000000000b1
\set user_id 00000000-0000-4000-8000-0000000000b2
\set dorm_id 11111111-1111-1111-1111-111111111111

-- Slot in the middle of the seeded range: day 5000, 10:00-13:00 Warsaw.
SELECT ((current_date + 5000) + TIME '10:00') AT TIME ZONE 'Europe/Warsaw' AS slot_start \gset
SELECT ((current_date + 5000) + TIME '13:00') AT TIME ZONE 'Europe/Warsaw' AS slot_end \gset

\echo === Q1: existsOverlapping (JPQL from LaundryBookingRepository; index used for machine_id only) ===
EXPLAIN (ANALYZE, BUFFERS, TIMING ON)
SELECT EXISTS (
    SELECT 1 FROM laundry_bookings
    WHERE machine_id = :'machine_id'::uuid
      AND status IN ('CONFIRMED', 'KEY_ISSUED')
      AND start_time < :'slot_end'::timestamptz
      AND end_time > :'slot_start'::timestamptz
);

\echo === Q2: GiST overlap - the exact predicate enforced by chk_laundry_no_overlap (ADR-02) ===
EXPLAIN (ANALYZE, BUFFERS, TIMING ON)
SELECT count(*) FROM laundry_bookings
WHERE machine_id = :'machine_id'::uuid
  AND status IN ('CONFIRMED', 'KEY_ISSUED')
  AND tstzrange(start_time, end_time) && tstzrange(:'slot_start'::timestamptz, :'slot_end'::timestamptz);

\echo === Q3: same GiST query with indexes disabled (cost of NOT having the index) ===
SET enable_indexscan = off;
SET enable_bitmapscan = off;
EXPLAIN (ANALYZE, BUFFERS, TIMING ON)
SELECT count(*) FROM laundry_bookings
WHERE machine_id = :'machine_id'::uuid
  AND status IN ('CONFIRMED', 'KEY_ISSUED')
  AND tstzrange(start_time, end_time) && tstzrange(:'slot_start'::timestamptz, :'slot_end'::timestamptz);
RESET enable_indexscan;
RESET enable_bitmapscan;

\echo === Q4: countActiveStartingBetween (user_id + status + range) ===
EXPLAIN (ANALYZE, BUFFERS, TIMING ON)
SELECT count(*) FROM laundry_bookings
WHERE user_id = :'user_id'::uuid
  AND status IN ('CONFIRMED', 'KEY_ISSUED')
  AND start_time >= :'slot_start'::timestamptz
  AND start_time < :'slot_start'::timestamptz + INTERVAL '7 days';

\echo === Q5: findActiveInRange (dormitory-wide availability grid) ===
EXPLAIN (ANALYZE, BUFFERS, TIMING ON)
SELECT b.* FROM laundry_bookings b
JOIN laundry_machines m ON m.id = b.machine_id
WHERE m.dormitory_id = :'dorm_id'::uuid
  AND b.status IN ('CONFIRMED', 'KEY_ISSUED')
  AND b.start_time < :'slot_end'::timestamptz
  AND b.end_time > :'slot_start'::timestamptz;
