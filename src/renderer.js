import fs from 'node:fs';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import {
  formatExerciseMetric,
  formatNumber,
  formatVolumeValue,
  formatWeightValue,
  normalizeUnit,
  selectExercises,
} from './stats.js';

const DIMENSIONS = {
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
};

const ACCENTS = {
  vermilion: { dark: '#E85438', light: '#CF3A1E', film: '#E09A3E' },
  cobalt: { dark: '#5492F7', light: '#1F5CC9', film: '#6AA3FF' },
  forest: { dark: '#3FB376', light: '#1B7A4A', film: '#52CC8A' },
  ochre: { dark: '#E3A73B', light: '#A86B11', film: '#E5AE4E' },
  mono: { dark: '#F4F1EA', light: '#141413', film: '#EAE6DF' },
};

const SURFACES = {
  chalk: {
    default: { bg: '#161719', ink: '#F4F1EA', isDark: true },
    greenboard: { bg: '#152620', ink: '#F2EFE6', isDark: true },
    blueprint: { bg: '#132033', ink: '#EEF3FA', isDark: true },
    paper: { bg: '#F2EFE7', ink: '#171614', isDark: false },
  },
  poster: {
    default: { bg: '#F3F0E8', ink: '#141413', isDark: false },
    greenboard: { bg: '#EBF0EC', ink: '#132019', isDark: false },
    blueprint: { bg: '#EDF2F8', ink: '#111E30', isDark: false },
    paper: { bg: '#161614', ink: '#F3F0E8', isDark: true },
  },
  ticket: {
    default: { mat: '#E8E5DE', bg: '#FBF9F4', ink: '#272623', isDark: false },
    greenboard: { mat: '#D7E0D9', bg: '#FBFBF8', ink: '#1D2A22', isDark: false },
    blueprint: { mat: '#D7DFE9', bg: '#FAFBFD', ink: '#1A2535', isDark: false },
    paper: { mat: '#1B1B19', bg: '#FBF9F4', ink: '#272623', isDark: false },
  },
  film: {
    default: { bg: '#111110', ink: '#EAE6DF', isDark: true },
    greenboard: { bg: '#111F1A', ink: '#EAE8E1', isDark: true },
    blueprint: { bg: '#0F1A2B', ink: '#E8EFF8', isDark: true },
    paper: { bg: '#EAE7E0', ink: '#161614', isDark: false },
  },
};

let cachedFonts = null;

function loadFonts() {
  if (cachedFonts) return cachedFonts;
  const base = path.resolve('node_modules');
  cachedFonts = [
    {
      name: 'Inter',
      data: fs.readFileSync(path.join(base, '@fontsource/inter/files/inter-latin-400-normal.woff')),
      weight: 400,
      style: 'normal',
    },
    {
      name: 'Inter',
      data: fs.readFileSync(path.join(base, '@fontsource/inter/files/inter-latin-500-normal.woff')),
      weight: 500,
      style: 'normal',
    },
    {
      name: 'Inter',
      data: fs.readFileSync(path.join(base, '@fontsource/inter/files/inter-latin-700-normal.woff')),
      weight: 700,
      style: 'normal',
    },
    {
      name: 'PlexMono',
      data: fs.readFileSync(path.join(base, '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff')),
      weight: 400,
      style: 'normal',
    },
    {
      name: 'PlexMono',
      data: fs.readFileSync(path.join(base, '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff')),
      weight: 700,
      style: 'normal',
    },
  ];
  return cachedFonts;
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function resolvePalette(style, surface, accent) {
  const themeSurfaces = SURFACES[style] || SURFACES.chalk;
  const surf = themeSurfaces[surface] || themeSurfaces.default;
  const acc = ACCENTS[accent] || ACCENTS.vermilion;
  const isDark = Boolean(surf.isDark);
  const accentColor = style === 'film' && isDark ? acc.film : isDark ? acc.dark : acc.light;
  const monoMuted = accent === 'mono' ? hexToRgba(surf.ink, isDark ? 0.92 : 0.92) : accentColor;

  return {
    bg: surf.bg,
    mat: surf.mat || surf.bg,
    ink: surf.ink,
    isDark,
    accent: monoMuted,
    accentRaw: accentColor,
    inkSoft: hexToRgba(surf.ink, isDark ? 0.72 : 0.68),
    inkMuted: hexToRgba(surf.ink, isDark ? 0.54 : 0.58),
    inkDim: hexToRgba(surf.ink, isDark ? 0.36 : 0.42),
    border: hexToRgba(surf.ink, isDark ? 0.18 : 0.18),
    borderSoft: hexToRgba(surf.ink, isDark ? 0.13 : 0.12),
    borderStrong: hexToRgba(surf.ink, isDark ? 0.24 : 0.24),
    tick: hexToRgba(surf.ink, isDark ? 0.34 : 0.28),
    dust: hexToRgba(surf.ink, isDark ? 1 : 0.55),
    dashed: hexToRgba(surf.ink, 0.35),
  };
}

function h(type, style = {}, children = null, extra = {}) {
  const props = { style, ...extra };
  if (children !== null && children !== undefined) {
    props.children = children;
  }
  return { type, props };
}

function truncateText(text, maxChars) {
  const str = String(text || '');
  if (str.length <= maxChars) return str;
  return str.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
}

function resolveFeaturedLift(workout, opts = {}) {
  const hidden = new Set(Array.isArray(opts.hiddenIndices) ? opts.hiddenIndices : []);
  const pinned = Array.isArray(opts.pinnedIndices) ? opts.pinnedIndices : [];
  for (const idx of pinned) {
    if (hidden.has(idx)) continue;
    const match = (workout.exercises || []).find((e) => e.index === idx);
    if (match) return { lift: match, pinned: true };
  }
  return { lift: workout.topLift || (workout.exercises || [])[0] || null, pinned: false };
}

function heroCopy(workout, unit, opts = {}) {
  const mode = opts.heroStat || 'auto';
  if (mode === 'sets') {
    return { value: String(workout.sets), label: 'sets logged', unitLabel: 'SETS', compact: false };
  }
  if (mode === 'duration') {
    return { value: String(workout.durationMin), label: 'min trained', unitLabel: 'MIN', compact: false };
  }
  if (mode === 'top_lift') {
    const { lift } = resolveFeaturedLift(workout, opts);
    if (lift) {
      if (lift.topWeightKg != null && lift.topReps != null) {
        return {
          value: `${formatWeightValue(lift.topWeightKg, unit)}×${lift.topReps}`,
          label: `${unit} · ${truncateText(lift.shortTitle, 24)}`,
          unitLabel: unit.toUpperCase(),
          compact: true,
        };
      }
      return {
        value: formatExerciseMetric(lift, unit),
        label: truncateText(lift.shortTitle, 24),
        unitLabel: '',
        compact: true,
      };
    }
  }
  if (workout.heroMode === 'distance') {
    const isLb = unit === 'lb';
    const val = isLb ? (workout.totalDistanceMeters / 1609.344).toFixed(1) : (workout.totalDistanceMeters / 1000).toFixed(1);
    return { value: val, label: isLb ? 'mi covered' : 'km covered', unitLabel: isLb ? 'MI' : 'KM', compact: false };
  }
  if (workout.heroMode === 'reps') {
    return { value: formatNumber(workout.totalReps), label: 'reps logged', unitLabel: 'REPS', compact: false };
  }
  if (workout.heroMode === 'duration') {
    return { value: String(workout.durationMin), label: 'min trained', unitLabel: 'MIN', compact: false };
  }
  const value = formatVolumeValue(workout.volumeKg, unit);
  return { value, label: `${unit} lifted`, unitLabel: unit.toUpperCase(), compact: value.length >= 7 };
}

function deltaText(deltaPct) {
  if (deltaPct == null || !Number.isFinite(deltaPct)) return null;
  return `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}% vs 30d`;
}

function headlineLiftText(workout, unit, opts = {}) {
  const { lift, pinned } = resolveFeaturedLift(workout, opts);
  if (!lift) return null;
  const prefix = lift.pr ? 'PR · ' : pinned ? 'PIN · ' : 'Top · ';
  if (lift.topWeightKg != null && lift.topReps != null) {
    return `${prefix}${lift.shortTitle} ${formatWeightValue(lift.topWeightKg, unit)} ${unit} × ${lift.topReps}`;
  }
  return `${prefix}${lift.shortTitle} · ${formatExerciseMetric(lift, unit)}`;
}

function footerIdentity(workout, opts, username) {
  const parts = [];
  if (opts.showHandle && username) parts.push(`@${username.toUpperCase()}`);
  if (opts.customTag) parts.push(opts.customTag.toUpperCase());
  if (parts.length > 0) return truncateText(parts.join(' · '), 30);
  return `${workout.exercises.length} MOVEMENTS`;
}

function buildWorkoutNoteNode(workout, opts, color, fontSize, maxChars, fontFamily = 'Inter', extraStyle = {}) {
  if (!opts.showNote || !workout.description) return null;
  return h(
    'div',
    {
      display: 'flex',
      fontSize,
      fontFamily,
      fontWeight: 400,
      color,
      lineHeight: 1.35,
      ...extraStyle,
    },
    `“${truncateText(workout.description, maxChars)}”`
  );
}

/* ---------- Middle Section Modules ---------- */
function buildMiddleStatsBand(workout, palette, isSquare, fontFamily = 'PlexMono') {
  const col2 = workout.totalReps > 0
    ? { label: 'REPS', val: formatNumber(workout.totalReps) }
    : { label: 'TIME', val: `${workout.durationMin}m` };
  const col3 = workout.avgRpe != null
    ? { label: 'AVG RPE', val: workout.avgRpe.toFixed(1) }
    : workout.totalReps > 0
      ? { label: 'TIME', val: `${workout.durationMin}m` }
      : { label: 'LIFTS', val: String(workout.exercises.length) };

  const stats = [
    { label: 'SETS', val: String(workout.sets) },
    col2,
    col3,
  ];

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      width: '100%',
      paddingTop: isSquare ? 18 : 24,
      paddingBottom: isSquare ? 18 : 24,
      borderTop: `1px solid ${palette.borderSoft}`,
      borderBottom: `1px solid ${palette.borderSoft}`,
      gap: 24,
    },
    stats.map((item) =>
      h('div', { display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }, [
        h('div', { fontFamily, fontSize: isSquare ? 15 : 17, letterSpacing: '0.16em', color: palette.inkMuted }, item.label),
        h('div', { fontFamily: 'Inter', fontSize: isSquare ? 44 : 52, fontWeight: 700, letterSpacing: '-0.03em', color: palette.ink, lineHeight: 1 }, item.val),
      ])
    )
  );
}

