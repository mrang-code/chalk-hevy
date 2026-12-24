import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const CONFIG_PATH = path.resolve('firebase-applet-config.json');

const COLLECTIONS = {
  users: 'chalk_users',
  cache: 'chalk_workout_cache',
  webhooks: 'chalk_webhook_events',
  config: 'chalk_config',
};

let dbInstance = null;
let cachedKey = null;
let keyInitPromise = null;

export const DEFAULT_PREFS = {
  style: 'chalk',
  ratio: '1:1',
  backdrop: 'concrete',
  densityMode: 'auto', // 'auto' | 'highlights' | 'all'
  heroStat: 'auto', // 'auto' | 'top_lift' | 'sets' | 'duration'
  accent: 'vermilion', // 'vermilion' | 'cobalt' | 'forest' | 'ochre' | 'mono'
  surface: 'default', // 'default' | 'greenboard' | 'blueprint' | 'paper'
  middleBlock: 'auto', // 'auto' | 'stats' | 'spotlight' | 'minimal'
  showPR: true,
  showDelta: true,
  showLog: true,
  showHandle: true,
  showNote: false,
  customTag: '',
  autoAttach: false, // explicit opt-in only
};

function getDb() {
  if (dbInstance) return dbInstance;
  let config = {};
  if (fs.existsSync(CONFIG_PATH)) {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  }
  const projectId = process.env.GOOGLE_CLOUD_PROJECT || config.projectId;
  const databaseId = process.env.FIRESTORE_DATABASE_ID || config.firestoreDatabaseId || 'midnight-syndicate-db';

  const app = getApps().length ? getApps()[0] : initializeApp(projectId ? { projectId } : undefined);
  dbInstance = getFirestore(app, databaseId);
  dbInstance.settings({ ignoreUndefinedProperties: true });
  return dbInstance;
}

/**
 * Resolves the 32-byte server encryption/signing key.
 * Uses process.env.SESSION_SECRET when supplied; otherwise bootstraps a random
 * 32-byte key in chalk_config/runtime so encrypted tokens & cookies survive cold starts
 * without needing Secret Manager API enablement.
 */
export async function getEncryptionKey() {
  if (cachedKey) return cachedKey;
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) {
    cachedKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedKey;
  }

  if (keyInitPromise) return keyInitPromise;

  keyInitPromise = (async () => {
    const db = getDb();
    const ref = db.collection(COLLECTIONS.config).doc('runtime');
    const keyBytes = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && typeof snap.data()?.sessionKeyB64 === 'string') {
        const buf = Buffer.from(snap.data().sessionKeyB64, 'base64');
        if (buf.length === 32) return buf;
      }
      const generated = crypto.randomBytes(32);
      tx.set(ref, {
        sessionKeyB64: generated.toString('base64'),
        createdAt: new Date().toISOString(),
      });
      return generated;
    });
    cachedKey = keyBytes;
    return cachedKey;
  })().catch((err) => {
    keyInitPromise = null;
    throw err;
  });

  return keyInitPromise;
}

