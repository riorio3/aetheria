import {
  MOOD_PALETTES,
  getMoodById,
  interpolatePalette,
  isValidMoodId,
  rgbToHex,
  type PaletteStops,
} from './palettes';
import { WORLDS, getWorldById, isValidWorldId } from './worlds';

export const STORAGE_KEY = 'aetheria.savedVibes.v1';
export const MANUAL_YIELD_MS = 15_000;

export type OpticalLens = 'none' | 'kaleido' | 'hex' | 'prism';
const VALID_LENSES = new Set<OpticalLens>(['none', 'kaleido', 'hex', 'prism']);

export function isValidLens(v: unknown): v is OpticalLens {
  return typeof v === 'string' && VALID_LENSES.has(v as OpticalLens);
}

export interface SavedVibe {
  worldA: string;
  worldB: string;
  blend: number;
  moodId: string;
  hueDrift: number;
  feelX: number;
  feelY: number;
  lens: OpticalLens;
  swatch: [string, string];
}

export interface AetheriaState {
  worldA: string;
  worldB: string;
  activeSlot: 'A' | 'B';
  blend: number;
  moodId: string;
  hueDrift: number;
  autoMood: boolean;
  feelX: number;
  feelY: number;
  autoEvolve: boolean;
  touchPlay: boolean;
  lens: OpticalLens;
  savedVibes: Array<SavedVibe | null>;
}

export interface RenderParams {
  worldAIndex: number;
  worldBIndex: number;
  blend: number;
  palette: PaletteStops;
  accentHex: string;
  feelX: number;
  feelY: number;
  lensWeights: [number, number, number]; // [kaleido, hex, prism] smoothly interpolated
}

type Listener = (state: Readonly<AetheriaState>) => void;

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX_COLOR_RE.test(v);
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function loadSavedVibes(): Array<SavedVibe | null> {
  const empty: Array<SavedVibe | null> = [null, null, null, null];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return empty;

    return empty.map((_, idx) => {
      const item = parsed[idx];
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      if (!isValidWorldId(obj.worldA) || !isValidWorldId(obj.worldB) || !isValidMoodId(obj.moodId)) {
        return null;
      }
      if (typeof obj.blend !== 'number' || typeof obj.feelX !== 'number' || typeof obj.feelY !== 'number') {
        return null;
      }
      const mood = getMoodById(obj.moodId);
      const swatch: [string, string] =
        Array.isArray(obj.swatch) && isHexColor(obj.swatch[0]) && isHexColor(obj.swatch[1])
          ? [obj.swatch[0], obj.swatch[1]]
          : [mood.accentHex, getWorldById(obj.worldA).swatchColors[2]];

      // Migrate legacy saved vibes with boolean `mirror` cleanly to `lens`
      const lens: OpticalLens = isValidLens(obj.lens)
        ? obj.lens
        : obj.mirror
          ? 'kaleido'
          : 'none';

      return {
        worldA: obj.worldA,
        worldB: obj.worldB,
        blend: clamp01(obj.blend),
        moodId: obj.moodId,
        hueDrift: typeof obj.hueDrift === 'number' ? clamp01(obj.hueDrift) : 0,
        feelX: clamp01(obj.feelX),
        feelY: clamp01(obj.feelY),
        lens,
        swatch,
      };
    });
  } catch {
    return empty;
  }
}

function persistSavedVibes(vibes: Array<SavedVibe | null>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(vibes));
  } catch {
    // Ignore storage quota/privacy mode failures gracefully
  }
}

export class AetheriaStore {
  private state: AetheriaState;
  private listeners = new Set<Listener>();

  // Smooth render interpolation state
  private fromMoodId: string;
  private toMoodId: string;
  private moodBlend = 1;
  private moodTransitionStartMs = 0;
  private renderBlend: number;
  private renderFeelX: number;
  private renderFeelY: number;
  private lensWeights: [number, number, number] = [0, 0, 0];

  // Contrast-aware Auto-Evolve choreography state
  private manualPauseUntilMs = 0;
  private evolveDirection = 1;
  private evolvePhase = 0;
  private autoHuePhase = 0;
  private lastMoodCycleSec = 0;
  private nextWorldCursor = 10; // Start contrast progression toward Fractal Cathedral & new worlds!

