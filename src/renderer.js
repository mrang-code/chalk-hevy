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

function heroCopy(workout, unit) {
  if (workout.heroMode === 'distance') {
    const isLb = unit === 'lb';
    const val = isLb ? (workout.totalDistanceMeters / 1609.344).toFixed(1) : (workout.totalDistanceMeters / 1000).toFixed(1);
    return { value: val, label: isLb ? 'mi covered' : 'km covered', unitLabel: isLb ? 'MI' : 'KM' };
  }
  if (workout.heroMode === 'reps') {
    return { value: formatNumber(workout.totalReps), label: 'reps logged', unitLabel: 'REPS' };
  }
  if (workout.heroMode === 'duration') {
    return { value: String(workout.durationMin), label: 'min trained', unitLabel: 'MIN' };
  }
  return { value: formatVolumeValue(workout.volumeKg, unit), label: `${unit} lifted`, unitLabel: unit.toUpperCase() };
}

function deltaText(deltaPct) {
  if (deltaPct == null || !Number.isFinite(deltaPct)) return null;
  return `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}% vs 30d`;
}

function headlineLiftText(workout, unit) {
  const lift = workout.topLift;
  if (!lift) return null;
  if (lift.topWeightKg != null && lift.topReps != null) {
    const prefix = lift.pr ? 'PR · ' : 'Top · ';
    return `${prefix}${lift.shortTitle} ${formatWeightValue(lift.topWeightKg, unit)} ${unit} × ${lift.topReps}`;
  }
  return `${lift.pr ? 'PR · ' : 'Top · '}${lift.shortTitle} · ${formatExerciseMetric(lift, unit)}`;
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

function buildFilmBarsSvg(bars, width, height, showPR) {
  const n = Math.max(1, bars.length);
  const slot = width / n;
  const barW = Math.max(4, Math.min(26, slot * 0.44));
  const children = [
    {
      type: 'line',
      props: { x1: 0, y1: height - 2, x2: width, y2: height - 2, stroke: 'rgba(234,230,223,0.22)', strokeWidth: 2 },
    },
  ];
  bars.forEach((b, i) => {
    const bh = Math.max(12, Math.round(b.v * (height - 14)));
    const x = i * slot + (slot - barW) / 2;
    const y = height - 4 - bh;
    const fill = showPR && b.pr ? '#E09A3E' : 'rgba(234,230,223,0.85)';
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

/* ---------- 1. POSTER (Archival Swiss Print) ---------- */
function buildPosterTree({ workout, width, height, ratio, unit, opts, username }) {
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const padX = isSquare ? 76 : 88;
  const padY = isSquare ? 62 : isStory ? 112 : 88;
  const hero = heroCopy(workout, unit);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const headline = opts.showPR ? headlineLiftText(workout, unit) : null;

  // Adaptive exercise list layout:
  // 1-5: single col | 6-8 (all ratios, not highlights): 2-col Swiss grid | 9+ (or highlights): ranked +N more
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
  const heroFontSize = isSquare ? 158 : isStory ? 210 : 200;

  const renderExerciseRow = (ex, compact = false) =>
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        width: '100%',
        paddingBottom: compact ? (isSquare ? 8 : 10) : (isSquare ? 9 : 12),
      },
      [
        h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 10 }, [
          h(
            'div',
            { fontSize: compact ? 22 : (isSquare ? 24 : 27), fontWeight: 400, color: '#141413' },
            truncateText(ex.shortTitle, compact ? 18 : 28)
          ),
          opts.showPR && ex.pr
            ? h('div', { fontSize: compact ? 16 : 19, fontWeight: 700, color: '#CF3A1E', letterSpacing: '0.06em' }, 'PR')
            : null,
        ].filter(Boolean)),
        h(
          'div',
          { fontSize: compact ? 20 : (isSquare ? 22 : 25), fontWeight: 400, color: '#5E5C57' },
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
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: 8 }, [
        h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: '100%', gap: 40 }, [
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, left.map((ex) => renderExerciseRow(ex, true))),
          h('div', { display: 'flex', flexDirection: 'column', flex: 1 }, right.map((ex) => renderExerciseRow(ex, true))),
        ]),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 19, color: '#787670', marginTop: 2 }, `+ ${hiddenCount} more exercise${hiddenCount === 1 ? '' : 's'}`)
          : null,
      ].filter(Boolean));
    } else {
      logNode = h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        ...items.map((ex) => renderExerciseRow(ex, false)),
        hiddenCount > 0
          ? h('div', { display: 'flex', fontSize: 20, color: '#787670', marginTop: 4 }, `+ ${hiddenCount} more exercise${hiddenCount === 1 ? '' : 's'}`)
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
      backgroundColor: '#F3F0E8',
      color: '#141413',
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
            paddingBottom: isSquare ? 16 : 22,
            borderBottom: '2px solid rgba(20,20,19,0.2)',
            fontSize: isSquare ? 20 : 22,
            fontWeight: 500,
            letterSpacing: '0.14em',
            color: '#5E5C57',
          },
          [h('div', {}, workout.dateShort), h('div', {}, `${workout.durationMin} MIN`)]
        ),
        h(
          'div',
          { display: 'flex', fontSize: isSquare ? 34 : 38, fontWeight: 500, letterSpacing: '-0.02em', marginTop: isSquare ? 18 : 26, color: '#141413' },
          truncateText(workout.title, 34)
        ),
      ]),

      // Monumental centerpiece
      h('div', { display: 'flex', flexDirection: 'column', width: '100%' }, [
        h(
          'div',
          {
            display: 'flex',
            fontSize: heroFontSize,
            fontWeight: 700,
            lineHeight: 0.94,
            letterSpacing: '-0.045em',
            color: '#141413',
          },
          hero.value
        ),
        h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 24, marginTop: isSquare ? 16 : 22 }, [
          h('div', { fontSize: isSquare ? 28 : 32, fontWeight: 500, color: '#141413' }, hero.label),
          delta ? h('div', { fontSize: isSquare ? 25 : 28, fontWeight: 400, color: '#5E5C57' }, delta) : null,
        ].filter(Boolean)),
        headline
          ? h(
              'div',
              {
                display: 'flex',
                fontSize: isSquare ? 24 : 27,
                fontWeight: 500,
                color: workout.prCount > 0 ? '#CF3A1E' : '#5E5C57',
                marginTop: isSquare ? 14 : 22,
              },
              truncateText(headline, 44)
            )
          : null,
      ]),

      // Bottom exercise log + footer line
      h('div', { display: 'flex', flexDirection: 'column', width: '100%', gap: isSquare ? 18 : 26 }, [
        logNode,
        h(
          'div',
          {
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: isSquare ? 16 : 22,
            borderTop: '2px solid rgba(20,20,19,0.16)',
            fontSize: isSquare ? 20 : 22,
            fontWeight: 500,
            letterSpacing: '0.12em',
            color: '#5E5C57',
          },
          [
            h('div', {}, opts.showHandle && username ? `@${username.toUpperCase()}` : `${workout.exercises.length} MOVEMENTS`),
            h('div', {}, `${workout.sets} SETS`),
          ]
        ),
      ].filter(Boolean)),
    ]
  );
}

