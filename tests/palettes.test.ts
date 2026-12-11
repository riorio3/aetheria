import { describe, expect, it } from 'vitest';
import {
  MOOD_PALETTES,
  getMoodById,
  interpolatePalette,
  rotateHueRgb,
  type Rgb,
} from '../src/core/palettes';

describe('palettes', () => {
  it('exposes exactly 8 distinct curated color moods with 5 RGB stops each', () => {
    expect(MOOD_PALETTES).toHaveLength(8);
    const ids = new Set(MOOD_PALETTES.map((m) => m.id));
    expect(ids.size).toBe(8);
    for (const mood of MOOD_PALETTES) {
      expect(mood.stops).toHaveLength(5);
      for (const stop of mood.stops) {
        for (const c of stop) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }
      expect(mood.accentHex).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('falls back safely to the default aurora mood for unknown mood IDs', () => {
    expect(getMoodById('does-not-exist').id).toBe('aurora');
  });

  it('interpolates smoothly between two palettes at endpoints and midpoint', () => {
    const a = getMoodById('aurora');
    const b = getMoodById('solaris');

    const atZero = interpolatePalette(a, b, 0);
    const atOne = interpolatePalette(a, b, 1);
    const atHalf = interpolatePalette(a, b, 0.5);

    for (let i = 0; i < 5; i++) {
      for (let c = 0; c < 3; c++) {
        expect(atZero[i][c]).toBeCloseTo(a.stops[i][c], 5);
        expect(atOne[i][c]).toBeCloseTo(b.stops[i][c], 5);
        expect(atHalf[i][c]).toBeGreaterThanOrEqual(0);
        expect(atHalf[i][c]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps high color vibrancy at the 50% midpoint when blending complementary moods (no gray washout)', () => {
    const aurora = getMoodById('aurora');
    const solaris = getMoodById('solaris');
    const mid = interpolatePalette(aurora, solaris, 0.5);

    // Stop 2 is the primary jewel midtone: max(r,g,b) - min(r,g,b) measures chroma vibrancy
    const [r, g, b] = mid[2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    expect(chroma).toBeGreaterThan(0.45);
  });

  it('rotates hue continuously around the color wheel and returns to origin at 1 full turn', () => {
    const pureRed: Rgb = [1, 0, 0];
    const thirdTurn = rotateHueRgb(pureRed, 1 / 3);
    const fullTurn = rotateHueRgb(pureRed, 1);

    // Shifting pure red by 120 degrees moves dominant channel from R to G
    expect(thirdTurn[1]).toBeGreaterThan(thirdTurn[0]);
    expect(fullTurn[0]).toBeCloseTo(pureRed[0], 4);
    expect(fullTurn[1]).toBeCloseTo(pureRed[1], 4);
    expect(fullTurn[2]).toBeCloseTo(pureRed[2], 4);
  });
});