function buildSpotlightBand(workout, unit, opts, palette, isSquare) {
  const { lift, pinned } = resolveFeaturedLift(workout, opts);
  if (!lift) return null;
  const tagText = lift.pr ? 'PR LIFT' : pinned ? 'PINNED LIFT' : 'TOP LIFT';
  const metric = formatExerciseMetric(lift, unit);
  const e1rm = lift.bestE1rm > 0 ? `e1RM ${formatWeightValue(lift.bestE1rm, unit)} ${unit}` : null;
  const subParts = [`${lift.sets} sets`];
  if (e1rm) subParts.push(e1rm);

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      width: '100%',
      paddingTop: isSquare ? 18 : 24,
      paddingBottom: isSquare ? 18 : 24,
      borderTop: `1px solid ${palette.borderSoft}`,
      borderBottom: `1px solid ${palette.borderSoft}`,
      gap: 24,
    },
    [
      h('div', { display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }, [
        h('div', { fontFamily: 'PlexMono', fontSize: isSquare ? 15 : 17, letterSpacing: '0.16em', color: lift.pr && opts.showPR ? palette.accent : palette.inkMuted }, tagText),
        h('div', { fontFamily: 'Inter', fontSize: isSquare ? 32 : 38, fontWeight: 600, letterSpacing: '-0.025em', color: palette.ink, lineHeight: 1.1 }, truncateText(lift.shortTitle, 22)),
      ]),
      h('div', { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }, [
        h('div', { fontFamily: 'Inter', fontSize: isSquare ? 38 : 44, fontWeight: 700, letterSpacing: '-0.03em', color: palette.ink, lineHeight: 1 }, metric),
        h('div', { fontFamily: 'PlexMono', fontSize: isSquare ? 16 : 18, color: palette.inkMuted }, subParts.join(' · ')),
      ]),
    ]
  );
}

/* ---------- Serrated Receipt SVG Edge ---------- */
function buildSerratedEdge(width, height, position = 'top', fill = '#FBF9F4') {
  const teeth = 22;
  const step = width / teeth;
  let d = '';
  if (position === 'top') {
    d = `M 0 ${height}`;
    for (let i = 0; i < teeth; i++) {
      d += ` L ${(i + 0.5) * step} 0 L ${(i + 1) * step} ${height}`;
    }
    d += ' Z';
  } else {
    d = `M 0 0`;
    for (let i = 0; i < teeth; i++) {
      d += ` L ${(i + 0.5) * step} ${height} L ${(i + 1) * step} 0`;
    }
    d += ' Z';
  }
  return {
    type: 'svg',
    props: {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      style: { display: 'flex' },
      children: [{ type: 'path', props: { d, fill } }],
    },
  };
}