/* ---------- 2. TICKET (Physical Thermal Receipt on Gallery Mat) ---------- */
function buildTicketTree({ workout, width, height, ratio, unit, opts, username }) {
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const ticketW = isSquare ? 700 : 720;
  const innerPadX = isSquare ? 48 : 56;
  const hero = heroCopy(workout, unit);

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

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      width,
      height,
      backgroundColor: '#E8E5DE',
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
          buildSerratedEdge(ticketW, isSquare ? 14 : 18, 'top', '#FBF9F4'),
          h(
            'div',
            {
              display: 'flex',
              flexDirection: 'column',
              width: ticketW,
              backgroundColor: '#FBF9F4',
              color: '#272623',
              paddingLeft: innerPadX,
              paddingRight: innerPadX,
              paddingTop: isSquare ? 28 : 42,
              paddingBottom: isSquare ? 26 : 38,
              gap: isSquare ? 14 : (tight ? 20 : 26),
            },
            [
              // Header
              h(
                'div',
                {
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  paddingBottom: isSquare ? 14 : 22,
                  borderBottom: '2px dashed rgba(39,38,35,0.35)',
                  gap: isSquare ? 5 : 8,
                },
                [
                  h('div', { fontSize: isSquare ? 26 : 30, fontWeight: 700, letterSpacing: '0.18em' }, truncateText(workout.title.toUpperCase(), 24)),
                  h('div', { fontSize: isSquare ? 18 : 20, color: 'rgba(39,38,35,0.62)' }, `${workout.dateShort} · ${workout.time}`),
                ]
              ),

              // Itemized list
              opts.showLog
                ? h(
                    'div',
                    { display: 'flex', flexDirection: 'column', gap: isSquare ? 7 : (tight ? 10 : 14) },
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
                            ? h('div', { fontSize: isSquare ? 14 : 17, fontWeight: 700, letterSpacing: '0.08em', paddingLeft: 26 }, '*** PR ***')
                            : null,
                        ].filter(Boolean))
                      ),
                      hiddenCount > 0
                        ? h(
                            'div',
                            { fontSize: isSquare ? 16 : 18, color: 'rgba(39,38,35,0.6)', paddingTop: 2 },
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
                      color: 'rgba(39,38,35,0.72)',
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
                  paddingTop: isSquare ? 14 : 20,
                  paddingBottom: isSquare ? 14 : 20,
                  borderTop: '2px dashed rgba(39,38,35,0.35)',
                  borderBottom: '2px dashed rgba(39,38,35,0.35)',
                },
                [
                  h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 24 : 27, fontWeight: 700 }, [
                    h('div', {}, 'TOTAL'),
                    h('div', {}, `${hero.value} ${hero.unitLabel}`),
                  ]),
                  h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 18 : 20, color: 'rgba(39,38,35,0.7)' }, [
                    h('div', {}, 'TIME'),
                    h('div', {}, `${workout.durationMin} MIN · ${workout.sets} SETS`),
                  ]),
                  opts.showDelta && workout.deltaPct != null
                    ? h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: isSquare ? 18 : 20, color: 'rgba(39,38,35,0.7)' }, [
                        h('div', {}, 'VS 30D'),
                        h('div', {}, `${workout.deltaPct >= 0 ? '+' : ''}${workout.deltaPct.toFixed(1)}%`),
                      ])
                    : null,
                ].filter(Boolean)
              ),

              // Barcode & footer
              h('div', { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isSquare ? 8 : 14, paddingTop: 2 }, [
                buildBarcodeSvg(ticketW - innerPadX * 2, isSquare ? 46 : 66, '#272623'),
                h(
                  'div',
                  { fontSize: isSquare ? 16 : 18, letterSpacing: '0.18em', color: 'rgba(39,38,35,0.58)' },
                  opts.showHandle && username ? `@${username.toUpperCase()}` : `NO. ${workout.frameNo}`
                ),
              ]),
            ]
          ),
          buildSerratedEdge(ticketW, isSquare ? 14 : 18, 'bottom', '#FBF9F4'),
        ]
      ),
    ]
  );
}

