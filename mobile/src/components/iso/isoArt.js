/**
 * Isometric artwork, drawn from numbers instead of image files.
 *
 * Every object is a list of flat shapes in one coordinate system:
 *   x runs down-right, y runs down-left, z runs up.
 * box() and friends pick the lighter top and darker sides, which is what makes the
 * result look solid. Shapes are painted in list order, so list the far ones first.
 */

const COS = 0.866;
const SIN = 0.5;

/** 3D point -> screen point. */
export const project = (x, y, z = 0) => [(x - y) * COS, (x + y) * SIN - z];

/** Mix a #rrggbb colour with white (amount > 0) or black (amount < 0). */
export const shade = (hex, amount) => {
  const target = amount > 0 ? 255 : 0;
  const k = Math.abs(amount);
  const part = (i) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(v + (target - v) * k).toString(16).padStart(2, '0');
  };
  return `#${part(1)}${part(3)}${part(5)}`;
};

const n = (v) => +v.toFixed(2);

const poly = (points, fill, round = 1.6) => ({
  type: 'path',
  d: `M${points.map((p) => p.map(n).join(' ')).join('L')}Z`,
  fill,
  round,
  pts: points,
});

const quad3 = (pts, fill, round) => poly(pts.map((p) => project(...p)), fill, round);

const box = (x, y, z, w, d, h, color, round) => [
  quad3([[x, y + d, z + h], [x + w, y + d, z + h], [x + w, y + d, z], [x, y + d, z]], color, round),
  quad3([[x + w, y + d, z + h], [x + w, y, z + h], [x + w, y, z], [x + w, y + d, z]], shade(color, -0.22), round),
  quad3([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, 0.32), round),
];

const disc = (x, y, z, r, h, color) => {
  const [cx, cy] = project(x, y, z);
  const rx = r * 1.2247;
  const ry = r * 0.7071;
  const pts = [[cx - rx, cy - h - ry], [cx + rx, cy + ry]];
  return [
    {
      type: 'path',
      d: `M${n(cx - rx)} ${n(cy - h)}V${n(cy)}A${n(rx)} ${n(ry)} 0 0 0 ${n(cx + rx)} ${n(cy)}V${n(cy - h)}Z`,
      fill: shade(color, -0.2),
      pts,
    },
    { type: 'ellipse', cx, cy: cy - h, rx, ry, fill: shade(color, 0.25), pts },
  ];
};

const ring = (x, y, z, r, stroke, strokeWidth) => {
  const [cx, cy] = project(x, y, z);
  return { type: 'ellipse', cx, cy, rx: r * 1.2247, ry: r * 0.7071, fill: 'none', stroke, strokeWidth, pts: [] };
};

// Flat drawing placed on a face. `at` is the 3D point of its top-left corner.
const FACES = {
  left: [COS, SIN, 0, 1],
  right: [COS, -SIN, 0, 1],
  top: [COS, SIN, -COS, SIN],
};
const decal = (face, at, d, props, scale = 1) => {
  const [ox, oy] = project(...at);
  return {
    type: 'path',
    d,
    matrix: [...FACES[face].map((v) => n(v * scale)), n(ox), n(oy)],
    pts: [],
    ...props,
  };
};

const rect = (x, y, w, h, r = 0) => (r
  ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  : `M${x} ${y}H${x + w}V${y + h}H${x}Z`);
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** A flat 24x24 glyph standing up and given real thickness. */
const extrude = (d, color, { depth = 9, scale = 1.9, at = [0, 0, 0], round = 0.8, side } = {}) => {
  const layers = [];
  const size = 24 * scale;
  const [x, y, z] = at;
  const dark = side || shade(color, -0.3);
  for (let k = depth; k > 0; k -= 1) {
    layers.push(decal('left', [x, y - k, z + size], d, { fill: k === depth ? shade(dark, -0.12) : dark, stroke: dark, strokeWidth: round }, scale));
  }
  layers.push(decal('left', [x, y, z + size], d, { fill: color, stroke: color, strokeWidth: round }, scale));
  // Glyphs do not reach the corners of their 24x24 grid, so measure a slightly smaller box
  const inset = 2.6 * scale;
  const a = project(x + inset, y, z + size - inset);
  const b = project(x + size - inset, y, z + inset);
  layers[0].pts = [[a[0], a[1] - depth * SIN], [b[0] + depth * COS, b[1]]];
  return layers;
};