function buildBarcodeSvg(width, height, color = '#272623') {
  const pattern = [2, 1, 1, 2, 3, 1, 1, 1, 2, 1, 3, 1, 2, 2, 1, 1, 2, 1, 1, 3, 1, 2, 1, 1, 2, 3, 1, 2, 1, 1, 2, 1, 2, 1, 3, 1, 1, 2, 1, 2];
  const total = pattern.reduce((a, b) => a + b, 0);
  const children = [];
  let x = 0;
  pattern.forEach((w, i) => {
    const bw = (w / total) * width;
    if (i % 2 === 0) {
      children.push({
        type: 'rect',
        props: { x: x.toFixed(1), y: 0, width: Math.max(1.5, bw).toFixed(1), height, fill: color },
      });
    }
    x += bw;
  });
  return {
    type: 'svg',
    props: {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      style: { display: 'flex' },
      children,
    },
  };
}

function buildFilmBarsSvg(bars, width, height, showPR, palette) {
  const n = Math.max(1, bars.length);
  const slot = width / n;
  const barW = Math.max(4, Math.min(26, slot * 0.44));
  const children = [
    {
      type: 'line',
      props: { x1: 0, y1: height - 2, x2: width, y2: height - 2, stroke: hexToRgba(palette.ink, 0.22), strokeWidth: 2 },
    },
  ];
  bars.forEach((b, i) => {
    const bh = Math.max(12, Math.round(b.v * (height - 14)));
    const x = i * slot + (slot - barW) / 2;
    const y = height - 4 - bh;
    const fill = showPR && b.pr ? palette.accent : hexToRgba(palette.ink, 0.85);
    children.push({
      type: 'rect',
      props: { x: x.toFixed(1), y, width: barW.toFixed(1), height: bh, fill },
    });
  });
  return {
    type: 'svg',
    props: {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      style: { display: 'flex' },
      children,
    },
  };
}

/* ---------- 1. POSTER ---------- */
function buildPosterTree({ workout, width, height, ratio, unit, opts, username }) {
  const palette = resolvePalette('poster', opts.surface, opts.accent);
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const padX = isSquare ? 76 : 88;
  const padY = isSquare ? 60 : isStory ? 112 : 86;
  const hero = heroCopy(workout, unit, opts);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const headline = opts.showPR ? headlineLiftText(workout, unit, opts) : null;
  const noteNode = buildWorkoutNoteNode(workout, opts, palette.inkMuted, isSquare ? 20 : 22, 58, 'Inter', { marginTop: isSquare ? 10 : 12 });

  const totalEx = workout.exercises.length;
  const density = opts.densityMode || 'auto';
  const allowTwoCol = density !== 'highlights' && (totalEx >= 6 && (totalEx <= 8 || density === 'all'));
  const maxItems = density === 'highlights'
    ? 4
    : allowTwoCol
      ? (isStory ? 12 : 8)
      : isSquare
        ? 5
        : isStory
          ? 6
          : 5;

  const { items, hiddenCount } = selectExercises(workout.exercises, maxItems, opts);
  const useTwoCol = allowTwoCol && items.length >= 6;
  const baseHeroSize = isSquare ? 158 : isStory ? 210 : 200;
  const heroFontSize = hero.compact ? Math.round(baseHeroSize * 0.78) : baseHeroSize;

  const midMode = opts.middleBlock || 'auto';
  const midNode = midMode === 'stats'
    ? buildMiddleStatsBand(workout, palette, isSquare, 'Inter')
    : midMode === 'spotlight'
      ? buildSpotlightBand(workout, unit, opts, palette, isSquare)
      : null;

  const renderExerciseRow = (ex, compact = false) =>
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        width: '100%',
        paddingBottom: compact ? (isSquare ? 7 : 10) : (isSquare ? 8 : 12),
      },
      [
        h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 10 }, [
          h(
            'div',
            { fontSize: compact ? 22 : (isSquare ? 24 : 27), fontWeight: 400, color: palette.ink },
            truncateText(ex.shortTitle, compact ? 18 : 28)
          ),
          opts.showPR && ex.pr
            ? h('div', { fontSize: compact ? 16 : 19, fontWeight: 700, color: palette.accent, letterSpacing: '0.06em' }, 'PR')
            : null,
        ].filter(Boolean)),
        h(
          'div',
          { fontSize: compact ? 20 : (isSquare ? 22 : 25), fontWeight: 400, color: palette.inkMuted },
          formatExerciseMetric(ex, unit)
        ),
      ]
    );

  let logNode = null;
  if (opts.showLog && items.length > 0) {
    if (useTwoCol) {
      const splitIdx = Math.ceil(items.length / 2);
      const left = items.slice(0, splitIdx);
      const right = items.slice(splitIdx);
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: 6 }, [
        h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 40 }, [
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, left.map((ex) => renderExerciseRow(ex, true))),
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, right.map((ex) => renderExerciseRow(ex, true))),
        ]),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 19, color: palette.inkMuted, marginTop: 2 }, `+ ${hiddenCount} more exercise${hiddenCount === 1 ? '' : 's'}`)
          : null,
      ].filter(Boolean));
    } else {
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        ...items.map((ex) => renderExerciseRow(ex, false)),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 20, color: palette.inkMuted, marginTop: 4 }, `+ ${hiddenCount} more exercise${hiddenCount === 1 ? '' : 's'}`)
          : null,
      ].filter(Boolean));
    }
  }

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width,
      height,
      backgroundColor: palette.bg,
      color: palette.ink,
      fontFamily: 'Inter',
      paddingLeft: padX,
      paddingRight: padX,
      paddingTop: padY,
      paddingBottom: padY,
    },
    [
      // Top metadata + title
      h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        h(
          'div',
          {
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: isSquare ? 15 : 22,
            borderBottom: `2px solid ${palette.border}`,
            fontSize: isSquare ? 20 : 22,
            fontWeight: 500,
            letterSpacing: '0.14em',
            color: palette.inkMuted,
          },
          [h('div', {}, workout.dateShort), h('div', {}, `${workout.durationMin} MIN`)]
        ),
        h(
          'div',
          { display: 'flex', fontSize: isSquare ? 34 : 38, fontWeight: 500, letterSpacing: '-0.02em', marginTop: isSquare ? 16 : 26, color: palette.ink },
          truncateText(workout.title, 34)
        ),
      ]),

      // Main stat block
      h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        h(
          'div',
          {
            display: 'flex',
            fontSize: heroFontSize,
            fontWeight: 700,
            lineHeight: 0.94,
            letterSpacing: '-0.045em',
            color: palette.ink,
          },
          hero.value
        ),
        h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 24, marginTop: isSquare ? 14 : 22 }, [
          h('div', { fontSize: isSquare ? 28 : 32, fontWeight: 500, color: palette.ink }, hero.label),
          delta ? h('div', { fontSize: isSquare ? 25 : 28, fontWeight: 400, color: palette.inkMuted }, delta) : null,
        ].filter(Boolean)),
        headline
          ? h(
              'div',
              {
                display: 'flex',
                fontSize: isSquare ? 24 : 27,
                fontWeight: 500,
                color: workout.prCount > 0 ? palette.accent : palette.inkMuted,
                marginTop: isSquare ? 12 : 20,
              },
              truncateText(headline, 44)
            )
          : null,
        noteNode,
      ].filter(Boolean)),

      midNode,

      // Bottom exercise log + footer line
      h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: isSquare ? 14 : 24 }, [
        logNode,
        h(
          'div',
          {
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: isSquare ? 14 : 22,
            borderTop: `2px solid ${palette.borderSoft}`,
            fontSize: isSquare ? 20 : 22,
            fontWeight: 500,
            letterSpacing: '0.12em',
            color: palette.inkMuted,
          },
          [
            h('div', {}, footerIdentity(workout, opts, username)),
            h('div', {}, `${workout.sets} SETS`),
          ]
        ),
      ].filter(Boolean)),
    ].filter(Boolean)
  );
}