  constructor() {
    this.state = {
      worldA: 'vortex',
      worldB: 'oilmarble',
      activeSlot: 'A',
      blend: 0.24,
      moodId: 'aurora',
      hueDrift: 0,
      autoMood: true,
      feelX: 0.48,
      feelY: 0.45,
      autoEvolve: true,
      touchPlay: true,
      lens: 'none',
      savedVibes: loadSavedVibes(),
    };
    this.fromMoodId = this.state.moodId;
    this.toMoodId = this.state.moodId;
    this.renderBlend = this.state.blend;
    this.renderFeelX = this.state.feelX;
    this.renderFeelY = this.state.feelY;
  }

  getState(): Readonly<AetheriaState> {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private pauseAutoEvolve(nowMs: number): void {
    this.manualPauseUntilMs = Math.max(this.manualPauseUntilMs, nowMs + MANUAL_YIELD_MS);
  }

  setActiveSlot(slot: 'A' | 'B'): void {
    if (this.state.activeSlot === slot) return;
    this.state = { ...this.state, activeSlot: slot };
    this.emit();
  }

  selectWorld(worldId: string, nowMs = performance.now()): void {
    if (!isValidWorldId(worldId)) return;
    this.pauseAutoEvolve(nowMs);
    if (this.state.activeSlot === 'A') {
      const nextBlend = this.state.blend > 0.85 ? 0.12 : this.state.blend;
      this.state = { ...this.state, worldA: worldId, blend: nextBlend };
    } else {
      const nextBlend = this.state.blend < 0.15 ? 0.5 : this.state.blend;
      this.state = { ...this.state, worldB: worldId, blend: nextBlend };
    }
    this.emit();
  }

  setBlend(value: number, nowMs = performance.now()): void {
    const blend = clamp01(value);
    this.pauseAutoEvolve(nowMs);
    this.evolveDirection = blend > 0.5 ? -1 : 1;
    this.state = { ...this.state, blend };
    this.emit();
  }

  private applyMood(moodId: string, nowMs = performance.now()): void {
    if (!isValidMoodId(moodId)) return;
    if (this.state.moodId === moodId) return;
    this.fromMoodId = this.toMoodId;
    this.toMoodId = moodId;
    this.moodBlend = 0;
    this.moodTransitionStartMs = nowMs;
    this.state = { ...this.state, moodId };
    this.emit();
  }

  setMood(moodId: string, nowMs = performance.now()): void {
    if (!isValidMoodId(moodId)) return;
    this.lastMoodCycleSec = 0;
    this.pauseAutoEvolve(nowMs);
    this.applyMood(moodId, nowMs);
  }

  setHueDrift(value: number): void {
    this.state = { ...this.state, hueDrift: clamp01(value) };
    this.emit();
  }

  setAutoMood(enabled: boolean): void {
    this.state = { ...this.state, autoMood: enabled };
    this.emit();
  }

  setFeel(x: number, y: number, nowMs = performance.now()): void {
    this.pauseAutoEvolve(nowMs);
    this.state = {
      ...this.state,
      feelX: clamp01(x),
      feelY: clamp01(y),
    };
    this.emit();
  }

  setAutoEvolve(enabled: boolean): void {
    this.state = { ...this.state, autoEvolve: enabled };
    if (enabled) {
      this.manualPauseUntilMs = 0;
    }
    this.emit();
  }

  setTouchPlay(enabled: boolean): void {
    this.state = { ...this.state, touchPlay: enabled };
    this.emit();
  }

  setLens(lens: OpticalLens): void {
    if (!isValidLens(lens) || this.state.lens === lens) return;
    this.state = { ...this.state, lens };
    this.emit();
  }

  morphNextWorld(nowMs = performance.now()): void {
    const dominant = this.state.blend < 0.5 ? this.state.worldA : this.state.worldB;
    const nextId = this.pickContrastingWorld(dominant, this.state.worldA, this.state.worldB);
    this.pauseAutoEvolve(nowMs);
    if (this.state.blend < 0.5) {
      this.state = { ...this.state, worldB: nextId, blend: 0.72 };
      this.evolveDirection = 1;
    } else {
      this.state = { ...this.state, worldA: nextId, blend: 0.28 };
      this.evolveDirection = -1;
    }
    this.emit();
  }

  surpriseBlend(nowMs = performance.now()): void {
    this.pauseAutoEvolve(nowMs);
    const first = WORLDS[Math.floor(Math.random() * WORLDS.length)];
    const contrastingPool = WORLDS.filter((w) => w.category !== first.category && w.id !== first.id);
    const second =
      contrastingPool[Math.floor(Math.random() * contrastingPool.length)] ??
      WORLDS[(first.index + 5) % WORLDS.length];

    const moods = MOOD_PALETTES.filter((m) => m.id !== this.state.moodId);
    const nextMood = moods[Math.floor(Math.random() * moods.length)] ?? MOOD_PALETTES[0];
    const nextBlend = 0.34 + Math.random() * 0.34;

    this.fromMoodId = this.toMoodId;
    this.toMoodId = nextMood.id;
    this.moodBlend = 0;
    this.moodTransitionStartMs = nowMs;
    this.lastMoodCycleSec = 0;

    this.state = {
      ...this.state,
      worldA: first.id,
      worldB: second.id,
      blend: nextBlend,
      moodId: nextMood.id,
    };
    this.emit();
  }

  saveVibe(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex > 3) return;
    const mood = getMoodById(this.state.moodId);
    const wA = getWorldById(this.state.worldA);
    const wB = getWorldById(this.state.worldB);
    const vibe: SavedVibe = {
      worldA: this.state.worldA,
      worldB: this.state.worldB,
      blend: this.state.blend,
      moodId: this.state.moodId,
      hueDrift: this.state.hueDrift,
      feelX: this.state.feelX,
      feelY: this.state.feelY,
      lens: this.state.lens,
      swatch: [mood.accentHex, this.state.blend >= 0.5 ? wB.swatchColors[2] : wA.swatchColors[1]],
    };
    const next = [...this.state.savedVibes];
    next[slotIndex] = vibe;
    this.state = { ...this.state, savedVibes: next };
    persistSavedVibes(next);
    this.emit();
  }

