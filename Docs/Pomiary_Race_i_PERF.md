# Pomiary race condition i PERF — rezerwacje pralni (PostgreSQL 16)

Data pomiaru: 2026-12-06. Środowisko: lokalny `docker compose` (`pkampus-db`, `postgres:16-alpine`, wersja serwera 16.15). Żadne zmiany schematu ani migracje Flyway nie zostały dodane — skrypty tworzą wyłącznie dane testowe i usuwają je po pomiarze.

## 1. Cel i metodyka

Dwa pomiary wykonane jednym przebiegiem:

1. **Race condition (ADR-02)** — wiele równoległych transakcji próbuje zarezerwować **ten sam slot** na tej samej maszynie. Sprawdzamy, czy `EXCLUDE USING gist (machine_id WITH =, tstzrange(start_time, end_time) WITH &&)` (V1) przepuszcza dokładnie jednego zwycięzcę.
2. **PERF** — `EXPLAIN (ANALYZE, BUFFERS)` dla gorących zapytań rezerwacyjnych oraz przepustowość odczytu mierzoną `pgbench`.

Fixture: dedykowany użytkownik `RESIDENT`, dedykowana maszyna w DS-1 oraz **10 000 niepokrywających się slotów** 3-godzinnych (po jednym dziennie, 10:00–13:00 czasu Europe/Warsaw, siatka 07:00 + 3 h). Slot wyścigu to dzień 10001, 13:00–16:00 — poza zakresem seedu.

Bariera startowa: każdy klient `pgbench` wykonuje `\sleep 2 s` na początku transakcji, dzięki czemu wszystkie INSERT-y trafiają do bazy w tym samym oknie czasowym. Zwycięzca i liczba konfliktów są dodatkowo weryfikowane zapytaniem SQL po zakończeniu każdej rundy.

Pliki (folder `Docs/benchmarks/`):

| Plik | Rola |
|------|------|
| `01_setup_bench_data.sql` | idempotentny fixture (10 000 slotów, stałe UUID-y) |
| `02_race_insert.sql` | skrypt pgbench: jeden INSERT na wspólny slot po barierze 2 s |
| `03_perf_queries.sql` | pięć zapytań `EXPLAIN (ANALYZE, BUFFERS)` |
| `04_cleanup.sql` | usunięcie wyłącznie wierszy fixture'u |
| `05_read_q1.sql`, `06_read_q2.sql` | skrypty odczytu do pomiaru przepustowości |
| `run_bench.sh` | orkiestracja całego pomiaru na lokalnym compose |

## 2. Środowisko

| Parametr | Wartość |
|----------|---------|
| CPU | 12 × 12th Gen Intel Core i5-12450H |
| RAM | 15 GiB (host), ~7 GiB dostępne w trakcie pomiaru |
| PostgreSQL | 16.15, `shared_buffers=128MB`, `work_mem=4MB`, `max_connections=100` |
| Trwałość | `fsync=on`, `synchronous_commit=on` |
| Wierszy w `laundry_bookings` | 7 przed/po pomiarze, 10 007 z fixture'em |
| Klienty pgbench | 8 dla odczytu, 16 i 64 dla wyścigu |

## 3. Wyniki — race condition

| Runda | Próby INSERT | Zwycięzcy w bazie | Konflikty `exclusion_violation` (23P01) | Czas całej rundy |
|-------|-------------|-------------------|------------------------------------------|------------------|
| A | 16 | **1** | 15 | ~2,14 s (w tym 2 s bariery) |
| B | 64 | **1** | 63 | ~2,1 s |

Przykładowy komunikat bazy (powtórzony dla każdego przegranego klienta):

```
ERROR:  conflicting key value violates exclusion constraint "chk_laundry_no_overlap"
DETAIL:  Key (machine_id, tstzrange(start_time, end_time))=(00000000-...-b1, ["2054-04-24 11:00:00+00","2054-04-24 14:00:00+00"))
         conflicts with existing key (machine_id, tstzrange(start_time, end_time))=(00000000-...-b1, [...]).
```

Wniosek: przy 16 i 64 współbieżnych żądaniach baza przepuściła **dokładnie jedną** rezerwację. Ochrona z ADR-02 działa jako ostatnia linia obrony niezależnie od warstwy Javy — nie ma overbookingu ani dwóch zwycięzców. `EXCLUDE` blokuje też nakładanie się częściowe, nie tylko identyczny `start_time` (czego nie potrafił zwykły indeks unikalny).

