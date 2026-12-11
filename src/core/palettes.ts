export type Rgb = [number, number, number];
export type PaletteStops = [Rgb, Rgb, Rgb, Rgb, Rgb];

export interface MoodPalette {
  readonly id: string;
  readonly name: string;
  readonly stops: readonly [Rgb, Rgb, Rgb, Rgb, Rgb];
  readonly accentHex: string;
  readonly orbGradient: string;
}

export const MOOD_PALETTES: readonly MoodPalette[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    stops: [
      [0.02, 0.03, 0.09],
      [0.10, 0.24, 0.56],
      [0.14, 0.78, 0.88],
      [0.54, 0.36, 0.96],
      [0.52, 0.98, 0.84],
    ],
    accentHex: '#4be8f0',
    orbGradient: 'radial-gradient(circle at 32% 28%, #8affea 0%, #38bdf8 40%, #7c3aed 82%, #13112b 100%)',
  },
  {
    id: 'solaris',
    name: 'Solaris',
    stops: [
      [0.05, 0.02, 0.04],
      [0.44, 0.09, 0.16],
      [0.88, 0.28, 0.14],
      [0.98, 0.64, 0.18],
      [1.00, 0.92, 0.64],
    ],
    accentHex: '#ff9e44',
    orbGradient: 'radial-gradient(circle at 32% 28%, #fff1a8 0%, #fb923c 42%, #be123c 82%, #1e0810 100%)',
  },
  {
    id: 'abyssal',
    name: 'Abyssal',
    stops: [
      [0.01, 0.03, 0.07],
      [0.05, 0.16, 0.38],
      [0.06, 0.52, 0.68],
      [0.18, 0.82, 0.84],
      [0.78, 0.94, 0.99],
    ],
    accentHex: '#38d9e8',
    orbGradient: 'radial-gradient(circle at 32% 28%, #d8f8ff 0%, #22d3ee 38%, #1d4ed8 80%, #071026 100%)',
  },
  {
    id: 'velvet',
    name: 'Velvet Dusk',
    stops: [
      [0.05, 0.02, 0.09],
      [0.36, 0.10, 0.44],
      [0.82, 0.22, 0.56],
      [0.94, 0.52, 0.44],
      [0.99, 0.84, 0.72],
    ],
    accentHex: '#f062b0',
    orbGradient: 'radial-gradient(circle at 32% 28%, #ffd8c7 0%, #ec4899 45%, #6b21a8 82%, #190924 100%)',
  },
  {
    id: 'prismatic',
    name: 'Prismatic',
    stops: [
      [0.03, 0.02, 0.08],
      [0.32, 0.14, 0.86],
      [0.08, 0.84, 0.74],
      [0.98, 0.38, 0.68],
      [0.98, 0.88, 0.36],
    ],
    accentHex: '#c084fc',
    orbGradient: 'radial-gradient(circle at 32% 28%, #fde047 0%, #f43f5e 36%, #22d3ee 68%, #4c1d95 100%)',
  },
  {
    id: 'nocturne',
    name: 'Nocturne',
    stops: [
      [0.02, 0.03, 0.05],
      [0.11, 0.16, 0.28],
      [0.32, 0.44, 0.64],
      [0.64, 0.76, 0.90],
      [0.93, 0.96, 1.00],
    ],
    accentHex: '#a5c8f5',
    orbGradient: 'radial-gradient(circle at 32% 28%, #f8fafc 0%, #94a3b8 42%, #334155 80%, #090d16 100%)',
  },
  {
    id: 'botanical',
    name: 'Botanical',
    stops: [
      [0.02, 0.05, 0.05],
      [0.08, 0.34, 0.24],
      [0.24, 0.78, 0.46],
      [0.68, 0.94, 0.34],
      [0.68, 0.48, 0.98],
    ],
    accentHex: '#4ade80',
    orbGradient: 'radial-gradient(circle at 32% 28%, #d9f99d 0%, #10b981 44%, #6d28d9 85%, #071914 100%)',
  },
  {
    id: 'rosequartz',
    name: 'Rose Quartz',
    stops: [
      [0.06, 0.03, 0.08],
      [0.42, 0.18, 0.36],
      [0.86, 0.46, 0.62],
      [0.74, 0.60, 0.96],
      [0.99, 0.88, 0.94],
    ],
    accentHex: '#f598c4',
    orbGradient: 'radial-gradient(circle at 32% 28%, #fff0f6 0%, #f472b6 45%, #8b5cf6 82%, #230f26 100%)',
  },
] as const;