const GLYPH = {
  star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  bolt: 'M14 1 3.500 14H11l-1.500 9L20.500 9.500H13z',
  check: 'M9.200 20.500 1.800 13.100 5.300 9.600 9.200 13.500 18.700 4 22.200 7.500z',
  // Skewed on purpose: it straightens into an X when drawn on the left face
  cross: 'M16 15.3L18.12 12.4L14.12 10.94L18.12 5.48L16 4.7L12 10.16L8 8.7L5.88 11.6L9.88 13.06L5.88 18.52L8 19.3L12 13.84z',
  bell: 'M12 22.500c1.400 0 2.500-1 2.500-2.200h-5c0 1.200 1.100 2.200 2.500 2.200zM19 15.500V11c0-3.200-1.900-5.800-5-6.500V4a2 2 0 0 0-4 0v.500C6.900 5.200 5 7.800 5 11v4.500L3 18v1.200h18V18z',
  chat: 'M20 2.500H4a2.500 2.500 0 0 0-2.500 2.500v16.500L6 17.500h14a2.500 2.500 0 0 0 2.500-2.500V5A2.500 2.500 0 0 0 20 2.500z',
  shield: 'M12 1 3 4.800V11c0 5.500 3.800 10.700 9 12 5.200-1.300 9-6.500 9-12V4.800z',
  phone: 'M6.620 10.790c1.440 2.830 3.760 5.140 6.590 6.590l2.200-2.200c.270-.270.670-.360 1.020-.240 1.120.370 2.330.570 3.570.570.550 0 1 .450 1 1V20c0 .550-.450 1-1 1-9.390 0-17-7.610-17-17 0-.550.450-1 1-1h3.500c.550 0 1 .450 1 1 0 1.250.200 2.450.570 3.570.110.350.030.740-.250 1.020z',
  user: 'M12 11.500a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13c-5 0-9.500 2.500-9.500 6.500V22h19v-2.500C21.500 15.500 17 13 12 13z',
  wrench: 'M22.700 19l-9.100-9.100c.900-2.300.400-5-1.500-6.900-2-2-5-2.400-7.400-1.300L9 6 6 9 1.600 4.700C.400 7.100.900 10.100 2.900 12.100c1.900 1.900 4.600 2.400 6.900 1.500l9.100 9.100c.400.400 1 .400 1.400 0l2.300-2.300c.500-.400.500-1.100.100-1.400z',
  pin: 'M12 1C7.600 1 4 4.600 4 9c0 5.800 8 14 8 14s8-8.200 8-14c0-4.400-3.600-8-8-8z',
  crown: 'M2 6.500l5 4L12 3l5 7.500 5-4L20 20H4z',
  moon: 'M12.500 2.500a9.700 9.700 0 1 0 9 12.500A8 8 0 0 1 12.500 2.500z',
  flame: 'M13.500 1s.700 2.650.700 4.800c0 2.060-1.300 3.700-3.400 3.700-2 0-3.600-1.600-3.600-3.700C5.200 7.900 4 11 4 14.200 4 18.600 7.600 22.500 12 22.500s8-3.900 8-8.300C20 8.900 17.400 4.100 13.500 1z',
};

const C = {
  purple: '#7C5CFF',
  violet: '#6C47FF',
  pink: '#FF5C9A',
  amber: '#FFB020',
  gold: '#FFC83D',
  green: '#22C58B',
  teal: '#18B7C9',
  blue: '#3E8BFF',
  red: '#FF5A5F',
  orange: '#FF8A3D',
  card: '#E9B277',
  cream: '#FFF3E0',
  slate: '#475569',
  night: '#312E81',
};

const coin = (x, y, z, r = 9) => [
  ...disc(x, y, z, r, 3.4, C.gold),
  ring(x, y, z + 3.4, r * 0.66, '#E89B0C', 1.3),
];

const wheel = (x, y, z, r) => [
  decal('left', [x, y, z], circle(0, 0, r), { fill: '#1E1B4B' }),
  decal('left', [x, y, z], circle(0, 0, r * 0.45), { fill: '#CBD5E1' }),
];

