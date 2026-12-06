-- pgbench read script: GiST-indexed overlap check (ADR-02 predicate).
SELECT count(*) FROM laundry_bookings
WHERE machine_id = '00000000-0000-4000-8000-0000000000b1'::uuid
  AND status IN ('CONFIRMED', 'KEY_ISSUED')
  AND tstzrange(start_time, end_time) && tstzrange(
      ((current_date + 5000) + TIME '10:00') AT TIME ZONE 'Europe/Warsaw',
      ((current_date + 5000) + TIME '13:00') AT TIME ZONE 'Europe/Warsaw'
  );