/* ---------- 2. TICKET (Gym Receipt) ---------- */
function buildTicketTree({ workout, width, height, ratio, unit, opts, username }) {
  const palette = resolvePalette('ticket', opts.surface, opts.accent);
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const ticketW = isSquare ? 700 : 720;
  const innerPadX = isSquare ? 48 : 56;
  const hero = heroCopy(workout, unit, opts);
  const noteNode = buildWorkoutNoteNode(workout, opts, palette.inkMuted, isSquare ? 15 : 17, 46, 'PlexMono', {
    justifyContent: 'center',
    textAlign: 'center',
    marginTop: 4,
  });

  const density = opts.densityMode || 'auto';
  const maxItems = density === 'highlights'
    ? 4
    : isStory
      ? 12
      : isSquare
        ? 8
        : 9;
  const { items, hiddenCount } = selectExercises(workout.exercises, maxItems, opts);
  const tight = items.length >= 7 || (isSquare && items.length >= 6);
  const itemFontSize = isSquare && items.length >= 6 ? 18 : (tight ? 20 : 22);
  const totalValue = hero.unitLabel ? `${hero.value} ${hero.unitLabel}` : hero.value;

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      width,
      height,
      backgroundColor: palette.mat,
      fontFamily: 'PlexMono',
    },
    [
      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'column',
          width: ticketW,
          boxShadow: '0 22px 54px rgba(20,20,18,0.16)',
        },
        [
          buildSerratedEdge(ticketW, isSquare ? 14 : 18, 'top', palette.bg),
          h(
            'div',
            {
              display: 'flex',
              flexDirection: 'column',
              width: ticketW,
              backgroundColor: palette.bg,
              color: palette.ink,
              paddingLeft: innerPadX,
              paddingRight: innerPadX,
              paddingTop: isSquare ? 26 : 40,
              paddingBottom: isSquare ? 24 : 36,
              gap: isSquare ? 13 : (tight ? 18 : 24),
            },
            [
              // Header
              h(
                'div',
                {
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  paddingBottom: isSquare ? 13 : 20,
                  borderBottom: `2px dashed ${palette.dashed}`,
                  gap: isSquare ? 5 : 8,
                },
                [
                  h('div', { fontSize: isSquare ? 26 : 30, fontWeight: 700, letterSpacing: '0.18em' }, truncateText(workout.title.toUpperCase(), 24)),
                  h('div', { fontSize: isSquare ? 18 : 20, color: palette.inkMuted }, `${workout.dateShort} · ${workout.time}`),
                  noteNode,
                ].filter(Boolean)
              ),

              // Itemized list
              opts.showLog
                ? h(
                    'div',
                    { display: 'flex', flexDirection: 'column', gap: isSquare ? 6 : (tight ? 10 : 14) },
                    [
                      ...items.map((ex) =>
                        h('div', { display: 'flex', flexDirection: 'column', gap: 2 }, [
                          h(
                            'div',
                            { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: itemFontSize },
                            [
                              h('div', {}, truncateText(`${ex.sets}× ${ex.shortTitle.toUpperCase()}`, 24)),
                              h('div', {}, formatExerciseMetric(ex, unit)),
                            ]
                          ),
                          opts.showPR && ex.pr
                            ? h('div', { fontSize: isSquare ? 14 : 17, fontWeight: 700, letterSpacing: '0.08em', paddingLeft: 26, color: palette.accent }, '*** PR ***')
                            : null,
                        ].filter(Boolean))
                      ),
                      hiddenCount > 0
                        ? h(
                            'div',
                            { fontSize: isSquare ? 16 : 18, color: palette.inkMuted, paddingTop: 2 },
                            `+ ${hiddenCount} MORE ITEM${hiddenCount === 1 ? '' : 'S'}`
                          )
                        : null,
                    ].filter(Boolean)
                  )
                : h(
                    'div',
                    {
                      display: 'flex',
                      justifyContent: 'center',
                      paddingTop: isSquare ? 16 : 22,
                      paddingBottom: isSquare ? 16 : 22,
                      fontSize: 21,
                      color: palette.inkSoft,
                    },
                    `${workout.sets} SETS · ${workout.exercises.length} MOVEMENTS`
                  ),

              // Totals
              h(
                'div',
                {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: isSquare ? 6 : 10,
                  paddingTop: isSquare ? 13 : 20,
                  paddingBottom: isSquare ? 13 : 20,
                  borderTop: `2px dashed ${palette.dashed}`,
                  borderBottom: `2px dashed ${palette.dashed}`,
                },
                [
                  h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 24 : 27, fontWeight: 700 }, [
                    h('div', {}, opts.heroStat === 'top_lift' ? 'TOP LIFT' : 'TOTAL'),
                    h('div', {}, totalValue),
                  ]),
                  h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 18 : 20, color: palette.inkSoft }, [
                    h('div', {}, 'TIME'),
                    h('div', {}, `${workout.durationMin} MIN · ${workout.sets} SETS`),
                  ]),
                  opts.showDelta && workout.deltaPct != null
                    ? h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 18 : 20, color: palette.inkSoft }, [
                        h('div', {}, 'VS 30D'),
                        h('div', {}, `${workout.deltaPct >= 0 ? '+' : ''}${workout.deltaPct.toFixed(1)}%`),
                      ])
                    : null,
                ].filter(Boolean)
              ),

              // Barcode & footer
              h('div', { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isSquare ? 8 : 14, paddingTop: 2 }, [
                buildBarcodeSvg(ticketW - innerPadX * 2, isSquare ? 44 : 64, palette.ink),
                h(
                  'div',
                  { fontSize: isSquare ? 16 : 18, letterSpacing: '0.18em', color: palette.inkMuted },
                  footerIdentity(workout, opts, username)
                ),
              ]),
            ]
          ),
          buildSerratedEdge(ticketW, isSquare ? 14 : 18, 'bottom', palette.bg),
        ]
      ),
    ]
  );
}