export async function encryptSecret(plaintext) {
  if (!plaintext) return '';
  const key = await getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export async function decryptSecret(payload) {
  if (!payload) return '';
  const parts = String(payload).split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format');
  const [ivB64, tagB64, dataB64] = parts;
  const key = await getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return decrypted.toString('utf8');
}

export async function signSessionToken(userId) {
  const key = await getEncryptionKey();
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: Date.now(), exp: Date.now() + 30 * 24 * 60 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export async function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const key = await getEncryptionKey();
  const expected = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export function sanitizePreferences(input = {}, base = DEFAULT_PREFS) {
  const allowedStyles = new Set(['chalk', 'poster', 'ticket', 'film', 'overlay']);
  const allowedRatios = new Set(['4:5', '1:1', '9:16']);
  const allowedBackdrops = new Set(['concrete', 'charcoal', 'transparent']);
  const allowedDensity = new Set(['auto', 'highlights', 'all']);
  const allowedHeroStat = new Set(['auto', 'top_lift', 'sets', 'duration']);
  const allowedAccents = new Set(['vermilion', 'cobalt', 'forest', 'ochre', 'mono']);
  const allowedSurfaces = new Set(['default', 'greenboard', 'blueprint', 'paper']);
  const allowedMiddle = new Set(['auto', 'stats', 'spotlight', 'minimal']);

  const safeCustomTag = typeof input.customTag === 'string'
    ? input.customTag.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)
    : (typeof base.customTag === 'string' ? base.customTag : DEFAULT_PREFS.customTag);

  return {
    style: allowedStyles.has(input.style) ? input.style : (base.style ?? DEFAULT_PREFS.style),
    ratio: allowedRatios.has(input.ratio) ? input.ratio : (base.ratio ?? DEFAULT_PREFS.ratio),
    backdrop: allowedBackdrops.has(input.backdrop) ? input.backdrop : (base.backdrop ?? DEFAULT_PREFS.backdrop),
    densityMode: allowedDensity.has(input.densityMode) ? input.densityMode : (base.densityMode ?? DEFAULT_PREFS.densityMode),
    heroStat: allowedHeroStat.has(input.heroStat) ? input.heroStat : (base.heroStat ?? DEFAULT_PREFS.heroStat),
    accent: allowedAccents.has(input.accent) ? input.accent : (base.accent ?? DEFAULT_PREFS.accent),
    surface: allowedSurfaces.has(input.surface) ? input.surface : (base.surface ?? DEFAULT_PREFS.surface),
    middleBlock: allowedMiddle.has(input.middleBlock) ? input.middleBlock : (base.middleBlock ?? DEFAULT_PREFS.middleBlock),
    showPR: typeof input.showPR === 'boolean' ? input.showPR : (base.showPR ?? DEFAULT_PREFS.showPR),
    showDelta: typeof input.showDelta === 'boolean' ? input.showDelta : (base.showDelta ?? DEFAULT_PREFS.showDelta),
    showLog: typeof input.showLog === 'boolean' ? input.showLog : (base.showLog ?? DEFAULT_PREFS.showLog),
    showHandle: typeof input.showHandle === 'boolean' ? input.showHandle : (base.showHandle ?? DEFAULT_PREFS.showHandle),
    showNote: typeof input.showNote === 'boolean' ? input.showNote : (base.showNote ?? DEFAULT_PREFS.showNote),
    customTag: safeCustomTag,
    autoAttach: typeof input.autoAttach === 'boolean' ? input.autoAttach : (base.autoAttach ?? DEFAULT_PREFS.autoAttach),
  };
}

export async function upsertHevyUser({ userId, username, profilePic, weightUnit, accessToken, refreshToken, expiresIn }) {
  const db = getDb();
  const ref = db.collection(COLLECTIONS.users).doc(String(userId));
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const [encryptedAccessToken, encryptedRefreshToken] = await Promise.all([
    encryptSecret(accessToken),
    encryptSecret(refreshToken),
  ]);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? snap.data() : {};
    const prefs = sanitizePreferences(existing.preferences || {}, DEFAULT_PREFS);
    tx.set(
      ref,
      {
        userId: String(userId),
        username: String(username || existing.username || 'hevy_user').slice(0, 128),
        profilePic: profilePic ? String(profilePic).slice(0, 1024) : existing.profilePic || null,
        weightUnit: weightUnit === 'lb' ? 'lb' : 'kg',
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenExpiresAt: nowMs + Math.max(60, Number(expiresIn) || 3600) * 1000,
        tokenUpdatedAt: nowMs,
        preferences: prefs,
        createdAt: existing.createdAt || nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  });
}

export async function getHevyUser(userId) {
  if (!userId) return null;
  const snap = await getDb().collection(COLLECTIONS.users).doc(String(userId)).get();
  return snap.exists ? snap.data() : null;
}

export async function updateUserPreferences(userId, partialPrefs) {
  const db = getDb();
  const ref = db.collection(COLLECTIONS.users).doc(String(userId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const current = snap.data().preferences || DEFAULT_PREFS;
    const next = sanitizePreferences(partialPrefs, current);
    tx.update(ref, { preferences: next, updatedAt: new Date().toISOString() });
    return next;
  });
}

export async function updateUserWeightUnit(userId, weightUnit) {
  const unit = weightUnit === 'lb' ? 'lb' : 'kg';
  await getDb().collection(COLLECTIONS.users).doc(String(userId)).set(
    { weightUnit: unit, updatedAt: new Date().toISOString() },
    { merge: true }
  );
}

// Per-user mutex prevents concurrent single-use refresh token rotation within one instance
const refreshLocks = new Map();

export async function getValidAccessToken(userId, refreshFn) {
  const existingLock = refreshLocks.get(userId);
  if (existingLock) return existingLock;

  const task = (async () => {
    const db = getDb();
    const ref = db.collection(COLLECTIONS.users).doc(String(userId));
    const snap = await ref.get();
    if (!snap.exists) throw new Error('User not found');
    const data = snap.data();

    // Reuse token if > 2 minutes remaining
    if (data.tokenExpiresAt && data.tokenExpiresAt - Date.now() > 120_000) {
      return decryptSecret(data.encryptedAccessToken);
    }

    const oldUpdatedAt = data.tokenUpdatedAt || 0;
    const refreshToken = await decryptSecret(data.encryptedRefreshToken);
    if (!refreshToken) throw new Error('Missing refresh token');

    const refreshed = await refreshFn(refreshToken);
    const [encAccess, encRefresh] = await Promise.all([
      encryptSecret(refreshed.access_token),
      encryptSecret(refreshed.refresh_token),
    ]);

    // Save rotated token immediately before returning access token
    await db.runTransaction(async (tx) => {
      const latest = await tx.get(ref);
      if (!latest.exists) return;
      const latestData = latest.data();
      // Only overwrite if another instance hasn't already rotated newer tokens
      if ((latestData.tokenUpdatedAt || 0) === oldUpdatedAt) {
        tx.update(ref, {
          encryptedAccessToken: encAccess,
          encryptedRefreshToken: encRefresh,
          tokenExpiresAt: Date.now() + Math.max(60, Number(refreshed.expires_in) || 3600) * 1000,
          tokenUpdatedAt: Date.now(),
          updatedAt: new Date().toISOString(),
        });
      }
    });

    return refreshed.access_token;
  })().finally(() => {
    refreshLocks.delete(userId);
  });

  refreshLocks.set(userId, task);
  return task;
}

export async function getWorkoutCache(userId) {
  const snap = await getDb().collection(COLLECTIONS.cache).doc(String(userId)).get();
  return snap.exists ? snap.data() : null;
}

export async function saveWorkoutCache(userId, workouts) {
  const capped = (workouts || [])
    .slice()
    .sort((a, b) => Date.parse(b.start_time || 0) - Date.parse(a.start_time || 0))
    .slice(0, 40);

  await getDb().collection(COLLECTIONS.cache).doc(String(userId)).set({
    userId: String(userId),
    workouts: capped,
    lastSyncedAt: new Date().toISOString(),
  });
  return capped;
}

/**
 * Atomic idempotency claim for webhook workoutId so retries (1/5/15m) never double-upload.
 */
export async function claimWebhookEvent(workoutId, userId) {
  const db = getDb();
  const ref = db.collection(COLLECTIONS.webhooks).doc(String(workoutId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const st = snap.data().status;
      if (st === 'attached' || st === 'processing' || st === 'skipped') {
        return { claimed: false, existing: snap.data() };
      }
    }
    tx.set(ref, {
      workoutId: String(workoutId),
      userId: String(userId),
      status: 'processing',
      receivedAt: new Date().toISOString(),
    });
    return { claimed: true };
  });
}

export async function completeWebhookEvent(workoutId, status, reason = '') {
  await getDb().collection(COLLECTIONS.webhooks).doc(String(workoutId)).set(
    {
      status,
      reason: String(reason || '').slice(0, 256),
      completedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export async function deleteUserData(userId) {
  const db = getDb();
  const uid = String(userId);
  await Promise.all([
    db.collection(COLLECTIONS.users).doc(uid).delete(),
    db.collection(COLLECTIONS.cache).doc(uid).delete(),
  ]);
}
