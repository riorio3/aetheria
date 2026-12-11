import { describe, expect, it } from 'vitest';
import { PointerField } from '../src/core/pointerField';

describe('PointerField', () => {
  it('injects velocity swirl on pointer move and decays smoothly back to rest', () => {
    const field = new PointerField();
    field.onMove(0.2, 0.2);
    field.onMove(0.5, 0.4);
    const active = field.tick(0.016, 100, true);
    expect(active.energy).toBeGreaterThan(0.15);
    expect(Math.hypot(active.vel[0], active.vel[1])).toBeGreaterThan(0.05);

    // After 3 seconds of stillness, energy decays near zero
    let settled = active;
    for (let i = 0; i < 60; i++) {
      settled = field.tick(0.05, 100 + i * 50, true);
    }
    expect(settled.energy).toBeLessThan(0.02);
  });

  it('spawns click ripples and wraps cleanly across the 4-slot ring buffer', () => {
    const field = new PointerField();
    for (let i = 0; i < 6; i++) {
      const t = 1000 + i * 100;
      field.onDown(0.1 * (i + 1), 0.5, t);
      field.onUp(0.1 * (i + 1), 0.5, t + 40);
    }
    const u = field.tick(0.016, 1700, true);
    expect(u.ripples).toHaveLength(4);
    const activeRipples = u.ripples.filter((r) => r.strength > 0.1);
    expect(activeRipples).toHaveLength(4);
  });

  it('charges a gravity vortex when held > 250ms and releases a luminous burst on pointer up', () => {
    const field = new PointerField();
    field.onDown(0.5, 0.5, 1000);

    // Before 250ms: not yet charging vortex
    const early = field.tick(0.05, 1150, true);
    expect(early.vortexCharge).toBe(0);

    // Held for 900ms: vortex visibly charged
    let charged = early;
    for (let t = 1200; t <= 1900; t += 50) {
      charged = field.tick(0.05, t, true);
    }
    expect(charged.vortexCharge).toBeGreaterThan(0.4);

    // Releasing emits a strong burst ripple and begins decaying charge
    field.onUp(0.5, 0.5, 1950);
    const released = field.tick(0.05, 2000, true);
    const burst = released.ripples.some((r) => r.strength >= 0.9);
    expect(burst).toBe(true);
  });

  it('safely clears stuck holds when pointercancel or window blur occurs', () => {
    const field = new PointerField();
    field.onDown(0.5, 0.5, 1000);
    for (let t = 1200; t <= 1800; t += 50) {
      field.tick(0.05, t, true);
    }
    field.onCancel();
    let after = field.tick(0.1, 1900, true);
    for (let t = 2000; t <= 3500; t += 100) {
      after = field.tick(0.1, t, true);
    }
    expect(after.vortexCharge).toBeLessThan(0.02);
  });

  it('suppresses active ripples when touchPlay is disabled', () => {
    const field = new PointerField();
    field.onDown(0.5, 0.5, 1000);
    field.onUp(0.5, 0.5, 1050);

    const disabledFrame = field.tick(0.016, 1066, false);
    expect(disabledFrame.ripples.every((r) => r.strength === 0)).toBe(true);
  });
});
