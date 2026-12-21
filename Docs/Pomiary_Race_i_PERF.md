# Pomiary race condition, PERF bazy i pełnej ścieżki HTTP — rezerwacje pralni (PostgreSQL 16)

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
| `07_http_perf.js` | skrypt k6: jednorazowe logowanie w `setup()`, pomiar grafiku i feedu, progi p(95)/p(99) |
| `run_http_perf.sh` | orkiestracja k6 (Caddy uruchamiany osobno); zapis wyników do `http_perf_results.txt` |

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
2. Uwaga: testy integracyjne na H2 mają `flyway.enabled=false`, więc nie wykonują żadnej migracji (w tym V1 z ograniczeniem `EXCLUDE`); ten raport jest jedynym dowodem działania ochrony na prawdziwym PostgreSQLu.

## 7. Powtarzanie pomiaru bazy (PostgreSQL)

```bash
# wymaga: .env oraz `docker compose up -d`
./Docs/benchmarks/run_bench.sh
```

Skrypt: czyści poprzedni fixture → ładuje 10 000 slotów → robi `EXPLAIN ANALYZE` → odpala wyścig 16 i 64 klientów → mierzy odczyt → czyści fixture. Po zakończeniu `laundry_bookings` wraca do 7 wierszy, a użytkownik/maszyna testowa są usunięte. Czyszczenie jest oparte na stałych UUID-y, więc nie rusza danych demo.

**Ograniczenia:** wyniki z lokalnego kontenera na hoście deweloperskim, z `fsync=on` i domyślnymi parametrami pamięci; nie są to wyniki produkcyjne. `pg_stat_statements` nie jest włączony, dlatego zamiast niego użyto `EXPLAIN ANALYZE` i dedykowanych skryptów pgbench.

## 8. Pomiar pełnej ścieżki HTTP (Grafana k6, NFR-PERF-01)

Pomiary z rozdziałów 4–5 dotyczą samej bazy i są górną granicą dla warstwy SQL. Aby domknąć NFR-PERF-01, mierzymy pełną ścieżkę żądania:

```
k6 -> Caddy (zakończenie TLS) -> Spring Security (podpis JWT, lista unieważnień,
      45-sekundowy cache użytkownika) -> PostgreSQL 16 -> DTO -> JSON -> Caddy -> k6
```

Badane endpointy (obie operacje odczytu z NFR, rola `RESIDENT`):

| Endpoint | Parametry | Uwaga |
|----------|-----------|-------|
| `GET /api/v1/laundry/schedule` | `from`, `to` (ISO data) | zakres liczony relatywnie: UTC today +1 … +5, zawsze w 7-dniowym horyzoncie APIs (UTC+1/+2 dla Europe/Warsaw) |
| `GET /api/v1/posts` | `page=0`, `size=20` | domyślny feed (`status=ACTIVE`) |

### 8.1. Metodyka i metryki

- `setup()` wykonuje się **dokładnie raz** na cały przebieg: pobiera JWT, robi dwa „rozgrzewające" żądania (cache użytkownika 45 s, JPA, bufory Postgresa) i zwraca nagłówek `Authorization` do wszystkich VU. Dzięki temu logowanie nie wchodzi do mierzonych percentyli i nie przekracza limitu **5 logowań/min/IP** (Bucket4j, `AuthRateLimitFilter`).
- `http_req_duration{endpoint:...}` — czas od momentu nawiązania połączenia do ostatniego bajtu (`sending + waiting + receiving`). Obejmuje Caddy, filtry bezpieczeństwa, zapytanie i serializację, **ale nie obejmuje TCP + TLS handshake**. To główna miara zgodności z NFR.
- `full_request_ms{endpoint:...}` — własny `Trend` sumujący `blocked + connecting + tls_handshaking + sending + waiting + receiving` z `Response.timings`, czyli pełny czas widziany przez klienta, z zakończeniem TLS w Caddy. Przy keep-alive handshake występuje tylko przy pierwszym żądaniu na nowym połączeniu.
- `summaryTrendStats` wymusza w podsumowaniu **p(95) i p(99)** (domyślnie k6 pokazuje tylko p(90)/p(95)).
- Progi: `p(95)<200` i `p(99)<200` na `http_req_duration` dla obu endpointów (NFR), `p(95)<200` na pełnej ścieżce oraz `checks=100%`. Skrypt kończy się kodem niezerowym, gdy któryś próg nie przejdzie.
- Domyślne obciążenie „normalne": 10 VU × 1 iteracja/s = ok. 20 żądań/s. Token dostępu waży 15 min, więc `DURATION` musi być krótsze (domyślnie 2 min).

### 8.2. Uruchomienie

```bash
# wymaga k6: https://grafana.com/docs/k6/latest/set-up/install-k6/
# opcjonalnie: BASE_URL, EMAIL, PASSWORD, VUS, DURATION
./Docs/benchmarks/run_http_perf.sh
```

Domyślny `BASE_URL=https://api.pkampus.me` (wartość `DOMAIN` wstrzykiwana przez `/etc/pkampus/.env`); domyślne konto demo `student.kowalski@student.pk.edu.pl` / `pkampus` pochodzi z migracji V13. Wynik konsoli zapisywany jest do `Docs/benchmarks/http_perf_results.txt`. Kolejne uruchomienia w tej samej minucie z tego samego IP mogą zostać zablokowane przez Bucket4j — wtedy odczekać minutę.