  recallVibe(slotIndex: number, nowMs = performance.now()): boolean {
    const vibe = this.state.savedVibes[slotIndex];
    if (!vibe) return false;
    this.lastMoodCycleSec = 0;
    this.pauseAutoEvolve(nowMs);
    if (this.state.moodId !== vibe.moodId) {
      this.fromMoodId = this.toMoodId;
      this.toMoodId = vibe.moodId;
      this.moodBlend = 0;
      this.moodTransitionStartMs = nowMs;
    }
    this.state = {
      ...this.state,
      worldA: vibe.worldA,
      worldB: vibe.worldB,
      blend: vibe.blend,
      moodId: vibe.moodId,
      hueDrift: vibe.hueDrift,
      feelX: vibe.feelX,
      feelY: vibe.feelY,
      lens: vibe.lens,
    };
    this.emit();
    return true;
  }

  clearVibe(slotIndex: number): void {
    if (slotIndex < 0 || slotIndex > 3) return;
    const next = [...this.state.savedVibes];
    next[slotIndex] = null;
    this.state = { ...this.state, savedVibes: next };
    persistSavedVibes(next);
    this.emit();
  }

  private pickContrastingWorld(anchorId: string, avoidA: string, avoidB: string): string {
    const anchorCat = getWorldById(anchorId).category;
    // Prefer a world from a DIFFERENT visual family so Auto-Evolve feels dramatically varied!
    for (let i = 0; i < WORLDS.length; i++) {
      const candidate = WORLDS[(this.nextWorldCursor + i) % WORLDS.length];
      if (candidate.id !== avoidA && candidate.id !== avoidB && candidate.category !== anchorCat) {
        this.nextWorldCursor = (this.nextWorldCursor + i + 3) % WORLDS.length;
        return candidate.id;
      }
    }
    for (let i = 0; i < WORLDS.length; i++) {
      const candidate = WORLDS[(this.nextWorldCursor + i) % WORLDS.length];
      if (candidate.id !== avoidA && candidate.id !== avoidB) {
        this.nextWorldCursor = (this.nextWorldCursor + i + 1) % WORLDS.length;
        return candidate.id;
      }
    }
    return WORLDS[0].id;
  }

  tick(dtSeconds: number, nowMs = performance.now()): RenderParams {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.25);