const MOOD_MAP = new Map<string, MoodPalette>(MOOD_PALETTES.map((m) => [m.id, m]));

export function getMoodById(id: string): MoodPalette {
  return MOOD_MAP.get(id) ?? MOOD_PALETTES[0];
}

export function isValidMoodId(id: unknown): id is string {
  return typeof id === 'string' && MOOD_MAP.has(id);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// Perceptual sRGB <-> OKLab conversion for smooth, mud-free palette interpolation
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const v = clamp01(c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function rgbToOklab(rgb: Rgb): [number, number, number] {
  const r = srgbToLinear(rgb[0]);
  const g = srgbToLinear(rgb[1]);
  const b = srgbToLinear(rgb[2]);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb(L: number, a: number, b: number): Rgb {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function rotateHueRgb(rgb: Rgb, turns: number): Rgb {
  const wrapped = ((turns % 1) + 1) % 1;
  if (wrapped < 1e-6 || wrapped > 1 - 1e-6) {
    return [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])];
  }
  const angle = wrapped * Math.PI * 2;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  // Rodrigues rotation around (1,1,1)/sqrt(3)
  const k = 1 / 3;
  const s = Math.sqrt(k);
  const r = rgb[0];
  const g = rgb[1];
  const b = rgb[2];

  const m00 = cosA + k * (1 - cosA);
  const m01 = k * (1 - cosA) - s * sinA;
  const m02 = k * (1 - cosA) + s * sinA;

  const m10 = k * (1 - cosA) + s * sinA;
  const m11 = cosA + k * (1 - cosA);
  const m12 = k * (1 - cosA) - s * sinA;

  const m20 = k * (1 - cosA) - s * sinA;
  const m21 = k * (1 - cosA) + s * sinA;
  const m22 = cosA + k * (1 - cosA);

  return [
    clamp01(r * m00 + g * m01 + b * m02),
    clamp01(r * m10 + g * m11 + b * m12),
    clamp01(r * m20 + g * m21 + b * m22),
  ];
}

export function rgbToHex(rgb: Rgb): string {
  const hex = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

export function interpolatePalette(
  a: MoodPalette,
  b: MoodPalette,
  t: number,
  hueShiftTurns = 0
): PaletteStops {
  const u = clamp01(t);
  const out: Rgb[] = [];
  for (let i = 0; i < 5; i++) {
    let rgb: Rgb;
    if (u <= 1e-5) {
      rgb = [...a.stops[i]] as Rgb;
    } else if (u >= 1 - 1e-5) {
      rgb = [...b.stops[i]] as Rgb;
    } else {
      // Perceptual OKLCH (polar lightness, chroma, shortest-arc hue) interpolation
      // preserves jewel-like vibrancy across complementary palettes without gray washout
      const labA = rgbToOklab(a.stops[i]);
      const labB = rgbToOklab(b.stops[i]);
      const L = labA[0] + (labB[0] - labA[0]) * u;
      const cA = Math.hypot(labA[1], labA[2]);
      const cB = Math.hypot(labB[1], labB[2]);
      const C = cA + (cB - cA) * u;

      if (cA < 0.015 || cB < 0.015) {
        // Near-achromatic stop (e.g. deep obsidian or silver): blend Cartesian smoothly
        rgb = oklabToRgb(
          L,
          labA[1] + (labB[1] - labA[1]) * u,
          labA[2] + (labB[2] - labA[2]) * u
        );
      } else {
        const hA = Math.atan2(labA[2], labA[1]);
        const hB = Math.atan2(labB[2], labB[1]);
        let dh = hB - hA;
        if (dh > Math.PI) dh -= Math.PI * 2;
        if (dh < -Math.PI) dh += Math.PI * 2;
        const H = hA + dh * u;
        rgb = oklabToRgb(L, Math.cos(H) * C, Math.sin(H) * C);
      }
    }
    // Preserve deep obsidian shadow anchor on stop 0; rotate luminous stops 1..4
    out.push(i === 0 ? rgb : rotateHueRgb(rgb, hueShiftTurns));
  }
  return out as PaletteStops;
}