Wariant lokalny (bez Caddy): `BASE_URL=http://localhost:8080 ./Docs/benchmarks/run_http_perf.sh` przy uruchomionym backendzie — mierzy wtedy filtry Spring Security, bazę i JSON, ale nie zakończenie TLS. Pełna ścieżka z Caddy wymaga dowolnej instancji z terminacją TLS; poniższy pomiar użył jednorazowego lokalnego kontenera `tls internal`, nie produkcyjnego Caddyfile.

Poniższy pomiar wykonano lokalnie **z pełnym zakończeniem TLS**: backend na czystej bazie `pkampus_perf_db` (osobna baza, żeby nie ruszać danych deweloperskich i uniknąć konfliktu V13) oraz kontener Caddy z `tls internal` na `:8443`, proxy'ujący na `host.docker.internal:8080`. Dla certyfikatu self-signed użyto `INSECURE_TLS=1` (flaga `--insecure-skip-tls-verify`; na domenie produkcyjnej jej nie używamy).

Odtworzenie środowiska (raz, przed pomiarem):

```bash
# 1. osobna, czysta baza (V13 dodaje demo konto RESIDENT)
set -a; . ./.env; set +a
docker compose exec -T pkampus-db psql -U "$DB_USER" -d "$POSTGRES_DB" \
  -c "CREATE DATABASE pkampus_perf_db OWNER $DB_USER;"

# 2. backend z tą bazą (katalog backend/)
set -a; . ../.env; set +a
SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/pkampus_perf_db ./gradlew bootRun

# 3. Caddy z własnym certyfikatem TLS, :8443 -> host:8080
docker run -d --name pkampus-caddy-local --add-host=host.docker.internal:host-gateway \
  -p 8443:443 caddy:2-alpine sh -c 'printf "%s\n" "localhost:443 {" "  tls internal" \
  "  reverse_proxy host.docker.internal:8080" "}" > /etc/caddy/Caddyfile && \
  exec caddy run --config /etc/caddy/Caddyfile'
```

Właściwy pomiar:

```bash
BASE_URL=https://localhost:8443 INSECURE_TLS=1 VUS=10 DURATION=2m ./Docs/benchmarks/run_http_perf.sh
```

### 8.3. Wyniki

Data pomiaru: 2026-12-11. Środowisko: host deweloperski (12 × i5-12450H, 15 GiB RAM), backend Spring Boot 3.5 na JDK 21, PostgreSQL 16.15 w Dockerze, Caddy 2 w Dockerze z `tls internal`, k6 1.5.0. Obciążenie: 10 VU przez 2 minuty, 1173 iteracje, **2349 żądań**, 19,37 req/s, `checks` 100%, `http_req_failed` 0%.

| Endpoint | VU / czas | p(95) `http_req_duration` | p(99) `http_req_duration` | p(95) `full_request_ms` | p(99) `full_request_ms` | Błędy | Wynik progów |
|----------|-----------|---------------------------|---------------------------|--------------------------|--------------------------|-------|--------------|
| `laundry/schedule` | 10 / 2 min | **33,44 ms** | **41,02 ms** | 34,03 ms | 42,86 ms | 0 | ✓ p(95), p(99) < 200 ms |
| `posts` | 10 / 2 min | **17,35 ms** | **21,71 ms** | 17,35 ms | 21,72 ms | 0 | ✓ p(95), p(99) < 200 ms |

Dodatkowe statystyki z podsumowania: `http_req_duration` średnio 12,23 ms, mediana 11,09 ms, max 285,34 ms (pojedynczy outlier; p(99) = 38,11 ms), `http_req_waiting` (TTFB) wliczone w powyższe czasy. Pełne podsumowanie k6 zachowane w `Docs/benchmarks/http_perf_results.txt`.

**Wniosek:** oba odczyty z NFR-PERF-01 mieszczą się w 200 ms zarówno dla ścieżki backendowej (`http_req_duration`), jak i pełnej ścieżki klienta z handshakiem TLS w Caddy (`full_request_ms`). Wymaganie jest spełnione przy normalnym obciążeniu sieci lokalnej ( ~20 żądań/s).

**Uwaga o środowisku produkcyjnym:** powtórzony pomiar próbny z 2026-12-19 (te same endpointy i konto demo co w §8, po jednym logowaniu i żądaniu rozgrzewającym) nie potwierdził wcześniejszych czasów rzędu 4–13 s. Z maszyny deweloperskiej przez `https://api.pkampus.me` osiem kolejnych odczytów dało `laundry/schedule` 159–217 ms (mediana 187 ms) oraz `posts` 152–166 ms (mediana 162 ms). Seria 10 równoległych żądań dała `schedule` 196–263 ms (mediana 244 ms) i `posts` 172–205 ms (mediana 189 ms). Z samej VM Azure osiem kolejnych odczytów dało `schedule` 163–234 ms (mediana 196 ms) oraz `posts` 161–227 ms (mediana 177 ms). To pomiar próbny pojedynczych żądań, a nie przebieg k6 10 VU / 2 min, i nie jest „siecią lokalną" z definicji NFR-PERF-01, więc tych liczb nie stosujemy do oceny wymagania. Formalny wynik pozostaje lokalnym pomiarem k6 z 2026-12-11.