/* ---------- 3. FILM (35mm Contact Sheet) ---------- */
function buildFilmTree({ workout, width, height, ratio, unit, opts, username }) {
  const palette = resolvePalette('film', opts.surface, opts.accent);
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const outerPad = 56;
  const framePad = isSquare ? 58 : 68;
  const frameW = width - outerPad * 2;
  const hero = heroCopy(workout, unit, opts);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const caption = opts.showPR ? headlineLiftText(workout, unit, opts) : `${workout.sets} sets logged`;
  const noteNode = buildWorkoutNoteNode(workout, opts, palette.inkMuted, 22, 52, 'Inter', { marginTop: 6 });

  const baseHeroSize = isSquare ? 140 : isStory ? 170 : 162;
  const heroFontSize = hero.compact ? Math.round(baseHeroSize * 0.76) : baseHeroSize;
  const midMode = opts.middleBlock || 'auto';

  let middleNode = null;
  if (midMode === 'stats') {
    middleNode = buildMiddleStatsBand(workout, palette, isSquare, 'PlexMono');
  } else if (midMode === 'spotlight') {
    middleNode = buildSpotlightBand(workout, unit, opts, palette, isSquare);
  } else if (midMode === 'minimal') {
    middleNode = opts.showPR && caption
      ? h('div', { fontFamily: 'PlexMono', fontSize: 22, color: workout.prCount > 0 ? palette.accent : palette.inkSoft }, truncateText(caption, 42))
      : h('div', {});
  } else if (opts.showLog) {
    middleNode = h('div', { display: 'flex', flexDirection: 'column', gap: 18 }, [
      buildFilmBarsSvg(workout.setBars, frameW - framePad * 2, isSquare ? 160 : 210, opts.showPR, palette),
      h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontFamily: 'PlexMono', fontSize: 20 }, [
        h('div', { color: palette.inkMuted, letterSpacing: '0.1em' }, 'SET CADENCE'),
        h('div', { color: opts.showPR && workout.prCount > 0 ? palette.accent : palette.inkSoft }, truncateText(caption || '', 32)),
      ]),
    ]);
  } else if (opts.showPR && caption) {
    middleNode = h('div', { fontFamily: 'PlexMono', fontSize: 24, color: palette.accent }, caption);
  } else {
    middleNode = h('div', {});
  }

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width,
      height,
      backgroundColor: palette.bg,
      color: palette.ink,
      fontFamily: 'Inter',
      padding: outerPad,
    },
    [
      // Top film rebate
      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          fontFamily: 'PlexMono',
          fontSize: 18,
          letterSpacing: '0.18em',
          color: palette.inkMuted,
          paddingBottom: 18,
        },
        [h('div', {}, 'HEVY 400'), h('div', {}, workout.frameNo)]
      ),

      // Main frame
      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flex: 1,
          border: `2px solid ${palette.borderStrong}`,
          padding: framePad,
        },
        [
          h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }, [
            h('div', { fontSize: 38, fontWeight: 500, letterSpacing: '-0.02em' }, truncateText(workout.title, 26)),
            h('div', { fontFamily: 'PlexMono', fontSize: 21, color: palette.inkMuted }, workout.dateShort),
          ]),

          h('div', { display: 'flex', flexDirection: 'column', gap: 14 }, [
            h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 18 }, [
              h('div', { fontSize: heroFontSize, fontWeight: 400, lineHeight: 0.96, letterSpacing: '-0.035em' }, hero.value),
              hero.unitLabel ? h('div', { fontSize: 40, fontWeight: 400, color: palette.inkMuted }, hero.unitLabel.toLowerCase()) : null,
            ].filter(Boolean)),
            h(
              'div',
              { fontSize: 27, color: palette.inkSoft },
              `${workout.sets} sets · ${workout.durationMin} min${delta ? ` · ${delta}` : ''}`
            ),
            noteNode,
          ].filter(Boolean)),

          middleNode,
        ]
      ),

      // Bottom film rebate
      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          fontFamily: 'PlexMono',
          fontSize: 18,
          letterSpacing: '0.16em',
          color: palette.inkMuted,
          paddingTop: 18,
        },
        [
          h('div', {}, footerIdentity(workout, opts, username)),
          h('div', {}, `${workout.prCount} PR`),
        ]
      ),
    ]
  );
}

