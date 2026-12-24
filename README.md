# chalk

Minimal editorial workout prints generated from your **Hevy** training logs — exportable as high-resolution PNGs (including alpha-transparent overlays) and optionally auto-attached straight to your finished Hevy workouts via webhook.

## Print styles

- **Poster** — Warm cotton archival typography (`#F3F0E8`) with adaptive exercise layout (single column for 1–5 lifts, 2-column Swiss grid for 6–8 lifts, smart PR/volume ranking + `+N more` beyond).
- **Ticket** — Physical thermal gym receipt centered on a neutral gallery mat with itemized sets, `*** PR ***` marks, and barcode.
- **Film** — Monochrome 35mm contact-sheet frame plotting every working set as a vertical cadence bar, with PR sets highlighted in amber.
- **Overlay** — Pure white architectural typography with zero boxes, including a true alpha-transparent PNG backdrop for gym photos and Stories.

## Hevy API & OAuth integration

- **OAuth scopes:** `modify-workout` (read workouts + attach generated PNG), `read-exercise`, `read-profile`.
- **Opt-in writes only:** Nothing is ever uploaded unless you click *Attach to this workout* or turn on *Attach to new workouts*.
- **Webhook automation (`POST /api/webhooks/hevy`):** Verifies `Hevy-Signature` HMAC-SHA256 over the raw request body, deduplicates by `workoutId`, respects Hevy's 3-media limit, and responds `200 OK` within 5 seconds.
- **Safe token lifecycle:** Tokens are encrypted at rest with AES-256-GCM; single-use refresh tokens are rotated behind a per-user lock and persisted transactionally.
- **Rate-limit friendly:** Caches recent workouts and syncs incrementally via `GET /v1/workouts/events`.

## Local development

```bash
npm install
npm start
# http://localhost:8080
```

Configure `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, and (optionally) `APP_BASE_URL` and `SESSION_SECRET` as environment variables. Demo mode works out of the box without any credentials.

## License

MIT
