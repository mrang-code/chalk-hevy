const KG_TO_LB = 2.20462262;
const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeUnit(unit) {
  return unit === 'lb' || unit === 'lbs' ? 'lb' : 'kg';
}

export function cleanExerciseTitle(rawTitle, stripEquipment = true) {
  let title = String(rawTitle || 'Exercise').trim();
  if (stripEquipment) {
    title = title.replace(/\s*\((Barbell|Dumbbell|Machine|Cable|Kettlebell|Smith Machine|Band|Bodyweight|Weighted|EZ Bar)\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  return title;
}

export function formatNumber(n) {
  return Math.round(n || 0).toLocaleString('en-US');
}

export function formatWeightValue(kg, unit) {
  if (kg == null || !Number.isFinite(kg)) return null;
  if (unit === 'lb') {
    const lb = Math.round((kg * KG_TO_LB) / 2.5) * 2.5;
    return Number.isInteger(lb) ? String(lb) : lb.toFixed(1);
  }
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1);
}

export function formatVolumeValue(kg, unit) {
  return unit === 'lb' ? formatNumber((kg || 0) * KG_TO_LB) : formatNumber(kg || 0);
}

export function formatDateShort(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatTimeShort(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function estimateOneRm(weightKg, reps) {
  if (!weightKg || !reps || reps <= 0) return 0;
  if (reps === 1) return weightKg;
  // Cap reps in Epley so marathon sets do not skew PR detection
  return weightKg * (1 + Math.min(reps, 15) / 30);
}

function getWorkoutDurationMinutes(workout) {
  const start = Date.parse(workout.start_time || '');
  const end = Date.parse(workout.end_time || '');
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return Math.max(1, Math.round((end - start) / 60000));
  }
  return 45;
}

function getAllSets(exercise) {
  const sets = Array.isArray(exercise?.sets) ? exercise.sets : [];
  return sets.filter(Boolean);
}

function calcWorkoutVolumeKg(workout) {
  let vol = 0;
  for (const ex of workout.exercises || []) {
    for (const s of getAllSets(ex)) {
      if (s.weight_kg > 0 && s.reps > 0) vol += s.weight_kg * s.reps;
    }
  }
  return vol;
}

/**
 * Compute prior 30-day rolling average tonnage delta using cached history.
 * Returns null if fewer than 3 prior workouts exist in that window.
 */
function computeBaselineDelta(workout, allWorkouts) {
  if (workout._demo && typeof workout._demo.deltaPct === 'number') {
    return workout._demo.deltaPct;
  }
  if (workout._demo && workout._demo.deltaPct === null) {
    return null;
  }
  const currentTime = Date.parse(workout.start_time || workout.created_at || '');
  if (!Number.isFinite(currentTime)) return null;

  const priorStart = currentTime - 30 * DAY_MS;
  const currentVol = calcWorkoutVolumeKg(workout);
  if (currentVol <= 0) return null;

  const priors = (allWorkouts || []).filter((w) => {
    if (!w || w.id === workout.id) return false;
    const t = Date.parse(w.start_time || w.created_at || '');
    return Number.isFinite(t) && t >= priorStart && t < currentTime && calcWorkoutVolumeKg(w) > 0;
  });

  if (priors.length < 3) return null;
  const avg = priors.reduce((sum, w) => sum + calcWorkoutVolumeKg(w), 0) / priors.length;
  if (avg <= 0) return null;
  return Number((((currentVol - avg) / avg) * 100).toFixed(1));
}

/**
 * Compute best historical weighted e1RM, bodyweight reps, duration, and distance
 * per exercise_template_id strictly before this workout.
 */
function computePriorBests(workout, allWorkouts) {
  const bests = new Map();
  const currentTime = Date.parse(workout.start_time || workout.created_at || '');
  if (!Number.isFinite(currentTime)) return bests;

  for (const w of allWorkouts || []) {
    if (!w || w.id === workout.id) continue;
    const t = Date.parse(w.start_time || w.created_at || '');
    if (!Number.isFinite(t) || t >= currentTime) continue;
    for (const ex of w.exercises || []) {
      const id = ex.exercise_template_id || ex.title;
      if (!id) continue;
      const entry = bests.get(id) || { bestE1rm: 0, bestReps: 0, bestDuration: 0, bestDistance: 0 };
      for (const s of getAllSets(ex)) {
        if (s.type === 'warmup') continue;
        const e1rm = estimateOneRm(s.weight_kg, s.reps);
        if (e1rm > entry.bestE1rm) entry.bestE1rm = e1rm;
        if (!(s.weight_kg > 0) && (Number(s.reps) || 0) > entry.bestReps) {
          entry.bestReps = Number(s.reps);
        }
        if ((Number(s.duration_seconds) || 0) > entry.bestDuration) {
          entry.bestDuration = Number(s.duration_seconds);
        }
        if ((Number(s.distance_meters) || 0) > entry.bestDistance) {
          entry.bestDistance = Number(s.distance_meters);
        }
      }
      bests.set(id, entry);
    }
  }
  return bests;
}

export function normalizeWorkout(workout, allWorkouts = []) {
  const priorBests = computePriorBests(workout, allWorkouts);
  const demoPrs = new Set(workout._demo?.prTemplates || []);
  const hasPriorHistory = (allWorkouts || []).some((w) => {
    if (!w || w.id === workout.id) return false;
    const t = Date.parse(w.start_time || w.created_at || '');
    const ct = Date.parse(workout.start_time || workout.created_at || '');
    return Number.isFinite(t) && Number.isFinite(ct) && t < ct;
  });

  let totalSets = 0;
  let totalVolumeKg = 0;
  let totalReps = 0;
  let totalDistanceMeters = 0;
  let rpeSum = 0;
  let rpeCount = 0;
  const setBars = [];

  const exercises = (workout.exercises || []).map((ex, idx) => {
    const allSets = getAllSets(ex);
    totalSets += allSets.length;

    let exVol = 0;
    let exReps = 0;
    let exDist = 0;
    let exDur = 0;
    let topSet = null;
    let bestE1rm = 0;
    let bestBwReps = 0;
    let bestDuration = 0;
    let bestDistance = 0;

    for (const s of allSets) {
      const w = Number(s.weight_kg) || 0;
      const r = Number(s.reps) || 0;
      const d = Number(s.distance_meters) || 0;
      const dur = Number(s.duration_seconds) || 0;

      // Include all sets in total volume & set count to match Hevy's header exactly
      if (w > 0 && r > 0) exVol += w * r;
      exReps += r;
      exDist += d;
      exDur += dur;

      if (s.type !== 'warmup') {
        if (w <= 0 && r > bestBwReps) bestBwReps = r;
        if (dur > bestDuration) bestDuration = dur;
        if (d > bestDistance) bestDistance = d;
        const rpeVal = Number(s.rpe);
        if (s.rpe != null && Number.isFinite(rpeVal) && rpeVal > 0) {
          rpeSum += rpeVal;
          rpeCount += 1;
        }
      }

      const e1rm = estimateOneRm(w, r);
      const isBetterWeighted = e1rm > bestE1rm || (e1rm === bestE1rm && e1rm > 0 && r > (topSet?.reps || 0));
      const isBetterUnweighted = bestE1rm === 0 && e1rm === 0 && (!topSet || dur > (topSet.durationSeconds || 0) || d > (topSet.distanceMeters || 0) || r > (topSet.reps || 0));
      if (!topSet || isBetterWeighted || isBetterUnweighted) {
        if (e1rm > bestE1rm) bestE1rm = e1rm;
        topSet = { weightKg: w > 0 ? w : null, reps: r > 0 ? r : null, distanceMeters: d > 0 ? d : null, durationSeconds: dur > 0 ? dur : null, rpe: s.rpe ?? null, e1rm };
      }
    }

    totalVolumeKg += exVol;
    totalReps += exReps;
    totalDistanceMeters += exDist;

    const tplId = ex.exercise_template_id || ex.title;
    const prior = priorBests.get(tplId);
    const isWeightedPR = Boolean(prior && bestE1rm > 0 && prior.bestE1rm > 0 && bestE1rm > prior.bestE1rm + 0.25);
    const isBwRepPR = Boolean(prior && bestE1rm === 0 && bestBwReps > 0 && prior.bestReps > 0 && bestBwReps > prior.bestReps);
    const isDurationPR = Boolean(prior && bestE1rm === 0 && bestDuration > 0 && prior.bestDuration > 0 && bestDuration > prior.bestDuration);
    const isDistancePR = Boolean(prior && bestE1rm === 0 && bestDistance > 0 && prior.bestDistance > 0 && bestDistance > prior.bestDistance);
    const isPR = demoPrs.has(tplId) || (hasPriorHistory && (isWeightedPR || isBwRepPR || isDurationPR || isDistancePR));

    // Build per-set bars for Film print
    const maxRef = topSet?.weightKg && topSet?.reps ? topSet.weightKg * Math.max(1, topSet.reps) : 1;
    let prBarPlaced = false;
    for (const s of allSets) {
      let intensity = 0.55;
      if (s.type === 'warmup') {
        intensity = 0.28;
      } else if (s.rpe != null && Number.isFinite(Number(s.rpe))) {
        intensity = Math.max(0.32, Math.min(0.98, (Number(s.rpe) - 4) / 6));
      } else if (s.weight_kg > 0 && s.reps > 0) {
        intensity = Math.max(0.34, Math.min(0.95, (s.weight_kg * s.reps) / (maxRef * 1.1)));
      } else if (s.reps > 0) {
        intensity = Math.max(0.35, Math.min(0.85, s.reps / 20));
      } else if (s.duration_seconds > 0) {
        intensity = Math.max(0.4, Math.min(0.9, s.duration_seconds / 180));
      }
      const isTopSet =
        isPR &&
        !prBarPlaced &&
        s.type !== 'warmup' &&
        topSet &&
        ((topSet.weightKg != null && s.weight_kg === topSet.weightKg && s.reps === topSet.reps) ||
          (topSet.weightKg == null && ((topSet.durationSeconds != null && s.duration_seconds === topSet.durationSeconds) || (topSet.reps != null && s.reps === topSet.reps))));
      if (isTopSet) prBarPlaced = true;
      setBars.push({ v: Number(intensity.toFixed(2)), pr: isTopSet, isWarmup: s.type === 'warmup' });
    }

    return {
      index: idx,
      templateId: tplId,
      title: String(ex.title || 'Exercise'),
      shortTitle: cleanExerciseTitle(ex.title, true),
      sets: allSets.length,
      volumeKg: Math.round(exVol),
      totalReps: exReps,
      distanceMeters: exDist,
      durationSeconds: exDur,
      topWeightKg: topSet?.weightKg ?? null,
      topReps: topSet?.reps ?? null,
      topDistanceMeters: topSet?.distanceMeters ?? null,
      topDurationSeconds: topSet?.durationSeconds ?? null,
      bestE1rm,
      pr: Boolean(isPR),
    };
  });

  // Ensure every workout has at least one sensible bar array
  if (setBars.length === 0) {
    setBars.push({ v: 0.6, pr: false });
  }

  const prCount = exercises.filter((e) => e.pr).length;

  // Pick headline lift: PR with highest e1RM, else any PR, else highest volume weighted lift, else first exercise
  const topLift =
    [...exercises].filter((e) => e.pr && e.topWeightKg).sort((a, b) => b.bestE1rm - a.bestE1rm)[0] ||
    exercises.find((e) => e.pr) ||
    [...exercises].filter((e) => e.topWeightKg).sort((a, b) => b.volumeKg - a.volumeKg)[0] ||
    exercises[0] ||
    null;

  const durationMin = getWorkoutDurationMinutes(workout);
  const deltaPct = computeBaselineDelta(workout, allWorkouts);
  const dateObj = workout.start_time ? new Date(workout.start_time) : new Date();
  const frameNo = `${String(dateObj.getUTCDate()).padStart(2, '0')}A`;

  // Hero metric fallback when tonnage is zero (cardio/bodyweight workouts)
  let heroMode = 'volume';
  if (totalVolumeKg <= 0) {
    if (totalDistanceMeters >= 500) heroMode = 'distance';
    else if (totalReps > 0) heroMode = 'reps';
    else heroMode = 'duration';
  }

  const avgRpe = rpeCount > 0 ? Number((rpeSum / rpeCount).toFixed(1)) : null;
  const description = String(workout.description || '').replace(/\s+/g, ' ').trim().slice(0, 140);

  return {
    id: workout.id,
    title: String(workout.title || 'Workout'),
    description,
    dateShort: formatDateShort(workout.start_time || workout.created_at),
    time: formatTimeShort(workout.start_time || workout.created_at),
    durationMin,
    sets: totalSets,
    volumeKg: Math.round(totalVolumeKg),
    totalReps,
    totalDistanceMeters: Math.round(totalDistanceMeters),
    avgRpe,
    heroMode,
    deltaPct,
    prCount,
    frameNo,
    mediaCount: Array.isArray(workout.media) ? workout.media.length : 0,
    topLift,
    exercises,
    setBars,
  };
}

/**
 * Smart rank exercises for tight layouts:
 * PR lifts first -> highest volume/reps -> preserve original workout order.
 */
export function selectExercises(exercises, maxCount, opts = {}) {
  const hidden = new Set(Array.isArray(opts.hiddenIndices) ? opts.hiddenIndices : []);
  const pinned = new Set(Array.isArray(opts.pinnedIndices) ? opts.pinnedIndices : []);

  const visible = exercises.filter((e) => !hidden.has(e.index));
  if (visible.length <= maxCount) {
    return { items: visible, hiddenCount: 0 };
  }

  const ranked = [...visible].sort((a, b) => {
    const aPin = pinned.has(a.index) ? 1 : 0;
    const bPin = pinned.has(b.index) ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    if (a.pr !== b.pr) return a.pr ? -1 : 1;
    if (a.volumeKg !== b.volumeKg) return b.volumeKg - a.volumeKg;
    return a.index - b.index;
  });

  const chosen = ranked.slice(0, maxCount).sort((a, b) => a.index - b.index);
  return { items: chosen, hiddenCount: visible.length - chosen.length };
}

export function formatExerciseMetric(ex, unit) {
  if (ex.topWeightKg != null && ex.topReps != null) {
    return `${formatWeightValue(ex.topWeightKg, unit)} × ${ex.topReps}`;
  }
  if (ex.topDistanceMeters != null && ex.topDistanceMeters > 0) {
    const km = ex.topDistanceMeters / 1000;
    return km >= 1 ? `${km.toFixed(1)} km` : `${Math.round(ex.topDistanceMeters)} m`;
  }
  if (ex.topDurationSeconds != null && ex.topDurationSeconds > 0) {
    const m = Math.floor(ex.topDurationSeconds / 60);
    const s = Math.round(ex.topDurationSeconds % 60);
    return m > 0 ? `${m}m${s > 0 ? ` ${s}s` : ''}` : `${s}s`;
  }
  if (ex.topReps != null) {
    return `${ex.topReps} reps`;
  }
  return `${ex.sets} sets`;
}
