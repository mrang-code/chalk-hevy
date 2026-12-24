import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { DEMO_PROFILE, DEMO_WORKOUTS, getDemoWorkoutById } from './src/demo.js';
import { normalizeUnit, normalizeWorkout } from './src/stats.js';
import { renderWorkoutPng } from './src/renderer.js';
import {
  DEFAULT_PREFS,
  claimWebhookEvent,
  completeWebhookEvent,
  deleteUserData,
  getHevyUser,
  getValidAccessToken,
  getWorkoutCache,
  sanitizePreferences,
  saveWorkoutCache,
  signSessionToken,
  updateUserPreferences,
  updateUserWeightUnit,
  upsertHevyUser,
  verifySessionToken,
} from './src/store.js';
import {
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  fetchRecentWorkouts,
  fetchUserInfo,
  fetchWorkoutById,
  isHevyOAuthConfigured,
  refreshHevyTokens,
  syncWorkoutsIncremental,
  uploadWorkoutImage,
  verifyWebhookSignature,
} from './src/hevy.js';

const app = express();
app.set('trust proxy', 1);
app.use(cookieParser());

const SESSION_COOKIE = 'chalk_session';
const OAUTH_STATE_COOKIE = 'chalk_oauth_state';

function isSecureRequest(req) {
  return Boolean(req.secure || req.get('x-forwarded-proto') === 'https' || process.env.K_SERVICE);
}

function getBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const proto = isSecureRequest(req) ? 'https' : req.protocol;
  return `${proto}://${req.get('host')}`;
}

function setSessionCookie(req, res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

async function getSessionUserId(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

async function processWebhookAttachment(event) {
  const { workoutId, userId } = event;
  const user = await getHevyUser(userId);
  if (!user) {
    return { status: 'skipped', reason: 'unknown user' };
  }
  const prefs = sanitizePreferences(user.preferences || {}, DEFAULT_PREFS);
  if (!prefs.autoAttach) {
    return { status: 'skipped', reason: 'auto-attach disabled' };
  }

  const claim = await claimWebhookEvent(workoutId, userId);
  if (!claim.claimed) {
    return { status: 'duplicate', reason: claim.existing?.status || 'already handled' };
  }

  try {
    const accessToken = await getValidAccessToken(userId, refreshHevyTokens);
    const workout = await fetchWorkoutById(accessToken, workoutId);
    const existingMedia = Array.isArray(workout?.media) ? workout.media.length : 0;
    if (existingMedia >= 3) {
      await completeWebhookEvent(workoutId, 'skipped', 'media limit reached (3/3)');
      return { status: 'skipped', reason: 'media limit reached' };
    }

    const cache = await getWorkoutCache(userId);
    const priorList = cache?.workouts || [];
    const merged = [workout, ...priorList.filter((w) => w.id !== workout.id)];
    const normalized = normalizeWorkout(workout, merged);

    const png = await renderWorkoutPng({
      workout: normalized,
      unit: user.weightUnit || 'kg',
      style: prefs.style,
      ratio: prefs.ratio,
      backdrop: prefs.backdrop,
      densityMode: prefs.densityMode,
      heroStat: prefs.heroStat,
      accent: prefs.accent,
      surface: prefs.surface,
      middleBlock: prefs.middleBlock,
      showPR: prefs.showPR,
      showDelta: prefs.showDelta,
      showLog: prefs.showLog,
      showHandle: prefs.showHandle,
      showNote: prefs.showNote,
      customTag: prefs.customTag,
      username: user.username,
      forHevyUpload: true,
    });

    await uploadWorkoutImage(accessToken, workoutId, png);
    await saveWorkoutCache(userId, merged);
    await completeWebhookEvent(workoutId, 'attached', '');
    return { status: 'attached' };
  } catch (err) {
    console.error('[chalk] webhook attach failed:', err.message);
    await completeWebhookEvent(workoutId, 'failed', err.message);
    return { status: 'failed', reason: err.message };
  }
}

/*
 * Webhook endpoint MUST use express.raw() BEFORE express.json() so HMAC-SHA256
 * is computed over the exact raw request body bytes.
 */
app.post('/api/webhooks/hevy', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  const sig = req.get('hevy-signature') || req.get('Hevy-Signature') || '';
  const secret = process.env.HEVY_CLIENT_SECRET || '';
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');

  if (!secret || !verifyWebhookSignature(rawBody, sig, secret)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  if (event?.type !== 'workout.created' || !event?.workoutId || !event?.userId) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  // Respond 200 OK within Hevy's 5-second window; guard processing at 4.2s
  const workPromise = processWebhookAttachment(event).catch((err) => {
    console.error('[chalk] async webhook error:', err.message);
  });
  const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve({ status: 'accepted' }), 4200));
  const result = await Promise.race([workPromise, timeoutPromise]);
  return res.status(200).json({ ok: true, ...result });
});

