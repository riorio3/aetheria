export interface AudioFrame {
  sub: number;
  mid: number;
  high: number;
  energy: number;
  pulse: number;
  surge: number;
  rawLevel: number;
  spectrum: Float32Array;
  active: boolean;
  bpm: number;
}

const SPECTRUM_BARS = 24;
const TAP_RESET_MS = 2500;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class AudioAnalyzer {
  // Stage-1 envelope followers
  private envSub = 0;
  private envMid = 0;
  private envHigh = 0;
  private envSurge = 0;

  // Stage-2 silky C1 liquid-inertia visual outputs (zero single-frame jitter!)
  private sub = 0;
  private mid = 0;
  private high = 0;
  private energy = 0;
  private surge = 0;
  private rawLevel = 0;
  private lastSurgeTriggerMs = -10_000;

  // Adaptive auto-gain peak tracker + slow room ambient baseline (prevents flat DC washout!)
  private rollingPeak = 0.22;
  private hasBaseline = false;
  private baseSub = 0;
  private baseMid = 0;
  private baseHigh = 0;
  private rollingBassAvg = 0.08;
  private rollingMidAvg = 0.08;
  private spectrum = new Float32Array(SPECTRUM_BARS);

  // Tap-tempo & soft idle pulse state
  private tapTimes: number[] = [];
  private bpm = 92;
  private beatAnchorMs = 0;
  private tapActiveUntilMs = 0;

  reset(): void {
    this.envSub = 0;
    this.envMid = 0;
    this.envHigh = 0;
    this.envSurge = 0;
    this.sub = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this.surge = 0;
    this.rawLevel = 0;
    this.lastSurgeTriggerMs = -10_000;
    this.rollingPeak = 0.22;
    this.hasBaseline = false;
    this.baseSub = 0;
    this.baseMid = 0;
    this.baseHigh = 0;
    this.rollingBassAvg = 0.08;
    this.rollingMidAvg = 0.08;
    this.spectrum.fill(0);
  }

  getBpm(): number {
    return this.bpm;
  }

  setBpm(bpm: number): void {
    if (!Number.isFinite(bpm)) return;
    this.bpm = Math.round(Math.max(40, Math.min(200, bpm)));
  }

  tapBeat(nowMs = performance.now()): number {
    const last = this.tapTimes[this.tapTimes.length - 1];
    if (last !== undefined && nowMs - last > TAP_RESET_MS) {
      this.tapTimes = [];
    }
    this.tapTimes.push(nowMs);
    if (this.tapTimes.length > 6) {
      this.tapTimes.shift();
    }

    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) {
        sum += this.tapTimes[i] - this.tapTimes[i - 1];
      }
      const avgMs = sum / (this.tapTimes.length - 1);
      if (avgMs > 240 && avgMs < 1500) {
        this.bpm = Math.round(60_000 / avgMs);
      }
    }

    this.beatAnchorMs = nowMs;
    this.tapActiveUntilMs = nowMs + 120_000;
    this.surge = Math.max(this.surge, 0.65);
    return this.bpm;
  }

  private computeBeatPulse(nowMs: number): number {
    const beatMs = 60_000 / Math.max(40, Math.min(200, this.bpm));
    const phase = (((nowMs - this.beatAnchorMs) % beatMs) + beatMs) % beatMs / beatMs;
    return Math.pow(1 - phase, 2.6);
  }

  tickIdle(dtSeconds: number, nowMs = performance.now(), playingFallback = false): AudioFrame {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.25);
    const beatPulse = this.computeBeatPulse(nowMs);
    const hasRecentTap = nowMs < this.tapActiveUntilMs;
    const lively = hasRecentTap || playingFallback;

    const targetSub = lively ? 0.18 + beatPulse * 0.58 : 0.10 + 0.07 * Math.sin(nowMs * 0.0014);
    const targetMid = lively
      ? 0.22 + 0.26 * Math.sin(nowMs * 0.0028 + 0.7)
      : 0.10 + 0.06 * Math.cos(nowMs * 0.0012);
    const targetHigh = lively
      ? 0.16 + 0.22 * Math.sin(nowMs * 0.0046)
      : 0.08 + 0.05 * Math.sin(nowMs * 0.0031);

    const k = 1 - Math.exp(-dt * 9);
    this.sub += (targetSub - this.sub) * k;
    this.mid += (targetMid - this.mid) * k;
    this.high += (targetHigh - this.high) * k;
    this.energy = clamp01(this.sub * 0.48 + this.mid * 0.34 + this.high * 0.18);
    this.surge *= Math.exp(-dt * 3.8);
    this.rawLevel = lively ? 0.35 : 0;

    for (let i = 0; i < SPECTRUM_BARS; i++) {
      const norm = i / Math.max(1, SPECTRUM_BARS - 1);
      const bassHill = Math.exp(-Math.pow((norm - 0.14) * 5.2, 2)) * (0.48 + beatPulse * 0.48);
      const midHill =
        Math.exp(-Math.pow((norm - 0.50) * 4.5, 2)) *
        (0.32 + 0.54 * (0.5 + 0.5 * Math.sin(nowMs * 0.0042 + i * 0.72)));
      const trebleShimmer =
        Math.exp(-Math.pow((norm - 0.82) * 5.5, 2)) *
        (0.22 + 0.52 * (0.5 + 0.5 * Math.cos(nowMs * 0.0068 - i * 1.15)));
      const ripple = 0.5 + 0.5 * Math.sin(nowMs * 0.0055 + i * 0.95);
      const target = lively
        ? clamp01(0.14 + bassHill * 0.82 + midHill * 0.78 + trebleShimmer * 0.62 + ripple * 0.14)
        : clamp01(0.12 + (bassHill * 0.34 + midHill * 0.32 + trebleShimmer * 0.24) * (0.65 + 0.35 * ripple));
      this.spectrum[i] += (target - this.spectrum[i]) * Math.max(k, 0.35);
    }

    return {
      sub: this.sub,
      mid: this.mid,
      high: this.high,
      energy: this.energy,
      pulse: lively ? beatPulse : 0.5 + 0.5 * Math.sin(nowMs * 0.0018),
      surge: this.surge,
      rawLevel: this.rawLevel,
      spectrum: this.spectrum,
      active: lively,
      bpm: this.bpm,
    };
  }

  private bandAverage(bins: Uint8Array, start: number, end: number): number {
    const s = Math.max(0, Math.min(bins.length - 1, start));
    const e = Math.max(s + 1, Math.min(bins.length, end));
    let sum = 0;
    let peak = 0;
    for (let i = s; i < e; i++) {
      const v = bins[i];
      sum += v;
      if (v > peak) peak = v;
    }
    const avg = sum / ((e - s) * 255);
    const pk = peak / 255;
    // Blend average + peak energy so crisp kick/vocal formants aren't diluted across wider bands
    return avg * 0.68 + pk * 0.32;
  }

  processBins(
    byteBins: Uint8Array,
    dtSeconds: number,
    nowMs = performance.now(),
    sensitivity = 1.0,
    sampleRate = 48000
  ): AudioFrame {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.25);
    const len = byteBins.length;
    if (len === 0) return this.tickIdle(dt, nowMs);

    // Map true musical frequency bands (Bass 35..220 Hz, Mid 220..1800 Hz, Treble 1800..8500 Hz)
    // Falls back proportionally for compact synthetic buffers (<256 bins)
    let subStart: number;
    let subEnd: number;
    let midEnd: number;
    let highEnd: number;

    if (len >= 256) {
      const nyquist = Math.max(8000, sampleRate * 0.5);
      const hzToBin = (hz: number) => Math.round((hz / nyquist) * len);
      subStart = Math.max(1, hzToBin(35));
      subEnd = Math.max(subStart + 2, hzToBin(220));
      midEnd = Math.max(subEnd + 4, hzToBin(1800));
      highEnd = Math.min(len, Math.max(midEnd + 8, hzToBin(8500)));
    } else {
      subStart = 0;
      subEnd = Math.max(2, Math.floor(len * 0.12));
      midEnd = Math.max(subEnd + 2, Math.floor(len * 0.45));
      highEnd = len;
    }

    const rawSub = this.bandAverage(byteBins, subStart, subEnd);
    const rawMid = this.bandAverage(byteBins, subEnd, midEnd);
    const rawHigh = this.bandAverage(byteBins, midEnd, highEnd);

    const rawLevel = rawSub * 0.46 + rawMid * 0.36 + rawHigh * 0.18;
    this.rawLevel = rawLevel;

    // Noise floor gate: keeps true digital silence cleanly near 0 without blowing up gain
    if (rawLevel < 0.004) {
      const decay = Math.exp(-dt * 4.5);
      this.envSub *= decay;
      this.envMid *= decay;
      this.envHigh *= decay;
      this.envSurge *= Math.exp(-dt * 3.0);
      this.sub *= decay;
      this.mid *= decay;
      this.high *= decay;
      this.energy *= decay;
      this.surge *= Math.exp(-dt * 3.0);
      this.hasBaseline = false;
      this.baseSub *= decay;
      this.baseMid *= decay;
      this.baseHigh *= decay;
      for (let i = 0; i < SPECTRUM_BARS; i++) this.spectrum[i] *= decay;
      return {
        sub: this.sub,
        mid: this.mid,
        high: this.high,
        energy: this.energy,
        pulse: this.computeBeatPulse(nowMs) * 0.15,
        surge: this.surge,
        rawLevel: 0,
        spectrum: this.spectrum,
        active: true,
        bpm: this.bpm,
      };
    }

    // Track slow ambient room floor (initializes immediately on first sound, adapts smoothly)
    if (!this.hasBaseline) {
      this.baseSub = rawSub;
      this.baseMid = rawMid;
      this.baseHigh = rawHigh;
      this.hasBaseline = true;
    } else {
      const floorUp = 1 - Math.exp(-dt * 1.1);
      const floorDown = 1 - Math.exp(-dt * 4.5);
      this.baseSub += (rawSub - this.baseSub) * (rawSub < this.baseSub ? floorDown : floorUp);
      this.baseMid += (rawMid - this.baseMid) * (rawMid < this.baseMid ? floorDown : floorUp);
      this.baseHigh += (rawHigh - this.baseHigh) * (rawHigh < this.baseHigh ? floorDown : floorUp);
    }

    // Dynamic signal above steady room hum (creates punchy contrast on real room mics!)
    const dynSub = Math.max(0, rawSub - this.baseSub * 0.95);
    const dynMid = Math.max(0, rawMid - this.baseMid * 0.95);
    const dynHigh = Math.max(0, rawHigh - this.baseHigh * 0.95);

    // Musical auto-gain envelope (slow enough to let kick transients breathe cleanly without squashing!)
    const peakAttack = 1 - Math.exp(-dt * 2.4);
    const peakRelease = 1 - Math.exp(-dt * 0.75);
    const clampedRawPeak = Math.max(0.055, Math.max(rawSub, rawMid, rawHigh, rawLevel));
    if (clampedRawPeak > this.rollingPeak) {
      this.rollingPeak += (clampedRawPeak - this.rollingPeak) * peakAttack;
    } else {
      this.rollingPeak += (clampedRawPeak - this.rollingPeak) * peakRelease;
    }

    const sens = Math.max(0.3, sensitivity);
    const gain = Math.min(6.0, (0.82 / Math.max(0.05, this.rollingPeak)) * sens);

    // Keep steady room sound poised (~0.28-0.34) while beats/vocals swell cleanly to 1.0!
    const normSub = clamp01(rawSub * gain * 0.33 + rawSub * 0.22 + dynSub * gain * 2.8);
    const normMid = clamp01(rawMid * gain * 0.34 + rawMid * 0.22 + dynMid * gain * 2.65);
    const normHigh = clamp01(rawHigh * gain * 0.36 + rawHigh * 0.24 + dynHigh * gain * 2.75);

    // Musical onset / beat drop detector with 260ms cooldown (prevents room-noise rapid jitter)
    const bassJump = normSub - this.rollingBassAvg;
    const midJump = normMid - this.rollingMidAvg;
    const cooldownOk = nowMs - this.lastSurgeTriggerMs > 260;
    if (cooldownOk && ((bassJump > 0.16 && normSub > 0.38) || (midJump > 0.22 && normMid > 0.42))) {
      const hitStrength = Math.max(bassJump * 1.9, midJump * 1.6);
      this.envSurge = Math.min(1, Math.max(this.envSurge, hitStrength));
      this.lastSurgeTriggerMs = nowMs;
    } else {
      this.envSurge *= Math.exp(-dt * 2.8);
    }
    const avgRate = 1 - Math.exp(-dt * 2.2);
    this.rollingBassAvg += (normSub - this.rollingBassAvg) * avgRate;
    this.rollingMidAvg += (normMid - this.rollingMidAvg) * avgRate;

    // 2-stage critically-damped liquid inertia smoothing:
    // Stage 1 absorbs frame-to-frame mic jitter; Stage 2 delivers silky S-curve flow
    const rise1 = 1 - Math.exp(-dt * 19.0);
    const fall1 = 1 - Math.exp(-dt * 4.2);
    this.envSub += (normSub - this.envSub) * (normSub > this.envSub ? rise1 : fall1);
    this.envMid += (normMid - this.envMid) * (normMid > this.envMid ? rise1 : fall1);
    this.envHigh += (normHigh - this.envHigh) * (normHigh > this.envHigh ? rise1 : fall1);

    const silk = 1 - Math.exp(-dt * 14.5);
    const surgeSilk = 1 - Math.exp(-dt * 15.0);
    this.sub += (this.envSub - this.sub) * silk;
    this.mid += (this.envMid - this.mid) * silk;
    this.high += (this.envHigh - this.high) * silk;
    this.surge += (this.envSurge - this.surge) * surgeSilk;
    this.energy = clamp01(this.sub * 0.48 + this.mid * 0.34 + this.high * 0.18);

    // Downsample musical range (35 Hz .. 8500 Hz) into 24 silky Retina spectrum bars
    const barRise = 1 - Math.exp(-dt * 14.0);
    const barFall = 1 - Math.exp(-dt * 5.2);
    const maxUsefulBin = len >= 256 ? highEnd : len;
    const minUsefulBin = len >= 256 ? subStart : 0;
    const span = Math.max(1, maxUsefulBin - minUsefulBin);
    for (let i = 0; i < SPECTRUM_BARS; i++) {
      const t0 = Math.pow(i / SPECTRUM_BARS, 1.55);
      const t1 = Math.pow((i + 1) / SPECTRUM_BARS, 1.55);
      const b0 = Math.min(maxUsefulBin - 1, minUsefulBin + Math.floor(t0 * span));
      const b1 = Math.max(b0 + 1, Math.min(maxUsefulBin, minUsefulBin + Math.ceil(t1 * span)));
      let sum = 0;
      for (let b = b0; b < b1; b++) sum += byteBins[b];
      const val = clamp01((sum / ((b1 - b0) * 255)) * gain * 1.05);
      const barRate = val > this.spectrum[i] ? barRise : barFall;
      this.spectrum[i] += (val - this.spectrum[i]) * barRate;
    }

    const pulse = clamp01(Math.max(this.sub, this.surge * 0.9, this.computeBeatPulse(nowMs) * 0.25));

    return {
      sub: this.sub,
      mid: this.mid,
      high: this.high,
      energy: this.energy,
      pulse,
      surge: this.surge,
      rawLevel: this.rawLevel,
      spectrum: this.spectrum,
      active: true,
      bpm: this.bpm,
    };
  }
}
