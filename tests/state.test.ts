import { beforeEach, describe, expect, it } from 'vitest';
import { AetheriaStore, STORAGE_KEY } from '../src/core/state';
import { WORLDS } from '../src/core/worlds';

describe('worlds & AetheriaStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('defines exactly 16 distinct GPU worlds indexed 0..15 across 4 balanced categories', () => {
    expect(WORLDS).toHaveLength(16);
    expect(WORLDS.map((w) => w.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(new Set(WORLDS.map((w) => w.id)).size).toBe(16);
    const counts = { kinetic: 0, '3d': 0, geometry: 0, organic: 0 };
    for (const w of WORLDS) counts[w.category]++;
    expect(counts).toEqual({ kinetic: 4, '3d': 4, geometry: 4, organic: 4 });
  });

  it('boots alive by default with Auto-Evolve and Touch Play ON, lens OFF', () => {
    const store = new AetheriaStore();
    const state = store.getState();
    expect(state.autoEvolve).toBe(true);
    expect(state.touchPlay).toBe(true);
    expect(state.lens).toBe('none');
    expect(state.worldA).not.toBe(state.worldB);
  });

  it('routes selectWorld to activeSlot A or B and clamps blend into [0, 1]', () => {
    const store = new AetheriaStore();
    store.setActiveSlot('A');
    store.selectWorld('cymatics', 1000);
    expect(store.getState().worldA).toBe('cymatics');

    store.setActiveSlot('B');
    store.selectWorld('hyperspace', 1000);
    expect(store.getState().worldB).toBe('hyperspace');

    store.setBlend(1.8, 1000);
    expect(store.getState().blend).toBe(1);
    store.setBlend(-0.4, 1000);
    expect(store.getState().blend).toBe(0);
  });

  it('pauses Auto-Evolve drift for 15 seconds after manual user edits and resumes from the new position', () => {
    const store = new AetheriaStore();
    store.setBlend(0.5, 10_000);
    store.setFeel(0.8, 0.25, 10_000);

    // Tick within 15s grace window: blend & feel must stay locked to user's choice
    for (let t = 10_100; t <= 24_900; t += 400) {
      store.tick(0.4, t);
    }
    expect(store.getState().blend).toBeCloseTo(0.5, 4);
    expect(store.getState().feelX).toBeCloseTo(0.8, 4);
    expect(store.getState().feelY).toBeCloseTo(0.25, 4);

    // Tick past 15s grace window: Auto-Evolve gently begins moving from that new point (no jump/snap)
    const beforeResume = store.getState().blend;
    store.tick(1.0, 26_000);
    const afterOneSecond = store.getState().blend;
    expect(Math.abs(afterOneSecond - beforeResume)).toBeGreaterThan(0.001);
    expect(Math.abs(afterOneSecond - beforeResume)).toBeLessThan(0.15);
  });

  it('saves, persists, recalls, and clears Saved Vibes cleanly in localStorage', () => {
    const store = new AetheriaStore();
    store.setActiveSlot('A');
    store.selectWorld('mandala', 500);
    store.setActiveSlot('B');
    store.selectWorld('coral', 500);
    store.setBlend(0.62, 500);
    store.setMood('solaris');
    store.setFeel(0.75, 0.65, 500);
    store.setLens('hex');
    store.saveVibe(1);

    // Rehydrate a fresh store from localStorage
    const rehydrated = new AetheriaStore();
    expect(rehydrated.getState().savedVibes[1]).not.toBeNull();
    rehydrated.recallVibe(1, 2000);

    const recalled = rehydrated.getState();
    expect(recalled.worldA).toBe('mandala');
    expect(recalled.worldB).toBe('coral');
    expect(recalled.blend).toBeCloseTo(0.62, 3);
    expect(recalled.moodId).toBe('solaris');
    expect(recalled.lens).toBe('hex');

    rehydrated.clearVibe(1);
    expect(rehydrated.getState().savedVibes[1]).toBeNull();
  });

  it('survives corrupted localStorage payloads and invalid world/mood IDs without throwing', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not valid json!!!');
    expect(() => new AetheriaStore()).not.toThrow();
    expect(new AetheriaStore().getState().savedVibes).toEqual([null, null, null, null]);

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([{ worldA: 'fake', worldB: 'nope', blend: 'bad', moodId: 'ghost' }])
    );
    const sanitized = new AetheriaStore();
    expect(sanitized.getState().savedVibes).toEqual([null, null, null, null]);

    // Malicious / non-hex swatch strings must be sanitized to safe #rrggbb hex
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          worldA: 'vortex',
          worldB: 'nebula',
          blend: 0.5,
          moodId: 'aurora',
          feelX: 0.5,
          feelY: 0.5,
          mirror: false,
          swatch: ['red" onclick="alert(1)', 'javascript:bad'],
        },
      ])
    );
    const safeSwatch = new AetheriaStore().getState().savedVibes[0];
    expect(safeSwatch).not.toBeNull();
    expect(safeSwatch!.swatch[0]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(safeSwatch!.swatch[1]).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('does not overwrite partner world when Auto-Evolve resumes from 0% or 100% blend', () => {
    const store = new AetheriaStore();
    store.setActiveSlot('A');
    store.selectWorld('mandala', 1000);
    store.setActiveSlot('B');
    store.selectWorld('hyperspace', 1000);
    store.setBlend(0, 1000);

    // First frame right after the 15s yield window (blend starts gliding 0 -> 1)
    store.tick(0.016, 16_500);
    expect(store.getState().worldA).toBe('mandala');
    expect(store.getState().worldB).toBe('hyperspace');
  });

  it('resets the Auto-Mood cycle timer when the user manually picks a mood', () => {
    const store = new AetheriaStore();
    // Advance 54.5 seconds so Auto-Mood is nearly ready to cycle
    for (let i = 0; i < 218; i++) {
      store.tick(0.25, 1000 + i * 250);
    }
    const now = 1000 + 218 * 250;
    store.setMood('solaris', now);

    // 1 second later, user's chosen mood must NOT be overwritten
    store.tick(0.25, now + 250);
    store.tick(0.25, now + 500);
    store.tick(0.25, now + 750);
    store.tick(0.25, now + 1000);
    expect(store.getState().moodId).toBe('solaris');
  });

  it('completes mood palette transitions on wall-clock time (600ms) even at low frame rates', () => {
    const store = new AetheriaStore();
    store.setMood('solaris', 5000);
    // Even if a slow GPU delivers a single tick 650ms later with clamped dt=0.1
    const settled = store.tick(0.1, 5650);
    expect(settled.palette[2][0]).toBeGreaterThan(0.8);
  });

  it('surpriseBlend pairs two worlds from contrasting categories and morphs smoothly', () => {
    const store = new AetheriaStore();
    store.surpriseBlend(4000);
    const s = store.getState();
    const wA = WORLDS.find((w) => w.id === s.worldA)!;
    const wB = WORLDS.find((w) => w.id === s.worldB)!;
    expect(wA.id).not.toBe(wB.id);
    expect(wA.category).not.toBe(wB.category);
    expect(s.blend).toBeGreaterThanOrEqual(0.25);
    expect(s.blend).toBeLessThanOrEqual(0.75);
  });

  it('migrates legacy saved vibes with mirror=true cleanly to lens=kaleido', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          worldA: 'vortex',
          worldB: 'nebula',
          blend: 0.4,
          moodId: 'aurora',
          feelX: 0.5,
          feelY: 0.5,
          mirror: true,
        },
      ])
    );
    const store = new AetheriaStore();
    store.recallVibe(0, 1000);
    expect(store.getState().lens).toBe('kaleido');
  });
});