app.use(express.json({ limit: '4mb' }));

function sanitizeBgImage(val) {
  if (typeof val !== 'string' || val.length > 2_500_000) return null;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val) ? val : null;
}

/* ---------- Health & Legal ---------- */
app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get('/privacy', (_req, res) => {
  res.sendFile(path.resolve('public/privacy.html'));
});

app.get('/terms', (_req, res) => {
  res.sendFile(path.resolve('public/terms.html'));
});

/* ---------- Hevy OAuth ---------- */
app.get('/auth/hevy', (req, res) => {
  if (!isHevyOAuthConfigured()) {
    return res.redirect('/?error=oauth_unconfigured');
  }
  const state = crypto.randomBytes(24).toString('base64url');
  res.cookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 10 * 60 * 1000,
    path: '/',
  });
  const redirectUri = `${getBaseUrl(req)}/auth/hevy/callback`;
  return res.redirect(buildAuthorizeUrl({ redirectUri, state }));
});

app.get('/auth/hevy/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const savedState = req.cookies?.[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });

  if (error === 'access_denied') {
    return res.redirect('/?error=access_denied');
  }
  if (!code || !state || !savedState || state !== savedState) {
    return res.redirect('/?error=invalid_state');
  }

  try {
    const tokenResp = await exchangeCodeForTokens(String(code));
    const userId = String(tokenResp.user_id || '');
    if (!userId) throw new Error('Missing user_id from Hevy token response');

    let weightUnit = 'kg';
    try {
      const info = await fetchUserInfo(tokenResp.access_token);
      weightUnit = normalizeUnit(info.weightUnit);
    } catch (err) {
      console.warn('[chalk] /v1/user/info skipped:', err.message);
    }

    await upsertHevyUser({
      userId,
      username: tokenResp.username,
      profilePic: tokenResp.profile_pic,
      weightUnit,
      accessToken: tokenResp.access_token,
      refreshToken: tokenResp.refresh_token,
      expiresIn: tokenResp.expires_in,
    });

    try {
      const workouts = await fetchRecentWorkouts(tokenResp.access_token, 3);
      await saveWorkoutCache(userId, workouts);
    } catch (err) {
      console.warn('[chalk] initial workout cache fetch skipped:', err.message);
    }

    const sessionToken = await signSessionToken(userId);
    setSessionCookie(req, res, sessionToken);
    return res.redirect('/');
  } catch (err) {
    console.error('[chalk] OAuth callback failed:', err.message);
    return res.redirect('/?error=oauth_failed');
  }
});