/* ---------- 3. FILM (35mm Monochrome Contact Sheet) ---------- */
function buildFilmTree({ workout, width, height, ratio, unit, opts, username }) {
  const isSquare = ratio === '1:1';
  const isStory = ratio === '9:16';
  const outerPad = 56;
  const framePad = isSquare ? 58 : 68;
  const frameW = width - outerPad * 2;
  const hero = heroCopy(workout, unit);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const caption = opts.showPR ? headlineLiftText(workout, unit) : `${workout.sets} sets logged`;

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width,
      height,
      backgroundColor: '#111110',
      color: '#EAE6DF',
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
          color: 'rgba(234,230,223,0.48)',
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
          border: '2px solid rgba(234,230,223,0.22)',
          padding: framePad,
        },
        [
          h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }, [
            h('div', { fontSize: 38, fontWeight: 500, letterSpacing: '-0.02em' }, truncateText(workout.title, 26)),
            h('div', { fontFamily: 'PlexMono', fontSize: 21, color: 'rgba(234,230,223,0.5)' }, workout.dateShort),
          ]),

          h('div', { display: 'flex', flexDirection: 'column', gap: 14 }, [
            h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 18 }, [
              h('div', { fontSize: isSquare ? 140 : isStory ? 170 : 162, fontWeight: 400, lineHeight: 0.96, letterSpacing: '-0.035em' }, hero.value),
              h('div', { fontSize: 40, fontWeight: 400, color: 'rgba(234,230,223,0.5)' }, hero.unitLabel.toLowerCase()),
            ]),
            h(
              'div',
              { fontSize: 27, color: 'rgba(234,230,223,0.58)' },
              `${workout.sets} sets · ${workout.durationMin} min${delta ? ` · ${delta}` : ''}`
            ),
          ]),

          opts.showLog
            ? h('div', { display: 'flex', flexDirection: 'column', gap: 18 }, [
                buildFilmBarsSvg(workout.setBars, frameW - framePad * 2, isSquare ? 160 : 210, opts.showPR),
                h('div', { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontFamily: 'PlexMono', fontSize: 20 }, [
                  h('div', { color: 'rgba(234,230,223,0.5)', letterSpacing: '0.1em' }, 'SET CADENCE'),
                  h('div', { color: opts.showPR && workout.prCount > 0 ? '#E09A3E' : 'rgba(234,230,223,0.72)' }, truncateText(caption || '', 32)),
                ]),
              ])
            : opts.showPR && caption
              ? h('div', { fontFamily: 'PlexMono', fontSize: 24, color: '#E09A3E' }, caption)
              : h('div', {}),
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
          color: 'rgba(234,230,223,0.48)',
          paddingTop: 18,
        },
        [
          h('div', {}, opts.showHandle && username ? `@${username.toUpperCase()}` : `${workout.exercises.length} EXERCISES`),
          h('div', {}, `→ ${workout.prCount} PR`),
        ]
      ),
    ]
  );
}

