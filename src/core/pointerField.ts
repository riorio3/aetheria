export interface Ripple {
  x: number;
  y: number;
  age: number;
  strength: number;
}

export interface PointerUniforms {
  pos: [number, number];
  vel: [number, number];
  energy: number;
  vortexPos: [number, number];
  vortexCharge: number;
  ripples: [Ripple, Ripple, Ripple, Ripple];
}

const HOLD_THRESHOLD_MS = 250;
const RIPPLE_LIFETIME_SEC = 2.6;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class PointerField {
  private pos: [number, number] = [0.5, 0.5];
  private smoothPos: [number, number] = [0.5, 0.5];
  private vel: [number, number] = [0, 0];
  private energy = 0;

  private isDown = false;
  private downTimeMs = 0;
  private vortexPos: [number, number] = [0.5, 0.5];
  private vortexCharge = 0;

  private ripples: [Ripple, Ripple, Ripple, Ripple] = [
    { x: 0.5, y: 0.5, age: 10, strength: 0 },
    { x: 0.5, y: 0.5, age: 10, strength: 0 },
    { x: 0.5, y: 0.5, age: 10, strength: 0 },
    { x: 0.5, y: 0.5, age: 10, strength: 0 },
  ];
  private rippleCursor = 0;
  private hasMovedOnce = false;

  onMove(nx: number, ny: number): void {
    const x = clamp01(nx);
    const y = clamp01(ny);
    if (!this.hasMovedOnce) {
      this.pos = [x, y];
      this.smoothPos = [x, y];
      this.hasMovedOnce = true;
      return;
    }

    const dx = x - this.pos[0];
    const dy = y - this.pos[1];
    const speed = Math.hypot(dx, dy);

    this.pos = [x, y];
    this.vel[0] = Math.max(-1.6, Math.min(1.6, this.vel[0] * 0.55 + dx * 16));
    this.vel[1] = Math.max(-1.6, Math.min(1.6, this.vel[1] * 0.55 + dy * 16));
    this.energy = Math.min(1, this.energy + Math.min(0.65, speed * 5.2));

    if (this.isDown) {
      this.vortexPos = [x, y];
    }
  }

  onDown(nx: number, ny: number, nowMs = performance.now()): void {
    const x = clamp01(nx);
    const y = clamp01(ny);
    this.isDown = true;
    this.downTimeMs = nowMs;
    this.pos = [x, y];
    this.smoothPos = [x, y];
    this.vortexPos = [x, y];
    this.hasMovedOnce = true;
    this.energy = Math.min(1, this.energy + 0.35);
  }

  onUp(nx: number, ny: number, nowMs = performance.now()): void {
    const x = clamp01(nx);
    const y = clamp01(ny);
    if (!this.isDown) return;

    const holdDuration = nowMs - this.downTimeMs;
    this.isDown = false;

    if (holdDuration >= HOLD_THRESHOLD_MS && this.vortexCharge > 0.15) {
      // Release a strong harmonic gravity burst!
      this.spawnRipple(x, y, Math.min(1.35, 0.92 + this.vortexCharge * 0.45));
    } else {
      // Crisp tap/click ripple ring
      this.spawnRipple(x, y, 0.78);
    }
  }

  onCancel(): void {
    this.isDown = false;
  }

  private spawnRipple(x: number, y: number, strength: number): void {
    this.ripples[this.rippleCursor] = {
      x,
      y,
      age: 0,
      strength,
    };
    this.rippleCursor = (this.rippleCursor + 1) % 4;
  }

  tick(dtSeconds: number, nowMs = performance.now(), enabled = true): PointerUniforms {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.25);

    if (!enabled) {
      this.isDown = false;
      for (let i = 0; i < 4; i++) {
        this.ripples[i].strength = 0;
      }
    }

    const follow = 1 - Math.exp(-dt * 14);
    this.smoothPos[0] += (this.pos[0] - this.smoothPos[0]) * follow;
    this.smoothPos[1] += (this.pos[1] - this.smoothPos[1]) * follow;

    // Velocity and energy smoothly decay over ~2-3 seconds of stillness
    const velDecay = Math.exp(-dt * 4.5);
    this.vel[0] *= velDecay;
    this.vel[1] *= velDecay;

    const energyDecay = Math.exp(-dt * (this.isDown ? 1.2 : 1.7));
    this.energy *= energyDecay;
    if (this.energy < 0.001) this.energy = 0;

    // Gravity vortex charge on hold > 250ms
    if (enabled && this.isDown && nowMs - this.downTimeMs >= HOLD_THRESHOLD_MS) {
      this.vortexCharge = Math.min(1, this.vortexCharge + dt * 1.15);
    } else {
      this.vortexCharge *= Math.exp(-dt * 5.0);
      if (this.vortexCharge < 0.001) this.vortexCharge = 0;
    }

    // Advance active ripples
    for (let i = 0; i < 4; i++) {
      const r = this.ripples[i];
      if (r.strength > 0) {
        r.age += dt;
        if (r.age >= RIPPLE_LIFETIME_SEC) {
          r.strength = 0;
        }
      }
    }

    return {
      pos: [this.smoothPos[0], this.smoothPos[1]],
      vel: [this.vel[0], this.vel[1]],
      energy: enabled ? this.energy : 0,
      vortexPos: [this.vortexPos[0], this.vortexPos[1]],
      vortexCharge: enabled ? this.vortexCharge : 0,
      ripples: [
        { ...this.ripples[0] },
        { ...this.ripples[1] },
        { ...this.ripples[2] },
        { ...this.ripples[3] },
      ],
    };
  }
}
