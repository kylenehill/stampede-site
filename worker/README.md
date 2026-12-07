# Ticket seat service

A small Cloudflare Worker that locks seats for `nye.html`.

- `GET /seats` lists sold and on-hold seats.
- `POST /checkout` with `{seats, entrees}` holds the seats for 15 minutes and returns a Square payment link. Each seat becomes its own line on the Square order, with the entrée choice attached.
- Every 20 seconds, open holds are checked against Square. Paid orders become sold. When a hold expires unpaid, its payment link is deleted and the seats are released.
- `GET /order/<hold>` is what the page checks when the buyer comes back from Square.
- `/admin` (header `Authorization: Bearer <ADMIN_KEY>`): `GET` shows everything. `POST {"sell":["3A"],"release":["5T"],"note":"phone sale"}` marks seats sold or frees them.

The seat list, the seats sold before launch, and the Square entrée IDs live in `src/event.js`.

Deploys automatically from `main` through `.github/workflows/deploy-tickets.yml`. It needs these repository secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SQUARE_ACCESS_TOKEN` and `ADMIN_KEY`.