/* ---------- 4. OVERLAY (White Text + Optional Photo) ---------- */
function buildOverlayTree({ workout, width, height, ratio, unit, opts, username, forHevyUpload }) {
  const isSquare = ratio === '1:1';
  const padX = 88;
  const padY = isSquare ? 80 : 104;
  const hero = heroCopy(workout, unit, opts);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const headline = opts.showPR ? headlineLiftText(workout, unit, opts) : null;
  const acc = ACCENTS[opts.accent] || ACCENTS.vermilion;
  const hasPhoto = Boolean(opts.bgImage) && opts.backdrop !== 'transparent';
  const accentText = opts.accent === 'mono' || hasPhoto ? 'rgba(255,255,255,0.95)' : acc.dark;

  // Hevy converts uploaded images to JPEG (no alpha), so force concrete when uploading without a photo
  let backdrop = opts.backdrop || 'concrete';
  if (forHevyUpload && backdrop === 'transparent') backdrop = hasPhoto ? 'photo' : 'concrete';
  if (backdrop === 'photo' && !hasPhoto) backdrop = 'concrete';

  const bgStyle = hasPhoto
    ? { backgroundColor: '#111110' }
    : backdrop === 'transparent'
      ? { backgroundColor: 'rgba(0,0,0,0)' }
      : backdrop === 'charcoal'
        ? { backgroundColor: '#0D0D0D' }
        : { backgroundImage: 'linear-gradient(165deg, #2A2B2E 0%, #1C1D20 55%, #141517 100%)' };

  const { items, hiddenCount } = selectExercises(workout.exercises, 3, opts);
  const summaryLine =
    items.map((e) => truncateText(e.shortTitle, 18)).join(' · ') + (hiddenCount > 0 ? ` · +${hiddenCount} more` : '');
  const baseHeroSize = isSquare ? 136 : 156;
  const heroFontSize = hero.compact ? Math.round(baseHeroSize * 0.78) : baseHeroSize;
  const noteNode = buildWorkoutNoteNode(workout, opts, 'rgba(255,255,255,0.82)', 24, 58, 'Inter', { marginTop: 2 });

  const secondaryLine1 = opts.heroStat === 'duration' ? `${formatVolumeValue(workout.volumeKg, unit)} ${unit}` : `${workout.durationMin} min`;
  const secondaryLine2 = opts.heroStat === 'sets' ? `${formatVolumeValue(workout.volumeKg, unit)} ${unit}` : `${workout.sets} sets`;

  const foreground = h(
    'div',
    {
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width: '100%',
      height: '100%',
      paddingLeft: padX,
      paddingRight: padX,
      paddingTop: padY,
      paddingBottom: padY,
    },
    [
      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          fontSize: 22,
          fontWeight: 500,
          letterSpacing: '0.14em',
          color: 'rgba(255,255,255,0.82)',
        },
        [h('div', {}, truncateText(workout.title.toUpperCase(), 26)), h('div', {}, workout.dateShort)]
      ),

      h('div', { display: 'flex', flexDirection: 'column', gap: 16 }, [
        h('div', { display: 'flex', flexDirection: 'column', gap: 6 }, [
          h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 18 }, [
            h('div', { fontSize: heroFontSize, fontWeight: 700, lineHeight: 0.96, letterSpacing: '-0.04em' }, hero.value),
            hero.unitLabel ? h('div', { fontSize: 44, fontWeight: 500, color: 'rgba(255,255,255,0.85)' }, hero.unitLabel) : null,
          ].filter(Boolean)),
          h('div', { fontSize: 58, fontWeight: 500, lineHeight: 1.08, letterSpacing: '-0.025em', color: 'rgba(255,255,255,0.95)' }, secondaryLine1),
          h('div', { fontSize: 58, fontWeight: 500, lineHeight: 1.08, letterSpacing: '-0.025em', color: 'rgba(255,255,255,0.84)' }, secondaryLine2),
        ]),

        headline || delta || noteNode
          ? h(
              'div',
              {
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                paddingTop: 20,
                borderTop: '2px solid rgba(255,255,255,0.32)',
              },
              [
                headline ? h('div', { fontSize: 28, fontWeight: 500, color: workout.prCount > 0 ? accentText : 'rgba(255,255,255,0.95)' }, truncateText(headline, 44)) : null,
                delta ? h('div', { fontSize: 25, fontWeight: 400, color: 'rgba(255,255,255,0.78)' }, delta) : null,
                noteNode,
              ].filter(Boolean)
            )
          : null,

        opts.showLog && summaryLine
          ? h('div', { display: 'flex', fontSize: 24, color: 'rgba(255,255,255,0.8)', marginTop: 2 }, truncateText(summaryLine, 64))
          : null,

        (opts.showHandle && username) || opts.customTag
          ? h('div', { display: 'flex', fontSize: 22, fontWeight: 500, letterSpacing: '0.14em', color: 'rgba(255,255,255,0.74)', marginTop: 4 }, footerIdentity(workout, opts, username))
          : null,
      ].filter(Boolean)),
    ]
  );

  return h(
    'div',
    {
      position: 'relative',
      display: 'flex',
      width,
      height,
      overflow: 'hidden',
      ...bgStyle,
      color: '#FFFFFF',
      fontFamily: 'Inter',
    },
    hasPhoto
      ? [
          {
            type: 'img',
            props: {
              src: opts.bgImage,
              width,
              height,
              style: {
                position: 'absolute',
                top: 0,
                left: 0,
                width,
                height,
                objectFit: 'cover',
              },
            },
          },
          h('div', {
            position: 'absolute',
            top: 0,
            left: 0,
            width,
            height,
            backgroundImage: 'linear-gradient(180deg, rgba(10,10,10,0.52) 0%, rgba(10,10,10,0.18) 38%, rgba(10,10,10,0.76) 100%)',
          }),
          foreground,
        ]
      : [foreground]
  );
}

/* ---------- 5. CHALK (Slate + Hand-Tallied Set Marks) ---------- */
function buildSlateDustSvg(width, height, dustHex) {
  const dots = [];
  for (let i = 0; i < 160; i++) {
    const px = ((i * 197 + 43) % 997) / 997 * width;
    const py = ((i * 313 + 71) % 991) / 991 * height;
    const r = (i % 5 === 0) ? 2.1 : (i % 3 === 0) ? 1.4 : 0.9;
    const op = (i % 7 === 0) ? 0.085 : (i % 3 === 0) ? 0.05 : 0.032;
    dots.push({
      type: 'circle',
      props: { cx: px.toFixed(1), cy: py.toFixed(1), r: r.toFixed(1), fill: hexToRgba(dustHex, op) },
    });
  }
  return {
    type: 'svg',
    props: {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      style: { position: 'absolute', top: 0, left: 0, display: 'flex' },
      children: dots,
    },
  };
}

function buildChalkTallySvg(bars, maxWidth, showPR, palette) {
  const count = Math.max(1, Math.min(60, bars.length));
  const twoRows = count > 30;
  const gates = [];
  for (let i = 0; i < count; i += 5) {
    gates.push(bars.slice(i, i + 5));
  }

  const strokeH = twoRows ? 56 : 82;
  const strokeW = twoRows ? 5 : 6.2;
  const barGap = twoRows ? 14 : 18;
  const gateW = barGap * 3 + strokeW;
  const gateGap = twoRows ? 30 : 40;
  const rowGap = 28;
  const padY = 12;
  const maxGatesPerRow = twoRows ? Math.ceil(gates.length / 2) : gates.length;

  const naturalRowW = maxGatesPerRow * gateW + Math.max(0, maxGatesPerRow - 1) * gateGap;
  const scale = naturalRowW > maxWidth ? maxWidth / naturalRowW : 1;
  const drawGateW = gateW * scale;
  const drawGateGap = gateGap * scale;
  const drawBarGap = barGap * scale;
  const svgW = Math.round(maxGatesPerRow * drawGateW + Math.max(0, maxGatesPerRow - 1) * drawGateGap + 24);
  const svgH = twoRows ? Math.round(strokeH * 2 + rowGap + padY * 2) : Math.round(strokeH + padY * 2);

  const colorFor = (bar) => {
    if (showPR && bar?.pr) return palette.accent;
    if (bar?.isWarmup) return hexToRgba(palette.ink, 0.34);
    return palette.ink;
  };

  const lines = [];
  gates.forEach((gate, gIdx) => {
    const row = twoRows && gIdx >= maxGatesPerRow ? 1 : 0;
    const col = twoRows ? gIdx % maxGatesPerRow : gIdx;
    const gx = 12 + col * (drawGateW + drawGateGap);
    const gy = padY + row * (strokeH + rowGap);

    for (let j = 0; j < Math.min(4, gate.length); j++) {
      const idx = gIdx * 5 + j;
      const topJitter = ((idx * 17) % 5) - 2;
      const botJitter = ((idx * 23) % 5) - 2;
      const slant = (((idx * 13) % 7) - 3) * 0.9;
      const xBase = gx + j * drawBarGap + strokeW * 0.5;
      lines.push({
        type: 'line',
        props: {
          x1: (xBase + slant).toFixed(1),
          y1: (gy + topJitter).toFixed(1),
          x2: (xBase - slant * 0.7).toFixed(1),
          y2: (gy + strokeH + botJitter).toFixed(1),
          stroke: colorFor(gate[j]),
          strokeWidth: (strokeW * Math.max(0.78, scale)).toFixed(1),
          strokeLinecap: 'round',
        },
      });
    }

    if (gate.length >= 5) {
      const idx = gIdx * 5 + 4;
      const yShift = (((idx * 11) % 5) - 2) * 1.4;
      lines.push({
        type: 'line',
        props: {
          x1: (gx - 7 * scale).toFixed(1),
          y1: (gy + strokeH * 0.74 + yShift).toFixed(1),
          x2: (gx + drawGateW + 5 * scale).toFixed(1),
          y2: (gy + strokeH * 0.24 - yShift * 0.6).toFixed(1),
          stroke: colorFor(gate[4]),
          strokeWidth: (strokeW * Math.max(0.82, scale)).toFixed(1),
          strokeLinecap: 'round',
        },
      });
    }
  });

  return {
    type: 'svg',
    props: {
      width: svgW,
      height: svgH,
      viewBox: `0 0 ${svgW} ${svgH}`,
      style: { display: 'flex' },
      children: lines,
    },
  };
}