    // 1. Contrast-aware Auto-Evolve dual-world arc (~28s traversal, yields cleanly 15s on manual edits)
    if (this.state.autoEvolve && nowMs >= this.manualPauseUntilMs) {
      this.evolvePhase += dt;
      const speed = 1 / 28;
      let nextBlend = this.state.blend + this.evolveDirection * speed * dt;
      let nextWorldA = this.state.worldA;
      let nextWorldB = this.state.worldB;
      let changedWorld = false;

      if (this.evolveDirection > 0 && nextBlend >= 0.995) {
        nextBlend = 0.995;
        this.evolveDirection = -1;
        nextWorldA = this.pickContrastingWorld(this.state.worldB, this.state.worldA, this.state.worldB);
        changedWorld = true;
      } else if (this.evolveDirection < 0 && nextBlend <= 0.005) {
        nextBlend = 0.005;
        this.evolveDirection = 1;
        nextWorldB = this.pickContrastingWorld(this.state.worldA, this.state.worldA, this.state.worldB);
        changedWorld = true;
      }

      const driftX = Math.sin(this.evolvePhase * 0.13) * 0.009 * dt;
      const driftY = Math.cos(this.evolvePhase * 0.09) * 0.008 * dt;
      const nextFeelX = clamp01(this.state.feelX + driftX);
      const nextFeelY = clamp01(this.state.feelY + driftY);

      this.state = {
        ...this.state,
        worldA: nextWorldA,
        worldB: nextWorldB,
        blend: nextBlend,
        feelX: nextFeelX,
        feelY: nextFeelY,
      };
      if (changedWorld) {
        this.emit();
      }
    }

    // 2. Smooth Auto-Mood subtle hue breathing + serene palette rotation
    if (this.state.autoMood) {
      this.autoHuePhase += dt * 0.012;
      this.lastMoodCycleSec += dt;
      if (this.state.autoEvolve && nowMs >= this.manualPauseUntilMs && this.lastMoodCycleSec > 48) {
        this.lastMoodCycleSec = 0;
        const currentIdx = MOOD_PALETTES.findIndex((m) => m.id === this.state.moodId);
        const nextMood = MOOD_PALETTES[(currentIdx + 1) % MOOD_PALETTES.length];
        this.applyMood(nextMood.id, nowMs);
      }
    }

    // 3. Smooth visual interpolation toward target state
    const smoothRate = 1 - Math.exp(-dt * 6.5);
    this.renderBlend += (this.state.blend - this.renderBlend) * smoothRate;
    this.renderFeelX += (this.state.feelX - this.renderFeelX) * smoothRate;
    this.renderFeelY += (this.state.feelY - this.renderFeelY) * smoothRate;

    const lensRate = 1 - Math.exp(-dt * 4.5);
    const targetKaleido = this.state.lens === 'kaleido' ? 1 : 0;
    const targetHex = this.state.lens === 'hex' ? 1 : 0;
    const targetPrism = this.state.lens === 'prism' ? 1 : 0;
    this.lensWeights[0] += (targetKaleido - this.lensWeights[0]) * lensRate;
    this.lensWeights[1] += (targetHex - this.lensWeights[1]) * lensRate;
    this.lensWeights[2] += (targetPrism - this.lensWeights[2]) * lensRate;

    if (this.moodBlend < 1) {
      const wallProgress = (nowMs - this.moodTransitionStartMs) / 600;
      this.moodBlend = Math.min(1, Math.max(this.moodBlend + dt / 0.6, wallProgress));
    }

    const fromMood = getMoodById(this.fromMoodId);
    const toMood = getMoodById(this.toMoodId);
    const subtleAutoShift = this.state.autoMood ? Math.sin(this.autoHuePhase) * 0.045 : 0;
    const palette = interpolatePalette(
      fromMood,
      toMood,
      this.moodBlend,
      this.state.hueDrift + subtleAutoShift
    );

    return {
      worldAIndex: getWorldById(this.state.worldA).index,
      worldBIndex: getWorldById(this.state.worldB).index,
      blend: this.renderBlend,
      palette,
      accentHex: rgbToHex(palette[2]),
      feelX: this.renderFeelX,
      feelY: this.renderFeelY,
      lensWeights: [this.lensWeights[0], this.lensWeights[1], this.lensWeights[2]],
    };
  }
}