Uwaga do statystyk pgbench: pole `number of failed transactions` dotyczy tylko błędów szeregowania/deadlocków i w tych rundach wynosi 0. Przerwane skrypty widać jako `1/16` i `1/64` przetworzonych transakcji oraz komunikaty `aborted in command 1 query 0`. Z tego powodu `latency average` z przerwanej rundy nie jest wiarygodną metryką — czas rundy wyznaczyliśmy z tps i bezpośredniego pomiaru wall-clock.

## 4. Wyniki — EXPLAIN ANALYZE

| Zapytanie | Plan | Execution Time | Buffers (shared hit) | Filter rows removed |
|-----------|------|----------------|----------------------|---------------------|
| Q1 `existsOverlapping` (JPQL z repozytorium) | Index Scan `chk_laundry_no_overlap`, `Index Cond: machine_id` | 1,021 ms | 374 | 7 353 |
| Q2 ten sam warunek przez `tstzrange &&` | Index Scan, `Index Cond: machine_id AND tstzrange(...) && ...` | 0,051 ms | 4 | 0 |
| Q3 Q2 z wyłączonymi indeksami | Seq Scan | 2,119 ms | 154 | 10 006 |
| Q4 `countActiveStartingBetween` | Index Scan, filtr `user_id` + zakres czasu | 1,063 ms | 471 | 9 993 |
| Q5 `findActiveInRange` (siatka dostępności DS-1) | Nested Loop + Index Scan | 0,720 ms | 472 | 9 999 |

Kluczowe obserwacje:

- **Q1 vs Q2 — ~20× różnicy.** Zapytanie z Javy (`start_time < :end AND end_time > :start`) używa indeksu GiST tylko przez wiodącą kolumnę `machine_id`, więc odczytuje i odrzuca ~7,3 tys. wierszy. Identyczna semantycznie forma z `tstzrange(...) && tstzrange(...)` wchodzi w `Index Cond` i czyta 4 bufory.
- **Q3 — ~41× koszt braku indeksu.** Seq Scan 10 007 wierszy: 2,119 ms vs 0,051 ms. Potwierdza to sensowność ADR-02 nie tylko pod kątem poprawności, ale i wydajności.
- **Q4/Q5** nie mają dedykowanych indeksów dla `user_id` ani pary `start_time/end_time`. Partial index `chk_laundry_no_overlap` bywa użyty jako „indeks po statusie” i skutkuje przefiltrowaniem ~10 tys. wierszy. Przy obecnej skali (MVP, pojedyncze rezerwacje dziennie) to nadal ~1 ms.
- Planning Time mieści się w 0,05–0,6 ms; pomiary wykonane na ciepłym cache (shared hits, brak odczytów z dysku).

## 5. Wyniki — przepustowość odczytu (pgbench, 8 klientów, 5 s)

| Zapytanie | Transakcje | TPS | Średnie opóźnienie | Błędy |
|-----------|-----------|-----|--------------------|-------|
| Q1 — predykat z Javy | 18 663 | 3 732,84 | 2,143 ms | 0 |
| Q2 — predykat `tstzrange &&` | 93 039 | 18 621,48 | 0,430 ms | 0 |

Różnica ~5× w TPS i ~5× w opóźnieniu. Jest to pomiar samej bazy (bez HTTP, JPA i sieci), więc liczby nie są estymacją ruchu aplikacji, lecz górną granicą dla warstwy SQL.

## 6. Wnioski

1. **ADR-02 jest skuteczny** — 16 i 64 równoległe żądania dały dokładnie jedno zwycięstwo i 15/63 odrzuceń na poziomie silnika bazy. Nie trzeba żadnego dodatkowego locka w Javie.
2. Uwaga: testy integracyjne na H2 nie wykonują V12 i nie mają `btree_gist`/`EXCLUDE`; ten raport jest jedynym dowodem działania ochrony na prawdziwym PostgreSQLu.

## 7. Powtarzanie pomiaru

```bash
# wymaga: .env oraz `docker compose up -d`
./Docs/benchmarks/run_bench.sh
```

Skrypt: czyści poprzedni fixture → ładuje 10 000 slotów → robi `EXPLAIN ANALYZE` → odpala wyścig 16 i 64 klientów → mierzy odczyt → czyści fixture. Po zakończeniu `laundry_bookings` wraca do 7 wierszy, a użytkownik/maszyna testowa są usunięte. Czyszczenie jest oparte na stałych UUID-y, więc nie rusza danych demo.

**Ograniczenia:** wyniki z lokalnego kontenera na hoście deweloperskim, z `fsync=on` i domyślnymi parametrami pamięci; nie są to wyniki produkcyjne. `pg_stat_statements` nie jest włączony, dlatego zamiast niego użyto `EXPLAIN ANALYZE` i dedykowanych skryptów pgbench.
