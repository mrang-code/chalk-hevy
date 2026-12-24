import crypto from 'node:crypto';
import { normalizeUnit } from './stats.js';

const HEVY_AUTH_URL = 'https://hevy.com/oauth/authorize';
const HEVY_TOKEN_URL = 'https://hevy.com/api/token';
const HEVY_API_BASE = 'https://api.hevyapp.com';

export function isHevyOAuthConfigured() {
  return Boolean(process.env.HEVY_CLIENT_ID && process.env.HEVY_CLIENT_SECRET);
}

export function buildAuthorizeUrl({ redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: process.env.HEVY_CLIENT_ID,
    redirect_uri: redirectUri,
    state,
  });
  return `${HEVY_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens(code) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: process.env.HEVY_CLIENT_ID,
    client_secret: process.env.HEVY_CLIENT_SECRET,
  });

  const res = await fetch(HEVY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Hevy token exchange failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

export async function refreshHevyTokens(refreshToken) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: process.env.HEVY_CLIENT_ID,
    client_secret: process.env.HEVY_CLIENT_SECRET,
  });

  const res = await fetch(HEVY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Hevy token refresh failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function hevyGet(accessToken, pathname) {
  const res = await fetch(`${HEVY_API_BASE}${pathname}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 429) {
    throw new Error('Hevy rate limit reached (429). Please retry shortly.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Hevy API ${pathname} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

export async function fetchUserInfo(accessToken) {
  const json = await hevyGet(accessToken, '/v1/user/info');
  const info = json?.data || json || {};
  return {
    id: info.id,
    username: info.username,
    name: info.name,
    weightUnit: normalizeUnit(info.weight_unit),
    isPro: Boolean(info.is_pro),
  };
}

export async function fetchRecentWorkouts(accessToken, maxPages = 3) {
  const collected = [];
  for (let page = 1; page <= maxPages; page++) {
    const json = await hevyGet(accessToken, `/v1/workouts?page=${page}&pageSize=10`);
    const items = Array.isArray(json?.workouts) ? json.workouts : [];
    collected.push(...items);
    if (!json?.page_count || page >= json.page_count || items.length === 0) break;
  }
  return collected;
}

export async function syncWorkoutsIncremental(accessToken, existingWorkouts, sinceIso) {
  if (!existingWorkouts?.length || !sinceIso) {
    return fetchRecentWorkouts(accessToken, 3);
  }
  const byId = new Map(existingWorkouts.map((w) => [w.id, w]));
  let page = 1;
  while (page <= 3) {
    const qs = new URLSearchParams({ page: String(page), pageSize: '10', since: sinceIso });
    const json = await hevyGet(accessToken, `/v1/workouts/events?${qs.toString()}`);
    const events = Array.isArray(json?.events) ? json.events : [];
    for (const ev of events) {
      if (ev.type === 'deleted' && ev.id) {
        byId.delete(ev.id);
      } else if (ev.type === 'updated' && ev.workout?.id) {
        byId.set(ev.workout.id, ev.workout);
      }
    }
    if (!json?.page_count || page >= json.page_count || events.length === 0) break;
    page++;
  }
  return [...byId.values()];
}

export async function fetchWorkoutById(accessToken, workoutId) {
  return hevyGet(accessToken, `/v1/workouts/${encodeURIComponent(workoutId)}`);
}

/**
 * Uploads a raw PNG Buffer to POST /v1/workouts/{workoutId}/images.
 * Per Hevy OpenAPI spec, body is raw binary image/png (NOT multipart/form-data).
 */
export async function uploadWorkoutImage(accessToken, workoutId, pngBuffer) {
  const res = await fetch(`${HEVY_API_BASE}/v1/workouts/${encodeURIComponent(workoutId)}/images`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'image/png',
    },
    body: pngBuffer,
  });
  if (res.status === 429) {
    throw new Error('Hevy image upload rate limit reached (429).');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Hevy image upload failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

export function verifyWebhookSignature(rawBody, signatureHeader, clientSecret) {
  if (!clientSecret || !signatureHeader || !rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', clientSecret).update(rawBody).digest('hex');
  const received = String(signatureHeader);
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
