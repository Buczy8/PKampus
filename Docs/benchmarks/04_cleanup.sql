-- Removes ONLY the benchmark fixture rows (fixed UUIDs from 01_setup_bench_data.sql).
\set ON_ERROR_STOP on

BEGIN;

DELETE FROM laundry_bookings
 WHERE machine_id = '00000000-0000-4000-8000-0000000000b1'::uuid;

DELETE FROM laundry_machines
 WHERE id = '00000000-0000-4000-8000-0000000000b1'::uuid;

DELETE FROM users
 WHERE id = '00000000-0000-4000-8000-0000000000b2'::uuid;

COMMIT;

SELECT (SELECT count(*) FROM laundry_bookings) AS laundry_rows_after_cleanup;
