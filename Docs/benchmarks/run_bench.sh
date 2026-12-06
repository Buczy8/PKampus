#!/usr/bin/env bash
# Reproducible PKampus booking benchmark on the local docker-compose PostgreSQL.
# Usage: ./Docs/benchmarks/run_bench.sh
# Prints every phase to stdout; fixture rows are removed at the end.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
set -a
. ./.env
set +a

BENCH="$ROOT/Docs/benchmarks"
DB_NAME="${POSTGRES_DB:-pkampus_db}"
MACHINE='00000000-0000-4000-8000-0000000000b1'
RACE_SLOT="tstzrange(((current_date + 10001) + TIME '12:00') AT TIME ZONE 'Europe/Warsaw', ((current_date + 10001) + TIME '14:00') AT TIME ZONE 'Europe/Warsaw')"

psql_exec() {
    docker compose exec -T pkampus-db psql -U "$DB_USER" -d "$DB_NAME" -P pager=off "$@"
}
pgbench_exec() {
    # pgbench: -d = DEBUG (not dbname!). Database is the positional argument.
    docker compose exec -T pkampus-db pgbench -U "$DB_USER" -n "$@" "$DB_NAME"
}

# pgbench reads scripts from files inside the container; -f - would enable debug spam.
for f in 02_race_insert.sql 05_read_q1.sql 06_read_q2.sql; do
    docker compose cp "$BENCH/$f" "pkampus-db:/tmp/pkampus_$f" > /dev/null
done

race_run() {
    local clients="$1" output
    psql_exec -q -c "DELETE FROM laundry_bookings WHERE machine_id = '$MACHINE'::uuid AND tstzrange(start_time, end_time) && $RACE_SLOT;"
    echo "--- $clients concurrent INSERTs into one slot ---"
    set +e
    output="$(pgbench_exec -c "$clients" -j "$clients" -t 1 -f "/tmp/pkampus_02_race_insert.sql" 2>&1)"
    set -e
    echo "$output" | grep -E 'number of transactions|number of failed|latency average|tps =' || true
    echo "conflicts reported by pgbench: $(printf '%s\n' "$output" | grep -c 'aborted in command.*exclusion constraint' || true)"
    echo "--- winners in DB ---"
    psql_exec -c "SELECT count(*) AS winners FROM laundry_bookings WHERE machine_id = '$MACHINE'::uuid AND tstzrange(start_time, end_time) && $RACE_SLOT;"
}

echo "### 0. CLEANUP (previous fixture, if any)"
psql_exec -f - < "$BENCH/04_cleanup.sql"

echo "### 1. FIXTURE (10 000 slots)"
psql_exec -f - < "$BENCH/01_setup_bench_data.sql"

echo "### 2. EXPLAIN ANALYZE"
psql_exec -f - < "$BENCH/03_perf_queries.sql"

echo "### 3. RACE (16 clients)"
race_run 16

echo "### 4. RACE (64 clients)"
race_run 64

echo "### 5. READ THROUGHPUT (8 clients, 5s) - app-style predicate"
pgbench_exec -c 8 -j 8 -T 5 -f /tmp/pkampus_05_read_q1.sql

echo "### 6. READ THROUGHPUT (8 clients, 5s) - GiST predicate"
pgbench_exec -c 8 -j 8 -T 5 -f /tmp/pkampus_06_read_q2.sql

echo "### 7. CLEANUP"
psql_exec -f - < "$BENCH/04_cleanup.sql"