function buildCornerTick(top, left, right, bottom, tickColor) {
  const pos = {};
  if (top !== null) pos.top = top;
  if (left !== null) pos.left = left;
  if (right !== null) pos.right = right;
  if (bottom !== null) pos.bottom = bottom;
  return h('div', { position: 'absolute', width: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', ...pos }, [
    h('div', { position: 'absolute', width: 14, height: 1.5, backgroundColor: tickColor }),
    h('div', { position: 'absolute', width: 1.5, height: 14, backgroundColor: tickColor }),
  ]);
}

function buildChalkTree({ workout, width, height, ratio, unit, opts, username }) {
  const palette = resolvePalette('chalk', opts.surface, opts.accent);
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const frameInset = isSquare ? 36 : 42;
  const padX = isSquare ? 52 : 58;
  const padY = isSquare ? 44 : isStory ? 72 : 54;
  const innerW = width - frameInset * 2 - padX * 2;
  const hero = heroCopy(workout, unit, opts);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const headline = opts.showPR ? headlineLiftText(workout, unit, opts) : null;
  const hasPrStroke = opts.showPR && workout.setBars.some((b) => b.pr);
  const hasWarmupStroke = workout.setBars.some((b) => b.isWarmup);
  const noteNode = buildWorkoutNoteNode(workout, opts, palette.inkMuted, isSquare ? 19 : 21, 56, 'Inter', { marginTop: isSquare ? 8 : 10 });

  const totalEx = workout.exercises.length;
  const density = opts.densityMode || 'auto';
  const allowTwoCol = density !== 'highlights' && (totalEx >= 6 && (totalEx <= 8 || density === 'all'));
  const maxItems = density === 'highlights'
    ? 4
    : allowTwoCol
      ? (isStory ? 12 : 8)
      : isSquare
        ? 5
        : isStory
          ? 6
          : 5;
  const { items, hiddenCount } = selectExercises(workout.exercises, maxItems, opts);
  const useTwoCol = allowTwoCol && items.length >= 6;
  const baseHeroSize = isSquare ? 148 : isStory ? 186 : 176;
  const heroFontSize = hero.compact ? Math.round(baseHeroSize * 0.76) : baseHeroSize;

  const midMode = opts.middleBlock || 'auto';
  let middleNode = null;
  if (midMode === 'stats') {
    middleNode = buildMiddleStatsBand(workout, palette, isSquare, 'PlexMono');
  } else if (midMode === 'spotlight') {
    middleNode = buildSpotlightBand(workout, unit, opts, palette, isSquare);
  } else if (midMode !== 'minimal') {
    middleNode = h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        paddingTop: isSquare ? 15 : 22,
        paddingBottom: isSquare ? 15 : 22,
        borderTop: `1px solid ${palette.borderSoft}`,
        borderBottom: `1px solid ${palette.borderSoft}`,
        gap: 12,
      },
      [
        h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, [
          h('div', { fontFamily: 'PlexMono', fontSize: 17, letterSpacing: '0.16em', color: palette.inkMuted }, `SET TALLY · ${workout.sets} TOTAL`),
          hasPrStroke || hasWarmupStroke
            ? h('div', { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 18, fontFamily: 'PlexMono', fontSize: 15, letterSpacing: '0.12em', color: palette.inkMuted }, [
                hasWarmupStroke
                  ? h('div', { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 7 }, [
                      h('div', { width: 10, height: 10, borderRadius: 2, backgroundColor: hexToRgba(palette.ink, 0.34) }),
                      h('div', {}, 'WARM'),
                    ])
                  : null,
                hasPrStroke
                  ? h('div', { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 7 }, [
                      h('div', { width: 10, height: 10, borderRadius: 2, backgroundColor: palette.accent }),
                      h('div', { color: palette.accent }, 'PR'),
                    ])
                  : null,
              ].filter(Boolean))
            : null,
        ].filter(Boolean)),
        buildChalkTallySvg(workout.setBars, innerW, opts.showPR, palette),
      ]
    );
  }

  const renderChalkRow = (ex, compact = false) =>
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        width: '100%',
        paddingBottom: compact ? (isSquare ? 7 : 9) : (isSquare ? 7 : 10),
      },
      [
        h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 9 }, [
          h(
            'div',
            { fontSize: compact ? 21 : (isSquare ? 23 : 26), fontWeight: 400, color: palette.ink },
            truncateText(ex.shortTitle, compact ? 18 : 28)
          ),
          opts.showPR && ex.pr
            ? h('div', { fontSize: compact ? 15 : 17, fontWeight: 700, fontFamily: 'PlexMono', color: palette.accent, letterSpacing: '0.06em' }, 'PR')
            : null,
        ].filter(Boolean)),
        h(
          'div',
          { fontSize: compact ? 19 : (isSquare ? 21 : 24), fontWeight: 400, fontFamily: 'PlexMono', color: palette.inkMuted },
          formatExerciseMetric(ex, unit)
        ),
      ]
    );

  let logNode = null;
  if (opts.showLog && items.length > 0) {
    if (useTwoCol) {
      const splitIdx = Math.ceil(items.length / 2);
      const left = items.slice(0, splitIdx);
      const right = items.slice(splitIdx);
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: 6 }, [
        h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 40 }, [
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, left.map((ex) => renderChalkRow(ex, true))),
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, right.map((ex) => renderChalkRow(ex, true))),
        ]),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 18, fontFamily: 'PlexMono', color: palette.inkMuted, marginTop: 2 }, `+ ${hiddenCount} MORE`)
          : null,
      ].filter(Boolean));
    } else {
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        ...items.map((ex) => renderChalkRow(ex, false)),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 19, fontFamily: 'PlexMono', color: palette.inkMuted, marginTop: 3 }, `+ ${hiddenCount} MORE`)
          : null,
      ].filter(Boolean));
    }
  }

  return h(
    'div',
    {
      position: 'relative',
      display: 'flex',
      width,
      height,
      backgroundColor: palette.bg,
      color: palette.ink,
      fontFamily: 'Inter',
      padding: frameInset,
    },
    [
      buildSlateDustSvg(width, height, palette.ink),

      buildCornerTick(frameInset - 8, frameInset - 8, null, null, palette.tick),
      buildCornerTick(frameInset - 8, null, frameInset - 8, null, palette.tick),
      buildCornerTick(null, frameInset - 8, null, frameInset - 8, palette.tick),
      buildCornerTick(null, null, frameInset - 8, frameInset - 8, palette.tick),

      h(
        'div',
        {
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flex: 1,
          border: `1.5px solid ${palette.border}`,
          paddingLeft: padX,
          paddingRight: padX,
          paddingTop: padY,
          paddingBottom: padY,
        },
        [
          // Top header
          h(
            'div',
            {
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              paddingBottom: isSquare ? 15 : 22,
              borderBottom: `1.5px solid ${palette.border}`,
            },
            [
              h('div', { fontSize: isSquare ? 31 : 35, fontWeight: 500, letterSpacing: '-0.02em', color: palette.ink }, truncateText(workout.title, 26)),
              h('div', { fontFamily: 'PlexMono', fontSize: isSquare ? 18 : 20, letterSpacing: '0.12em', color: palette.inkMuted }, `${workout.dateShort} · ${workout.durationMin}M`),
            ]
          ),

          // Hero stat + tilted PR stamp
          h(
            'div',
            {
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              width: '100%',
            },
            [
              h('div', { display: 'flex', flexDirection: 'column' }, [
                h('div', { fontSize: heroFontSize, fontWeight: 700, lineHeight: 0.94, letterSpacing: '-0.045em', color: palette.ink }, hero.value),
                h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 22, marginTop: isSquare ? 12 : 18 }, [
                  h('div', { fontSize: isSquare ? 26 : 30, fontWeight: 500, color: palette.ink }, hero.label),
                  delta ? h('div', { fontSize: isSquare ? 22 : 25, fontFamily: 'PlexMono', color: palette.inkMuted }, delta) : null,
                ].filter(Boolean)),
                headline
                  ? h(
                      'div',
                      {
                        fontSize: isSquare ? 22 : 25,
                        fontWeight: 500,
                        color: workout.prCount > 0 ? palette.accent : palette.inkSoft,
                        marginTop: isSquare ? 10 : 14,
                      },
                      truncateText(headline, 40)
                    )
                  : null,
                noteNode,
              ].filter(Boolean)),

              opts.showPR && workout.prCount > 0
                ? h(
                    'div',
                    {
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingLeft: 20,
                      paddingRight: 20,
                      paddingTop: 10,
                      paddingBottom: 10,
                      border: `3px solid ${palette.accent}`,
                      borderRadius: 4,
                      transform: 'rotate(-4deg)',
                      marginTop: 16,
                    },
                    [
                      h('div', { fontFamily: 'PlexMono', fontSize: 32, fontWeight: 700, color: palette.accent, letterSpacing: '0.06em', lineHeight: 1 }, `${workout.prCount} PR`),
                      h('div', { fontFamily: 'PlexMono', fontSize: 13, color: palette.accent, letterSpacing: '0.18em', marginTop: 4 }, 'NEW MARK'),
                    ]
                  )
                : h(
                    'div',
                    { fontFamily: 'PlexMono', fontSize: 19, letterSpacing: '0.14em', color: palette.inkMuted, marginTop: 22 },
                    `${workout.sets} SETS`
                  ),
            ]
          ),

          middleNode,

          // Exercise log + footer
          h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: isSquare ? 12 : 18 }, [
            logNode,
            h(
              'div',
              {
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                paddingTop: isSquare ? 12 : 16,
                borderTop: `1px solid ${palette.border}`,
              },
              [
                h(
                  'div',
                  { fontFamily: 'PlexMono', fontSize: 18, letterSpacing: '0.14em', color: palette.inkMuted },
                  footerIdentity(workout, opts, username)
                ),
                h('div', { fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em', color: palette.ink }, 'chalk'),
              ]
            ),
          ].filter(Boolean)),
        ].filter(Boolean)
      ),
    ]
  );
}