/* ---------- 4. OVERLAY (Pure White Architectural Sticker) ---------- */
function buildOverlayTree({ workout, width, height, ratio, unit, opts, username, forHevyUpload }) {
  const isSquare = ratio === '1:1';
  const padX = 88;
  const padY = isSquare ? 82 : 104;
  const hero = heroCopy(workout, unit);
  const delta = opts.showDelta ? deltaText(workout.deltaPct) : null;
  const headline = opts.showPR ? headlineLiftText(workout, unit) : null;

  // Hevy converts uploaded images to JPEG (no alpha), so force concrete when uploading
  const backdrop = forHevyUpload && opts.backdrop === 'transparent' ? 'concrete' : (opts.backdrop || 'concrete');
  const bgStyle =
    backdrop === 'transparent'
      ? { backgroundColor: 'rgba(0,0,0,0)' }
      : backdrop === 'charcoal'
        ? { backgroundColor: '#0D0D0D' }
        : { backgroundImage: 'linear-gradient(165deg, #2A2B2E 0%, #1C1D20 55%, #141517 100%)' };

  const { items, hiddenCount } = selectExercises(workout.exercises, 3, opts);
  const summaryLine =
    items.map((e) => e.shortTitle).join(' · ') + (hiddenCount > 0 ? ` · +${hiddenCount} more` : '');

  return h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      width,
      height,
      ...bgStyle,
      color: '#FFFFFF',
      fontFamily: 'Inter',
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
          color: 'rgba(255,255,255,0.78)',
        },
        [h('div', {}, truncateText(workout.title.toUpperCase(), 26)), h('div', {}, workout.dateShort)]
      ),

      h('div', { display: 'flex', flexDirection: 'column', gap: 18 }, [
        h('div', { display: 'flex', flexDirection: 'column', gap: 6 }, [
          h('div', { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: 18 }, [
            h('div', { fontSize: isSquare ? 136 : 156, fontWeight: 700, lineHeight: 0.96, letterSpacing: '-0.04em' }, hero.value),
            h('div', { fontSize: 44, fontWeight: 500, color: 'rgba(255,255,255,0.82)' }, hero.unitLabel),
          ]),
          h('div', { fontSize: 64, fontWeight: 500, lineHeight: 1.08, letterSpacing: '-0.025em', color: 'rgba(255,255,255,0.95)' }, `${workout.durationMin} min`),
          h('div', { fontSize: 64, fontWeight: 500, lineHeight: 1.08, letterSpacing: '-0.025em', color: 'rgba(255,255,255,0.84)' }, `${workout.sets} sets`),
        ]),

        headline || delta
          ? h(
              'div',
              {
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                paddingTop: 22,
                borderTop: '2px solid rgba(255,255,255,0.28)',
              },
              [
                headline ? h('div', { fontSize: 28, fontWeight: 500, color: 'rgba(255,255,255,0.95)' }, truncateText(headline, 44)) : null,
                delta ? h('div', { fontSize: 26, fontWeight: 400, color: 'rgba(255,255,255,0.72)' }, delta) : null,
              ].filter(Boolean)
            )
          : null,

        opts.showLog && summaryLine
          ? h('div', { display: 'flex', fontSize: 24, color: 'rgba(255,255,255,0.78)', marginTop: 4 }, truncateText(summaryLine, 64))
          : null,

        opts.showHandle && username
          ? h('div', { display: 'flex', fontSize: 22, fontWeight: 500, letterSpacing: '0.14em', color: 'rgba(255,255,255,0.68)', marginTop: 6 }, `@${username.toUpperCase()}`)
          : null,
      ].filter(Boolean)),
    ]
  );
}

export async function renderWorkoutPng({
  workout,
  unit = 'kg',
  style = 'poster',
  ratio = '1:1',
  backdrop = 'concrete',
  densityMode = 'auto',
  showPR = true,
  showDelta = true,
  showLog = true,
  showHandle = true,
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
    showPR: Boolean(showPR),
    showDelta: Boolean(showDelta),
    showLog: Boolean(showLog),
    showHandle: Boolean(showHandle),
    hiddenIndices,
    pinnedIndices,
  };

  const payload = { workout, width, height, ratio: safeRatio, unit: safeUnit, opts, username, forHevyUpload };

  let tree;
  if (style === 'ticket') tree = buildTicketTree(payload);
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
