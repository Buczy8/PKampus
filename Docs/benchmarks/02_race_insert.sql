-- pgbench script: N clients try to book the SAME slot at (almost) the SAME time.
-- \sleep is a pgbench meta-command, so after the gate every client sends its
-- INSERT within a few milliseconds. Exactly one INSERT may succeed; the rest
-- must fail with exclusion_violation from chk_laundry_no_overlap (ADR-02).
-- No psql-style :'var' quoting is used: pgbench only supports raw :var for
-- numeric -D values, so UUIDs and timestamps are written as SQL literals.
\sleep 2 s

-- Day 10001 is outside the seeded range (1..10000), slot 13:00 is on the 3h grid.
INSERT INTO laundry_bookings (machine_id, user_id, start_time, end_time, status)
SELECT
    '00000000-0000-4000-8000-0000000000b1'::uuid,
    '00000000-0000-4000-8000-0000000000b2'::uuid,
    ((current_date + 10001) + TIME '13:00') AT TIME ZONE 'Europe/Warsaw',
    ((current_date + 10001) + TIME '13:00') AT TIME ZONE 'Europe/Warsaw' + INTERVAL '3 hours',
    'CONFIRMED';