app.post('/api/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

app.delete('/api/account', async (req, res) => {
  const userId = await getSessionUserId(req);
  if (!userId) return res.status(401).json({ error: 'Not signed in' });
  try {
    await deleteUserData(userId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[chalk] account deletion failed:', err.message);
    return res.status(500).json({ error: 'Could not delete account data' });
  }
});

/* ---------- Studio API ---------- */
app.get('/api/status', async (req, res) => {
  const oauthConfigured = isHevyOAuthConfigured();
  const userId = await getSessionUserId(req);
  if (!userId) {
    return res.json({
      connected: false,
      oauthConfigured,
      profile: DEMO_PROFILE,
      preferences: DEFAULT_PREFS,
    });
  }
  try {
    const user = await getHevyUser(userId);
    if (!user) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return res.json({
        connected: false,
        oauthConfigured,
        profile: DEMO_PROFILE,
        preferences: DEFAULT_PREFS,
      });
    }
    return res.json({
      connected: true,
      oauthConfigured,
      profile: {
        username: user.username,
        profilePic: user.profilePic || null,
        weightUnit: normalizeUnit(user.weightUnit),
      },
      preferences: sanitizePreferences(user.preferences || {}, DEFAULT_PREFS),
    });
  } catch (err) {
    console.error('[chalk] status error:', err.message);
    return res.json({
      connected: false,
      oauthConfigured,
      profile: DEMO_PROFILE,
      preferences: DEFAULT_PREFS,
    });
  }
});

app.get('/api/workouts', async (req, res) => {
  const userId = await getSessionUserId(req);
  if (!userId) {
    const normalized = DEMO_WORKOUTS.map((w) => normalizeWorkout(w, DEMO_WORKOUTS));
    return res.json({ connected: false, workouts: normalized, lastSyncedAt: null });
  }

  try {
    let cache = await getWorkoutCache(userId);
    let rawWorkouts = cache?.workouts || [];
    if (!rawWorkouts.length) {
      const accessToken = await getValidAccessToken(userId, refreshHevyTokens);
      rawWorkouts = await fetchRecentWorkouts(accessToken, 3);
      rawWorkouts = await saveWorkoutCache(userId, rawWorkouts);
      cache = { lastSyncedAt: new Date().toISOString() };
    }
    const normalized = rawWorkouts.slice(0, 20).map((w) => normalizeWorkout(w, rawWorkouts));
    return res.json({
      connected: true,
      workouts: normalized,
      lastSyncedAt: cache?.lastSyncedAt || null,
    });
  } catch (err) {
    console.error('[chalk] workouts load error:', err.message);
    return res.status(502).json({ error: err.message || 'Could not load workouts from Hevy' });
  }
});

app.post('/api/workouts/sync', async (req, res) => {
  const userId = await getSessionUserId(req);
  if (!userId) return res.status(401).json({ error: 'Not connected to Hevy' });
  try {
    const accessToken = await getValidAccessToken(userId, refreshHevyTokens);
    const cache = await getWorkoutCache(userId);
    const synced = await syncWorkoutsIncremental(accessToken, cache?.workouts || [], cache?.lastSyncedAt || null);
    const saved = await saveWorkoutCache(userId, synced);
    const normalized = saved.slice(0, 20).map((w) => normalizeWorkout(w, saved));
    return res.json({
      ok: true,
      workouts: normalized,
      lastSyncedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[chalk] sync error:', err.message);
    return res.status(502).json({ error: err.message || 'Sync failed' });
  }
});

app.put('/api/preferences', async (req, res) => {
  const userId = await getSessionUserId(req);
  if (!userId) return res.status(401).json({ error: 'Not connected to Hevy' });
  try {
    const next = await updateUserPreferences(userId, req.body || {});
    if (req.body?.unit) {
      await updateUserWeightUnit(userId, req.body.unit);
    }
    if (!next) return res.status(404).json({ error: 'Account not found' });
    return res.json({ ok: true, preferences: next });
  } catch (err) {
    console.error('[chalk] preferences error:', err.message);
    return res.status(500).json({ error: 'Could not save preferences' });
  }
});

app.post('/api/render', async (req, res) => {
  try {
    const body = req.body || {};
    const workoutId = String(body.workoutId || DEMO_WORKOUTS[0].id);
    const unit = normalizeUnit(body.unit || 'kg');
    const style = ['chalk', 'poster', 'ticket', 'film', 'overlay'].includes(body.style) ? body.style : 'chalk';
    const ratio = ['4:5', '1:1', '9:16'].includes(body.ratio) ? body.ratio : '4:5';
    const backdrop = ['concrete', 'charcoal', 'transparent', 'photo'].includes(body.backdrop) ? body.backdrop : 'concrete';
    const densityMode = ['auto', 'highlights', 'all'].includes(body.densityMode) ? body.densityMode : 'auto';
    const heroStat = ['auto', 'top_lift', 'sets', 'duration'].includes(body.heroStat) ? body.heroStat : 'auto';
    const accent = ['vermilion', 'cobalt', 'forest', 'ochre', 'mono'].includes(body.accent) ? body.accent : 'vermilion';
    const surface = ['default', 'greenboard', 'blueprint', 'paper'].includes(body.surface) ? body.surface : 'default';
    const middleBlock = ['auto', 'stats', 'spotlight', 'minimal'].includes(body.middleBlock) ? body.middleBlock : 'auto';
    const customTag = typeof body.customTag === 'string'
      ? body.customTag.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)
      : '';
    const bgImage = sanitizeBgImage(body.bgImage);
    const hiddenIndices = Array.isArray(body.hiddenIndices) ? body.hiddenIndices.map(Number).filter(Number.isFinite) : [];
    const pinnedIndices = Array.isArray(body.pinnedIndices) ? body.pinnedIndices.map(Number).filter(Number.isFinite) : [];

    let rawWorkout = null;
    let allWorkouts = DEMO_WORKOUTS;
    let username = DEMO_PROFILE.username;

    const userId = await getSessionUserId(req);
    if (userId && !workoutId.startsWith('demo-')) {
      const [user, cache] = await Promise.all([getHevyUser(userId), getWorkoutCache(userId)]);
      if (user) {
        username = user.username || username;
        allWorkouts = cache?.workouts || [];
        rawWorkout = allWorkouts.find((w) => w.id === workoutId) || null;
      }
    }

    if (!rawWorkout) {
      rawWorkout = getDemoWorkoutById(workoutId);
      allWorkouts = DEMO_WORKOUTS;
    }

    const normalized = normalizeWorkout(rawWorkout, allWorkouts);
    const png = await renderWorkoutPng({
      workout: normalized,
      unit,
      style,
      ratio,
      backdrop,
      densityMode,
      heroStat,
      accent,
      surface,
      middleBlock,
      showPR: body.showPR !== false,
      showDelta: body.showDelta !== false,
      showLog: body.showLog !== false,
      showHandle: body.showHandle !== false,
      showNote: Boolean(body.showNote),
      customTag,
      bgImage,
      hiddenIndices,
      pinnedIndices,
      username,
      forHevyUpload: Boolean(body.forHevyUpload),
    });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(png);
  } catch (err) {
    console.error('[chalk] render error:', err);
    return res.status(500).json({ error: 'Render failed' });
  }
});

app.post('/api/workouts/:workoutId/attach', async (req, res) => {
  const userId = await getSessionUserId(req);
  if (!userId) return res.status(401).json({ error: 'Connect your Hevy account first' });

  const workoutId = String(req.params.workoutId || '');
  if (!workoutId || workoutId.startsWith('demo-')) {
    return res.status(400).json({ error: 'Cannot attach to a sample workout' });
  }

  try {
    const user = await getHevyUser(userId);
    if (!user) return res.status(404).json({ error: 'Account not found' });

    const accessToken = await getValidAccessToken(userId, refreshHevyTokens);
    const workout = await fetchWorkoutById(accessToken, workoutId);
    const existingMedia = Array.isArray(workout?.media) ? workout.media.length : 0;
    if (existingMedia >= 3) {
      return res.status(409).json({ error: 'This Hevy workout already has 3 attached photos/videos.' });
    }

    const cache = await getWorkoutCache(userId);
    const allWorkouts = [workout, ...(cache?.workouts || []).filter((w) => w.id !== workout.id)];
    const normalized = normalizeWorkout(workout, allWorkouts);
    const body = req.body || {};

    const customTag = typeof body.customTag === 'string'
      ? body.customTag.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)
      : '';

    const png = await renderWorkoutPng({
      workout: normalized,
      unit: normalizeUnit(body.unit || user.weightUnit || 'kg'),
      style: ['chalk', 'poster', 'ticket', 'film', 'overlay'].includes(body.style) ? body.style : 'chalk',
      ratio: ['4:5', '1:1', '9:16'].includes(body.ratio) ? body.ratio : '4:5',
      backdrop: ['concrete', 'charcoal', 'transparent', 'photo'].includes(body.backdrop) ? body.backdrop : 'concrete',
      densityMode: ['auto', 'highlights', 'all'].includes(body.densityMode) ? body.densityMode : 'auto',
      heroStat: ['auto', 'top_lift', 'sets', 'duration'].includes(body.heroStat) ? body.heroStat : 'auto',
      accent: ['vermilion', 'cobalt', 'forest', 'ochre', 'mono'].includes(body.accent) ? body.accent : 'vermilion',
      surface: ['default', 'greenboard', 'blueprint', 'paper'].includes(body.surface) ? body.surface : 'default',
      middleBlock: ['auto', 'stats', 'spotlight', 'minimal'].includes(body.middleBlock) ? body.middleBlock : 'auto',
      showPR: body.showPR !== false,
      showDelta: body.showDelta !== false,
      showLog: body.showLog !== false,
      showHandle: body.showHandle !== false,
      showNote: Boolean(body.showNote),
      customTag,
      bgImage: sanitizeBgImage(body.bgImage),
      hiddenIndices: Array.isArray(body.hiddenIndices) ? body.hiddenIndices.map(Number).filter(Number.isFinite) : [],
      pinnedIndices: Array.isArray(body.pinnedIndices) ? body.pinnedIndices.map(Number).filter(Number.isFinite) : [],
      username: user.username,
      forHevyUpload: true,
    });

    await uploadWorkoutImage(accessToken, workoutId, png);
    await saveWorkoutCache(userId, allWorkouts.map((w) => (w.id === workout.id ? { ...w, media: [...(w.media || []), { type: 'image' }] } : w)));
    return res.status(201).json({ ok: true, mediaCount: existingMedia + 1 });
  } catch (err) {
    console.error('[chalk] manual attach error:', err.message);
    return res.status(502).json({ error: err.message || 'Could not upload image to Hevy' });
  }
});

/* ---------- Static Assets & SPA Fallback ---------- */
app.use('/fonts/inter', express.static(path.resolve('node_modules/@fontsource/inter/files'), { maxAge: '365d', immutable: true }));
app.use('/fonts/mono', express.static(path.resolve('node_modules/@fontsource/ibm-plex-mono/files'), { maxAge: '365d', immutable: true }));
app.get('/favicon.ico', (_req, res) => res.status(204).end());
app.use(express.static(path.resolve('public'), { extensions: ['html'] }));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  return res.sendFile(path.resolve('public/index.html'));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`chalk listening on http://localhost:${port}`);
});
