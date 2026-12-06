-- pgbench read script: app-style overlap check (matches existsOverlapping JPQL).
SELECT EXISTS (
    SELECT 1 FROM laundry_bookings
    WHERE machine_id = '00000000-0000-4000-8000-0000000000b1'::uuid
      AND status IN ('CONFIRMED', 'KEY_ISSUED')
      AND start_time < ((current_date + 5000) + TIME '13:00') AT TIME ZONE 'Europe/Warsaw'
      AND end_time   > ((current_date + 5000) + TIME '10:00') AT TIME ZONE 'Europe/Warsaw'
) AS found;
