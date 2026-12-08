# Capacity measurement (PR-15)

Measured on 8 Dec 2026 on my laptop (Windows 11, Node 24, production build, SQLite, sample data) with `npm run test:load`. The same script runs in GitHub Actions on every push and fails if the p95 is 1 second or more.

20 signed-in users at once (5 suppliers, 5 item managers, 10 procurement), each opening a random page or API call of their role every 1 to 2 seconds for 30 seconds. That is heavier than real use, where a person reads a page for a while before the next click. The AI answer is left out on purpose (PR-15 says pages, not the AI).

```
20 users for 30 s, 398 requests, 0 errors
all pages: p50 10 ms, p95 49 ms, max 490 ms
```

| Path | Requests | p50 ms | p95 ms |
| --- | --- | --- | --- |
| /api/manager/submissions | 67 | 2 | 21 |
| /api/products | 23 | 17 | 35 |
| /api/products/:product | 59 | 8 | 26 |
| /api/supplier/items | 40 | 8 | 28 |
| /api/supplier/submissions | 31 | 2 | 16 |
| /manager | 35 | 6 | 488 |
| /procurement | 33 | 24 | 481 |
| /procurement/:product | 84 | 16 | 49 |
| /supplier | 26 | 13 | 487 |

The slowest ones (around 0.5 s) are the first page loads right after start, while Node warms up. After that pages answer in tens of milliseconds.

Two limits had to change after the first run. All 20 test users come from one IP address, like a real office behind one router, so the sign-in limit per IP went from 20 to 100 per 15 minutes and the general limit from 300 to 1200 requests per minute. Each account still locks after 5 wrong passwords.

The AI answer has its own limit: a 90 second deadline, then the answer from code is shown with the reason. The page shows a counter in seconds while it waits.