const ART = {
  parcel: () => [
    ...box(0, 0, 0, 40, 40, 32, C.card),
    quad3([[15, 0, 32], [25, 0, 32], [25, 40, 32], [15, 40, 32]], '#FFE3B8', 0),
    quad3([[15, 40, 32], [25, 40, 32], [25, 40, 21], [15, 40, 21]], '#F7CE95', 0),
    decal('right', [40, 34, 15], rect(0, 0, 14, 9, 1.5), { fill: '#FFF8EC' }),
    decal('right', [40, 34, 15], 'M2.500 3.200H11.500M2.500 6H8', { fill: 'none', stroke: '#B98246', strokeWidth: 1.2 }),
  ],
  gift: () => [
    ...box(2, 2, 0, 36, 36, 24, C.purple),
    quad3([[15, 38, 24], [25, 38, 24], [25, 38, 0], [15, 38, 0]], C.gold, 0),
    quad3([[38, 25, 24], [38, 15, 24], [38, 15, 0], [38, 25, 0]], shade(C.gold, -0.18), 0),
    ...box(-1, -1, 24, 42, 42, 9, C.violet),
    quad3([[15, -1, 33], [25, -1, 33], [25, 41, 33], [15, 41, 33]], '#FFD978', 0),
    quad3([[-1, 15, 33], [41, 15, 33], [41, 25, 33], [-1, 25, 33]], '#FFD978', 0),
    quad3([[15, 41, 33], [25, 41, 33], [25, 41, 24], [15, 41, 24]], C.gold, 0),
    quad3([[41, 25, 33], [41, 15, 33], [41, 15, 24], [41, 25, 24]], shade(C.gold, -0.18), 0),
    { type: 'path', d: 'M0 -14C-6 -30 -22 -28 -19 -18C-17 -12 -8 -11 0 -13C8 -11 17 -12 19 -18C22 -28 6 -30 0 -14Z', fill: C.pink, stroke: '#E23E7F', strokeWidth: 1.4, pts: [[-20, -28], [20, -12]] },
    { type: 'ellipse', cx: 0, cy: -14, rx: 4, ry: 3.4, fill: '#FFD0E2', pts: [] },
  ],
  wallet: () => [
    ...box(0, 0, 0, 50, 5, 34, shade(C.violet, -0.12), 2.4),
    ...box(5, 5, 14, 38, 2, 30, C.green, 1),
    decal('left', [5, 7, 44], circle(19, 8, 4.500), { fill: '#D7FBEA' }),
    ...box(0, 7, 0, 50, 9, 32, C.purple, 2.6),
    decal('left', [0, 16, 32], 'M4 4.500H46', { fill: 'none', stroke: '#C9BCFF', strokeWidth: 1.2, strokeDasharray: '3 2.400' }),
    decal('left', [0, 16, 32], rect(31, 11, 19, 12, 5), { fill: C.gold }),
    decal('left', [0, 16, 32], circle(38, 17, 2.800), { fill: '#A15C00' }),
  ],
  card: () => [
    ...box(8, -10, 6, 48, 3, 31, C.pink, 2.6),
    ...box(0, 4, 0, 48, 3, 31, C.blue, 2.6),
    decal('left', [0, 7, 31], rect(0, 5.500, 48, 6), { fill: '#1E3A8A' }),
    decal('left', [0, 7, 31], rect(5, 16, 9, 7, 1.500), { fill: C.gold }),
    decal('left', [0, 7, 31], 'M20 19.500H42M29 25H42', { fill: 'none', stroke: '#DCEBFF', strokeWidth: 2 }),
  ],
  cash: () => [
    ...box(0, 0, 0, 48, 27, 5, shade(C.green, -0.16)),
    ...box(1, 1, 6, 48, 27, 5, C.green),
    ...box(-1, 0, 12, 48, 27, 5, C.green),
    ring(23, 13.5, 17, 7, '#E6FFF4', 2.2),
    quad3([[20, 0, 17], [26, 0, 17], [26, 5, 17], [20, 5, 17]], '#E6FFF4', 0),
    quad3([[20, 22, 17], [26, 22, 17], [26, 27, 17], [20, 27, 17]], '#E6FFF4', 0),
    ...coin(47, 35, 0),
    ...coin(46, 35, 4),
  ],
  coins: () => [
    ...[0, 4, 8, 12, 16].flatMap((z) => coin(0, 0, z, 11)),
    ...[0, 4, 8].flatMap((z) => coin(24, 6, z, 11)),
    ...[0, 4].flatMap((z) => coin(8, 25, z, 11)),
  ],
  lock: () => [
    decal('left', [0, 5, 28], 'M9.500 2V-9A9.500 9.500 0 0 1 28.500 -9V2', { fill: 'none', stroke: '#64748B', strokeWidth: 6.500, pts: [project(9, 5, 50), project(30, 5, 50)] }),
    decal('left', [0, 8, 28], 'M9.500 2V-9A9.500 9.500 0 0 1 28.500 -9V2', { fill: 'none', stroke: '#CBD5E1', strokeWidth: 5 }),
    ...box(0, 0, 0, 38, 16, 30, C.amber, 3.4),
    decal('left', [0, 16, 30], circle(19, 12, 4.600), { fill: '#8A4B00' }),
    decal('left', [0, 16, 30], 'M17 14H21L22.500 23H15.500Z', { fill: '#8A4B00' }),
  ],
  bag: () => [
    decal('left', [0, 4, 36], 'M10 6V-4A8.500 8.500 0 0 1 27 -4V6', { fill: 'none', stroke: shade(C.violet, -0.35), strokeWidth: 3, pts: [project(10, 4, 50), project(28, 4, 50)] }),
    ...box(0, 0, 0, 37, 19, 37, C.purple, 2),
    decal('left', [0, 14, 37], 'M10 -2.500V-6A8.500 8.500 0 0 1 27 -6V-2.500', { fill: 'none', stroke: '#E3DBFF', strokeWidth: 3 }),
    decal('left', [7, 19, 33], GLYPH.bolt, { fill: C.gold }),
  ],
  shop: () => [
    ...box(0, 0, 0, 44, 32, 28, C.cream),
    decal('left', [0, 32, 28], rect(5, 10, 13, 18, 1), { fill: C.violet }),
    decal('left', [0, 32, 28], circle(15, 20, 1.100), { fill: '#FFE08A' }),
    decal('left', [0, 32, 28], rect(23, 11, 16, 10, 1), { fill: '#8FD3FF' }),
    decal('left', [0, 32, 28], 'M31 11V21', { fill: 'none', stroke: '#FFFFFF', strokeWidth: 1.300 }),
    decal('right', [44, 32, 28], rect(6, 11, 20, 10, 1), { fill: '#6BBBEE' }),
    ...[0, 1, 2, 3, 4, 5].map((i) => quad3([[i * 7.66 - 1, 32, 32], [(i + 1) * 7.66 - 1, 32, 32], [(i + 1) * 7.66 - 1, 40, 20], [i * 7.66 - 1, 40, 20]], i % 2 ? '#FFFFFF' : C.pink, 0.6)),
    ...box(-1, -1, 28, 46, 34, 5, C.pink),
  ],
  home: () => [
    ...box(0, 0, 0, 38, 34, 24, C.cream),
    decal('left', [0, 34, 24], rect(13, 8, 11, 16, 1), { fill: C.violet }),
    decal('right', [38, 34, 24], rect(10, 6, 14, 10, 1), { fill: '#7CC8FF' }),
    quad3([[38, 34, 24], [38, 0, 24], [38, 17, 44]], '#EBD9BD', 1),
    quad3([[-3, 38, 21], [42, 38, 21], [42, 17, 46], [-3, 17, 46]], C.red, 1.6),
    quad3([[42, 38, 21], [42, 17, 46], [42, -4, 21], [42, 0, 21], [42, 17, 41], [42, 34, 21]], shade(C.red, -0.25), 1),
  ],
  office: () => [
    ...box(18, -4, 0, 22, 24, 30, C.teal),
    ...box(0, 2, 0, 24, 24, 48, C.blue),
    ...[0, 1, 2, 3].flatMap((r) => [
      decal('left', [0, 26, 48], `${rect(4, 5 + r * 10, 6, 5.500, 0.800)}${rect(14, 5 + r * 10, 6, 5.500, 0.800)}`, { fill: '#D6EBFF' }),
      decal('right', [24, 26, 48], `${rect(4, 5 + r * 10, 6, 5.500, 0.800)}${rect(14, 5 + r * 10, 6, 5.500, 0.800)}`, { fill: '#A9D0FF' }),
    ]),
  ],
  bank: () => [
    ...box(0, 0, 0, 46, 32, 5, '#C7D2FE'),
    ...box(5, 5, 5, 34, 18, 20, '#A5B4FC'),
    ...[3, 14, 25, 36].flatMap((x) => box(x, 24, 5, 6, 5, 20, '#EEF2FF', 0.8)),
    ...box(0, 0, 25, 46, 32, 4, '#C7D2FE'),
    quad3([[46, 32, 29], [46, 0, 29], [23, 0, 44], [23, 32, 44]], shade('#818CF8', -0.18), 1),
    quad3([[0, 32, 29], [46, 32, 29], [23, 32, 44]], '#818CF8', 1),
  ],
  calendar: () => [
    ...box(0, 0, 0, 42, 7, 38, '#E6E8FA', 2.6),
    decal('left', [0, 7, 38], rect(0, 0, 42, 10), { fill: C.red }),
    decal('left', [0, 7, 38], 'M11 -3V4M31 -3V4', { fill: 'none', stroke: C.slate, strokeWidth: 3 }),
    ...[0, 1, 2].map((r) => decal('left', [0, 7, 38], [0, 1, 2, 3].map((c) => rect(5 + c * 8.500, 15 + r * 7, 5.500, 4.500, 1)).join(''), { fill: '#AEB6DD' })),
    decal('left', [0, 7, 38], rect(22, 22, 5.500, 4.500, 1), { fill: C.violet }),
  ],
  doc: () => [
    ...box(8, -7, 4, 32, 3, 40, '#C9BCFF', 2),
    ...box(0, 3, 0, 32, 3, 40, '#EEF0FF', 2),
    decal('left', [0, 6, 40], rect(5, 6, 12, 4, 1.500), { fill: C.violet }),
    decal('left', [0, 6, 40], 'M6 16H26M6 22H26M6 28H26M6 34H17', { fill: 'none', stroke: '#B8BFDD', strokeWidth: 2.200 }),
  ],
  truck: () => [
    ...box(0, 0, 6, 36, 22, 25, C.purple, 2),
    decal('left', [8, 22, 28.5], GLYPH.bolt, { fill: C.gold }, 0.85),
    ...box(38, 1, 6, 15, 20, 17, C.gold, 2),
    decal('left', [38, 21, 23], rect(4, 3, 9, 6.500, 1), { fill: '#BFE6FF' }),
    decal('right', [53, 21, 23], rect(3, 3, 14, 6.500, 1), { fill: '#95D2FA' }),
    ...wheel(9, 22, 6, 5.5),
    ...wheel(43, 21, 6, 5.5),
  ],
  toolbox: () => [
    decal('left', [0, 9, 24], 'M14 3V-5H30V3', { fill: 'none', stroke: C.slate, strokeWidth: 4, pts: [project(14, 9, 32), project(30, 9, 32)] }),
    ...box(0, 0, 0, 44, 22, 16, C.red, 2),
    ...box(-1, -1, 16, 46, 24, 7, shade(C.red, -0.12), 2),
    decal('left', [0, 23, 20], rect(8, 0, 6, 8, 1), { fill: C.gold }),
    decal('left', [0, 23, 20], rect(30, 0, 6, 8, 1), { fill: C.gold }),
  ],
  location: () => [
    ...box(0, 0, 0, 46, 46, 5, '#B7F0D2', 2),
    quad3([[18, 0, 5], [26, 0, 5], [26, 46, 5], [18, 46, 5]], '#FFFFFF', 0),
    quad3([[0, 27, 5], [46, 27, 5], [46, 33, 5], [0, 33, 5]], '#FFFFFF', 0),
    quad3([[31, 5, 5], [42, 5, 5], [42, 20, 5], [31, 20, 5]], '#8FD3FF', 1),
    { type: 'ellipse', cx: 0, cy: 18, rx: 8, ry: 4.500, fill: 'rgba(30,27,75,0.22)', pts: [] },
    ...extrude(GLYPH.pin, C.red, { at: [6, 22, 11], scale: 1.4, depth: 7 }),
    decal('left', [6, 22, 11 + 33.6], circle(12, 9, 3.400), { fill: '#FFFFFF' }, 1.4),
  ],
  radar: () => [
    ...disc(0, 0, 0, 27, 6, C.violet),
    ring(0, 0, 6, 19, 'rgba(255,255,255,0.55)', 1.6),
    ring(0, 0, 6, 11, 'rgba(255,255,255,0.75)', 1.6),
    ...disc(0, 0, 7, 4, 5, C.gold),
    ...disc(-15, -5, 7, 2.6, 3, C.green),
    ...disc(9, 13, 7, 2.6, 3, C.pink),
  ],
  clock: () => [
    ...extrude(circle(12, 12, 11), C.blue, { depth: 8 }),
    decal('left', [0, 0, 45.6], circle(12, 12, 8.400), { fill: '#FFFFFF' }, 1.9),
    decal('left', [0, 0, 45.6], 'M12 7V12L15.500 14', { fill: 'none', stroke: C.night, strokeWidth: 1.900 }, 1.9),
  ],
  success: () => [
    ...extrude(circle(12, 12, 11.500), C.green, { depth: 9 }),
    ...extrude(GLYPH.check, '#FFFFFF', { at: [8, 3, 7.5], scale: 1.2, depth: 3, side: '#0E8F62' }),
  ],
  cancelled: () => [
    ...extrude(circle(12, 12, 11.500), C.red, { depth: 9 }),
    ...extrude(GLYPH.cross, '#FFFFFF', { at: [2.4, 3, 1.6], scale: 1.7, depth: 3, side: '#B4262B' }),
  ],
  sun: () => [
    ...extrude('M12 0l2.600 4.600h-5.200zM12 24l2.600-4.600h-5.200zM0 12l4.600-2.600v5.200zM24 12l-4.600-2.600v5.200zM3.500 3.500l5.100 1.400-3.700 3.700zM20.500 3.500l-5.100 1.400 3.700 3.700zM3.500 20.500l5.100-1.400-3.700-3.700zM20.500 20.500l-5.100-1.400 3.700-3.700z', C.orange, { depth: 6 }),
    ...extrude(circle(12, 12, 7), C.gold, { at: [0, 2, 0], depth: 8 }),
  ],
  sunrise: () => [
    ...box(0, 0, 0, 46, 34, 5, C.teal, 2),
    ...extrude('M12 0l2.600 4.600h-5.200zM3 3.500l5.300 1.300-3.800 3.800zM21 3.500l-5.300 1.300 3.800 3.800zM0 12.500l4.600-2.600v4.100h-4.600zM24 12.500l-4.600-2.600v4.100h4.600z', C.orange, { at: [3, 17, -11], scale: 1.65, depth: 4 }),
    ...extrude('M5 14a7 7 0 0 1 14 0z', C.gold, { at: [3, 21, -11], scale: 1.65, depth: 8 }),
  ],
  people: () => [
    ...extrude(GLYPH.user, C.teal, { at: [14, -16, 6], scale: 1.6, depth: 7 }),
    ...extrude(GLYPH.user, C.purple, { scale: 1.75, depth: 8 }),
  ],
  chat: () => [
    ...extrude(GLYPH.chat, C.pink, { at: [20, -12, 18], scale: 1.35, depth: 6 }),
    ...extrude(GLYPH.chat, C.purple, { scale: 1.7, depth: 7 }),
    decal('left', [0, 0, 40.8], `${circle(7, 10, 1.500)}${circle(12, 10, 1.500)}${circle(17, 10, 1.500)}`, { fill: '#FFFFFF' }, 1.7),
  ],
  shield: () => [
    ...extrude(GLYPH.shield, C.green, { depth: 9 }),
    decal('left', [0, 0, 45.6], 'M7.500 12.200 10.800 15.500 16.500 8.800', { fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.400 }, 1.9),
  ],
  warning: () => [
    ...extrude('M12 2a2 2 0 0 1 1.700 1l9 15.800a2 2 0 0 1-1.700 3H3a2 2 0 0 1-1.700-3L10.300 3A2 2 0 0 1 12 2z', C.gold, { depth: 8 }),
    decal('left', [0, 0, 45.6], `M12 8.500V14M12 18V18.100`, { fill: 'none', stroke: '#7A4300', strokeWidth: 2.600 }, 1.9),
  ],
  trash: () => [
    ...box(2, 2, 0, 28, 22, 34, '#94A3B8', 2),
    decal('left', [2, 24, 34], 'M7 7V27M14 7V27M21 7V27', { fill: 'none', stroke: '#E2E8F0', strokeWidth: 2 }),
    ...box(0, 0, 34, 32, 26, 5, C.red, 2),
    ...box(11, 9, 39, 10, 8, 4, C.red, 1.4),
  ],
  star: () => extrude(GLYPH.star, C.gold, { depth: 9 }),
  bolt: () => extrude(GLYPH.bolt, C.gold, { depth: 9 }),
  bell: () => extrude(GLYPH.bell, C.gold, { depth: 9 }),
  phone: () => extrude(GLYPH.phone, C.green, { depth: 9 }),
  user: () => extrude(GLYPH.user, C.purple, { depth: 9 }),
  wrench: () => extrude(GLYPH.wrench, C.blue, { depth: 8 }),
  crown: () => extrude(GLYPH.crown, C.gold, { depth: 9 }),
  door: () => [
    ...box(0, 0, 0, 32, 5, 46, '#C9BCFF', 2),
    decal('left', [0, 5, 46], rect(5, 5, 22, 41), { fill: C.night }),
    quad3([[5, 5, 41], [5, 24, 41], [5, 24, 0], [5, 5, 0]], C.red, 1),
    quad3([[5, 24, 41], [8, 24, 41], [8, 24, 0], [5, 24, 0]], shade(C.red, -0.25), 0.6),
    { type: 'ellipse', cx: project(5, 21, 20)[0], cy: project(5, 21, 20)[1], rx: 1.500, ry: 1.800, fill: C.gold, pts: [] },
    decal('left', [12, 6, 30], 'M1 7H14M9 1.500L14.500 7L9 12.500', { fill: 'none', stroke: '#FFFFFF', strokeWidth: 3 }),
  ],
  moon: () => extrude(GLYPH.moon, '#8B7CFF', { depth: 9 }),
  flame: () => [
    ...extrude(GLYPH.flame, C.orange, { depth: 9 }),
    decal('left', [0, 0, 45.6], 'M12 12c2 2 4 3.700 4 6a4 4 0 0 1-8 0c0-2.300 2.500-3.500 4-6z', { fill: '#FFE08A' }, 1.9),
  ],
  chart: () => [
    ...box(0, 0, 0, 44, 18, 4, '#DDD6FE', 1.5),
    ...box(4, 4, 4, 9, 9, 13, C.blue, 1.4),
    ...box(17, 4, 4, 9, 9, 22, C.purple, 1.4),
    ...box(30, 4, 4, 9, 9, 32, C.green, 1.4),
  ],
  mail: () => [
    ...extrude(rect(1, 4, 22, 16, 2), C.blue, { depth: 7 }),
    decal('left', [0, 0, 45.6], 'M2 5.500 12 14 22 5.500', { fill: 'none', stroke: '#FFFFFF', strokeWidth: 2 }, 1.9),
    decal('left', [0, 0, 45.6], circle(19.500, 6, 3.200), { fill: C.pink }, 1.9),
  ],
  cube: () => box(0, 0, 0, 20, 20, 20, C.pink, 1.4),
  coin: () => coin(0, 0, 0, 12),
};

export const ISO_NAMES = Object.keys(ART);

const cache = {};

/** Shapes plus a square view box that fits them. Built once per name. */
export const getIsoArt = (name) => {
  const key = ART[name] ? name : 'parcel';
  if (!cache[key]) {
    const shapes = ART[key]();
    const xs = shapes.flatMap((s) => s.pts.map((p) => p[0]));
    const ys = shapes.flatMap((s) => s.pts.map((p) => p[1]));
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const side = Math.max(maxX - minX, maxY - minY) + 5;
    cache[key] = {
      shapes: shapes.map(({ pts, ...shape }) => shape),
      viewBox: [n((minX + maxX - side) / 2), n((minY + maxY - side) / 2), n(side), n(side)].join(' '),
    };
  }
  return cache[key];
};
