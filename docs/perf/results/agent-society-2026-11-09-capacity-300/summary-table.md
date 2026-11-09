# Capacity and start-pattern summary

| source | run | requested | actual | stop | error % | API p95 ms | CPU max % | heap MB | Hikari pending | timeouts | WS server closed | online all ms | recovery ms |
|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| capacity\summary.csv | s1-10-r1 | 10 | 10 | PASS | 0 | 277.2 | 2.3 | 155 | 0 | 0 | 0 |  |  |
| capacity\summary.csv | s2-30-r1 | 30 | 30 | PASS | 0 | 134.5 | 1.9 | 152 | 0 | 0 | 0 |  |  |
| capacity\summary.csv | s3-75-r1 | 75 | 75 | PASS | 0 | 205.1 | 4.3 | 159 | 3 | 0 | 0 |  |  |
| capacity\summary.csv | s4-150-r1 | 150 | 150 | PASS | 0 | 299.6 | 9.6 | 178 | 36 | 0 | 0 |  |  |
| capacity\summary.csv | s5-225-r1 | 225 | 225 | PASS | 0 | 157.6 | 9.8 | 333 | 0 | 0 | 0 |  |  |
| capacity\summary.csv | s6-300-r1 | 300 | 300 | DB_POOL_TIMEOUT | 0.014 | 1090 | 11.8 | 284 | 9 | 2 | 0 |  |  |
| boundary\225-r2\summary.csv | boundary-225-r1 | 225 | 225 | PASS | 0 | 844.4 | 12 | 217 | 30 | 0 | 0 |  |  |
| boundary\225-r3\summary.csv | boundary-225-r1 | 225 | 225 | PASS | 0 | 324.4 | 11.1 | 326 | 31 | 0 | 0 |  |  |
| boundary\300-r2\summary.csv | boundary-300-r1 | 300 | 300 | PASS | 0 | 143 | 13.9 | 271 | 0 | 0 | 0 |  |  |
| boundary\300-r3\summary.csv | boundary-300-r1 | 300 | 300 | API_P95_5S | 0 | 17320.6 | 13.2 | 291 | 153 | 0 | 0 |  |  |
| start-150\summary.csv | burst-150-r1 | 150 | 150 | API_P95_5S | 0 | 510.4 | 8.9 | 182 | 4 | 0 | 0 | 8152 | 2648 |
| start-150-stagger\summary.csv | stagger-150-r1 | 150 | 150 | API_P95_5S | 0 | 2685.3 | 8.7 | 175 | 4 | 0 | 0 | 149556 | 4036 |
