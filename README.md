# chalk

Workout summary cards for Hevy. Export them as PNGs or let chalk attach one to your workout automatically when you finish a session.

Live at [getchalk.cloud.run](https://getchalk.cloud.run).

## Styles

- **Chalk**: dark gym-slate card with hand-tallied set marks and PR stamps.
- **Poster**: light paper layout that adapts from 1 column (up to 5 lifts) to 2 columns (6 to 8 lifts).
- **Ticket**: gym receipt style with itemized lifts, PR tags, and a barcode.
- **Film**: 35mm contact sheet showing every set as a vertical bar.
- **Overlay**: white text overlay with an optional transparent PNG background for stories or gym photos.

## How it works with Hevy

- Uses Hevy OAuth with `modify-workout` and `read-profile` scopes.
- Never writes to your account unless you tap **Attach to Hevy** or turn on **Auto-post new workouts**.
- Listens for `workout.created` webhooks at `POST /api/webhooks/hevy` (verifies `Hevy-Signature` HMAC-SHA256 on the raw body, deduplicates by `workoutId`, skips workouts that already have 3 photos, and responds within 5 seconds).
- Encrypts OAuth tokens at rest (AES-256-GCM) and handles single-use refresh token rotation safely.
- Caches recent workouts and syncs incrementally with `GET /v1/workouts/events`.

## Running locally

```bash
npm install
npm start
# http://localhost:8080
```

Set `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, and optionally `APP_BASE_URL` and `SESSION_SECRET` to enable Hevy sign-in. Sample workouts work out of the box without any env vars.

## License

MIT