export async function renderWorkoutPng({
  workout,
  unit = 'kg',
  style = 'chalk',
  ratio = '1:1',
  backdrop = 'concrete',
  densityMode = 'auto',
  heroStat = 'auto',
  accent = 'vermilion',
  surface = 'default',
  middleBlock = 'auto',
  showPR = true,
  showDelta = true,
  showLog = true,
  showHandle = true,
  showNote = false,
  customTag = '',
  bgImage = null,
  hiddenIndices = [],
  pinnedIndices = [],
  username = 'alex_lifts',
  forHevyUpload = false,
}) {
  const safeRatio = forHevyUpload ? '1:1' : (DIMENSIONS[ratio] ? ratio : '1:1');
  const { width, height } = DIMENSIONS[safeRatio];
  const safeUnit = normalizeUnit(unit);
  const opts = {
    backdrop,
    densityMode,
    heroStat: ['auto', 'top_lift', 'sets', 'duration'].includes(heroStat) ? heroStat : 'auto',
    accent: ACCENTS[accent] ? accent : 'vermilion',
    surface: ['default', 'greenboard', 'blueprint', 'paper'].includes(surface) ? surface : 'default',
    middleBlock: ['auto', 'stats', 'spotlight', 'minimal'].includes(middleBlock) ? middleBlock : 'auto',
    showPR: Boolean(showPR),
    showDelta: Boolean(showDelta),
    showLog: Boolean(showLog),
    showHandle: Boolean(showHandle),
    showNote: Boolean(showNote),
    customTag: String(customTag || '').trim().slice(0, 24),
    bgImage: typeof bgImage === 'string' && bgImage.startsWith('data:image/') ? bgImage : null,
    hiddenIndices,
    pinnedIndices,
  };

  const payload = { workout, width, height, ratio: safeRatio, unit: safeUnit, opts, username, forHevyUpload };

  let tree;
  if (style === 'chalk') tree = buildChalkTree(payload);
  else if (style === 'ticket') tree = buildTicketTree(payload);
  else if (style === 'film') tree = buildFilmTree(payload);
  else if (style === 'overlay') tree = buildOverlayTree(payload);
  else tree = buildPosterTree(payload);

  const svg = await satori(tree, { width, height, fonts: loadFonts() });
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
  });
  const pngData = resvg.render();
  return Buffer.from(pngData.asPng());
}
