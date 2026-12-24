// Realistic sample Hevy workouts matching Hevy API v1 Workout schema.
// Used for instant zero-login preview and automated rendering verification.

export const DEMO_PROFILE = {
  username: 'alex_lifts',
  weightUnit: 'kg',
  profilePic: null,
};

export const DEMO_WORKOUTS = [
  {
    id: 'demo-push-5',
    title: 'Push Day',
    description: 'Bench felt crisp today.',
    start_time: '2026-12-23T07:42:00Z',
    end_time: '2026-12-23T08:40:00Z',
    created_at: '2026-12-23T08:40:00Z',
    updated_at: '2026-12-23T08:40:00Z',
    media: [],
    _demo: { deltaPct: 11.4, prTemplates: ['tpl-bench', 'tpl-incline-db'] },
    exercises: [
      {
        index: 0,
        title: 'Bench Press (Barbell)',
        exercise_template_id: 'tpl-bench',
        sets: [
          { index: 0, type: 'warmup', weight_kg: 60, reps: 8, rpe: 5.0 },
          { index: 1, type: 'normal', weight_kg: 90, reps: 6, rpe: 7.5 },
          { index: 2, type: 'normal', weight_kg: 95, reps: 6, rpe: 8.0 },
          { index: 3, type: 'normal', weight_kg: 100, reps: 5, rpe: 8.5 },
          { index: 4, type: 'normal', weight_kg: 102.5, reps: 5, rpe: 9.0 },
        ],
      },
      {
        index: 1,
        title: 'Incline Bench Press (Dumbbell)',
        exercise_template_id: 'tpl-incline-db',
        sets: [
          { index: 0, type: 'normal', weight_kg: 32.5, reps: 10, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 35, reps: 9, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 35, reps: 9, rpe: 9.0 },
          { index: 3, type: 'normal', weight_kg: 35, reps: 8, rpe: 9.5 },
        ],
      },
      {
        index: 2,
        title: 'Chest Dip (Weighted)',
        exercise_template_id: 'tpl-dip',
        sets: [
          { index: 0, type: 'normal', weight_kg: 15, reps: 10, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 20, reps: 10, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 20, reps: 9, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 20, reps: 8, rpe: 9.0 },
        ],
      },
      {
        index: 3,
        title: 'Low to High Cable Fly',
        exercise_template_id: 'tpl-fly',
        sets: [
          { index: 0, type: 'normal', weight_kg: 15, reps: 14, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 17.5, reps: 13, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 17.5, reps: 12, rpe: 8.5 },
          { index: 3, type: 'dropset', weight_kg: 12.5, reps: 15, rpe: 9.5 },
        ],
      },
      {
        index: 4,
        title: 'Lateral Raise (Cable)',
        exercise_template_id: 'tpl-lat',
        sets: [
          { index: 0, type: 'normal', weight_kg: 10, reps: 15, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 10, reps: 14, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 10, reps: 14, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 10, reps: 13, rpe: 9.0 },
          { index: 4, type: 'failure', weight_kg: 10, reps: 12, rpe: 10.0 },
        ],
      },
    ],
  },
  {
    id: 'demo-upper-8',
    title: 'Upper Hypertrophy',
    description: 'Full 8-movement bodybuilding session.',
    start_time: '2026-12-22T17:10:00Z',
    end_time: '2026-12-22T18:24:00Z',
    created_at: '2026-12-22T18:24:00Z',
    updated_at: '2026-12-22T18:24:00Z',
    media: [],
    _demo: { deltaPct: 8.3, prTemplates: ['tpl-row', 'tpl-ohp'] },
    exercises: [
      {
        index: 0,
        title: 'Overhead Press (Barbell)',
        exercise_template_id: 'tpl-ohp',
        sets: [
          { index: 0, type: 'warmup', weight_kg: 40, reps: 6, rpe: 5.0 },
          { index: 1, type: 'normal', weight_kg: 60, reps: 6, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 62.5, reps: 6, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 65, reps: 5, rpe: 9.5 },
        ],
      },
      {
        index: 1,
        title: 'Chest Supported Row (Machine)',
        exercise_template_id: 'tpl-row',
        sets: [
          { index: 0, type: 'normal', weight_kg: 75, reps: 10, rpe: 8.0 },
          { index: 1, type: 'normal', weight_kg: 80, reps: 10, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 82.5, reps: 9, rpe: 9.0 },
          { index: 3, type: 'normal', weight_kg: 82.5, reps: 8, rpe: 9.5 },
        ],
      },
      {
        index: 2,
        title: 'Incline Chest Press (Machine)',
        exercise_template_id: 'tpl-inc-mach',
        sets: [
          { index: 0, type: 'normal', weight_kg: 70, reps: 11, rpe: 8.0 },
          { index: 1, type: 'normal', weight_kg: 75, reps: 10, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 75, reps: 9, rpe: 9.0 },
        ],
      },
      {
        index: 3,
        title: 'Lat Pulldown (Cable)',
        exercise_template_id: 'tpl-pulldown',
        sets: [
          { index: 0, type: 'normal', weight_kg: 65, reps: 12, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 70, reps: 10, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 70, reps: 10, rpe: 9.0 },
        ],
      },
      {
        index: 4,
        title: 'Pec Deck Butterfly',
        exercise_template_id: 'tpl-pec',
        sets: [
          { index: 0, type: 'normal', weight_kg: 55, reps: 14, rpe: 8.0 },
          { index: 1, type: 'normal', weight_kg: 55, reps: 13, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 55, reps: 12, rpe: 9.0 },
        ],
      },
      {
        index: 5,
        title: 'Face Pull (Cable)',
        exercise_template_id: 'tpl-face',
        sets: [
          { index: 0, type: 'normal', weight_kg: 22.5, reps: 16, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 25, reps: 15, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 25, reps: 14, rpe: 8.5 },
        ],
      },
      {
        index: 6,
        title: 'Incline Curl (Dumbbell)',
        exercise_template_id: 'tpl-curl',
        sets: [
          { index: 0, type: 'normal', weight_kg: 15, reps: 12, rpe: 8.0 },
          { index: 1, type: 'normal', weight_kg: 15, reps: 11, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 15, reps: 10, rpe: 9.0 },
        ],
      },
      {
        index: 7,
        title: 'Triceps Rope Pushdown',
        exercise_template_id: 'tpl-tri',
        sets: [
          { index: 0, type: 'normal', weight_kg: 27.5, reps: 14, rpe: 8.0 },
          { index: 1, type: 'normal', weight_kg: 30, reps: 12, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 30, reps: 11, rpe: 9.5 },
        ],
      },
    ],
  },
  {
    id: 'demo-lower-5',
    title: 'Lower Strength',
    description: 'Top set squat moved smoothly.',
    start_time: '2026-12-21T18:15:00Z',
    end_time: '2026-12-21T19:19:00Z',
    created_at: '2026-12-21T19:19:00Z',
    updated_at: '2026-12-21T19:19:00Z',
    media: [],
    _demo: { deltaPct: 6.2, prTemplates: ['tpl-squat'] },
    exercises: [
      {
        index: 0,
        title: 'Squat (Barbell)',
        exercise_template_id: 'tpl-squat',
        sets: [
          { index: 0, type: 'warmup', weight_kg: 100, reps: 5, rpe: 5.5 },
          { index: 1, type: 'normal', weight_kg: 130, reps: 6, rpe: 7.5 },
          { index: 2, type: 'normal', weight_kg: 140, reps: 6, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 145, reps: 6, rpe: 9.0 },
        ],
      },
      {
        index: 1,
        title: 'Romanian Deadlift (Barbell)',
        exercise_template_id: 'tpl-rdl',
        sets: [
          { index: 0, type: 'normal', weight_kg: 110, reps: 8, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 115, reps: 8, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 120, reps: 8, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 120, reps: 8, rpe: 9.0 },
        ],
      },
      {
        index: 2,
        title: 'Bulgarian Split Squat (Dumbbell)',
        exercise_template_id: 'tpl-bss',
        sets: [
          { index: 0, type: 'normal', weight_kg: 25, reps: 10, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 27.5, reps: 10, rpe: 8.5 },
          { index: 2, type: 'normal', weight_kg: 27.5, reps: 10, rpe: 9.0 },
        ],
      },
      {
        index: 3,
        title: 'Seated Leg Curl (Machine)',
        exercise_template_id: 'tpl-legcurl',
        sets: [
          { index: 0, type: 'normal', weight_kg: 60, reps: 12, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 65, reps: 12, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 65, reps: 11, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 65, reps: 10, rpe: 9.0 },
        ],
      },
      {
        index: 4,
        title: 'Standing Calf Raise (Machine)',
        exercise_template_id: 'tpl-calf',
        sets: [
          { index: 0, type: 'normal', weight_kg: 85, reps: 15, rpe: 7.5 },
          { index: 1, type: 'normal', weight_kg: 90, reps: 14, rpe: 8.0 },
          { index: 2, type: 'normal', weight_kg: 90, reps: 14, rpe: 8.5 },
          { index: 3, type: 'normal', weight_kg: 90, reps: 12, rpe: 9.0 },
        ],
      },
    ],
  },
  {
    id: 'demo-run-core',
    title: 'Morning Run & Core',
    description: 'Easy Zone 2 + bodyweight circuit.',
    start_time: '2026-12-20T07:10:00Z',
    end_time: '2026-12-20T07:56:00Z',
    created_at: '2026-12-20T07:56:00Z',
    updated_at: '2026-12-20T07:56:00Z',
    media: [],
    _demo: { deltaPct: null, prTemplates: [] },
    exercises: [
      {
        index: 0,
        title: 'Running',
        exercise_template_id: 'tpl-run',
        sets: [{ index: 0, type: 'normal', weight_kg: null, reps: null, distance_meters: 6200, duration_seconds: 1980 }],
      },
      {
        index: 1,
        title: 'Hanging Leg Raise',
        exercise_template_id: 'tpl-hlr',
        sets: [
          { index: 0, type: 'normal', weight_kg: null, reps: 15 },
          { index: 1, type: 'normal', weight_kg: null, reps: 14 },
          { index: 2, type: 'normal', weight_kg: null, reps: 12 },
        ],
      },
      {
        index: 2,
        title: 'Plank',
        exercise_template_id: 'tpl-plank',
        sets: [
          { index: 0, type: 'normal', weight_kg: null, reps: null, duration_seconds: 90 },
          { index: 1, type: 'normal', weight_kg: null, reps: null, duration_seconds: 75 },
          { index: 2, type: 'normal', weight_kg: null, reps: null, duration_seconds: 60 },
        ],
      },
      {
        index: 3,
        title: 'Dead Bug',
        exercise_template_id: 'tpl-deadbug',
        sets: [
          { index: 0, type: 'normal', weight_kg: null, reps: 16 },
          { index: 1, type: 'normal', weight_kg: null, reps: 16 },
        ],
      },
    ],
  },
];

export function getDemoWorkoutById(id) {
  return DEMO_WORKOUTS.find((w) => w.id === id) || DEMO_WORKOUTS[0];
}
