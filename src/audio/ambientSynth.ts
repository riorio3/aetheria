export type SynthMood = 'chill' | 'groove' | 'cosmic';

interface MoodPreset {
  readonly bpm: number;
  readonly chords: readonly number[][]; // MIDI note numbers
  readonly arpScale: readonly number[];
  readonly kickSteps: readonly number[]; // 16-step grid
  readonly hatSteps: readonly number[];
  readonly padCutoff: number;
  readonly delayFeedback: number;
}

const MOOD_PRESETS: Record<SynthMood, MoodPreset> = {
  chill: {
    bpm: 88,
    // Dm9 -> Fmaj7 -> Gm7 -> Cmaj9
    chords: [
      [50, 57, 60, 64, 69],
      [53, 57, 60, 64, 69],
      [55, 58, 62, 65, 69],
      [48, 55, 60, 62, 64],
    ],
    arpScale: [62, 65, 69, 72, 74, 76, 81],
    kickSteps: [0, 6, 10],
    hatSteps: [4, 12],
    padCutoff: 780,
    delayFeedback: 0.44,
  },
  groove: {
    bpm: 114,
    // Am9 -> Fmaj7 -> Cmaj9 -> G6/9
    chords: [
      [45, 52, 57, 60, 64],
      [41, 48, 53, 57, 60],
      [48, 55, 60, 62, 64],
      [43, 50, 55, 57, 59],
    ],
    arpScale: [57, 60, 64, 67, 69, 72, 76, 79],
    kickSteps: [0, 4, 8, 12],
    hatSteps: [2, 6, 10, 14],
    padCutoff: 1120,
    delayFeedback: 0.36,
  },
  cosmic: {
    bpm: 72,
    // C Lydian shimmering celestial voicings
    chords: [
      [48, 55, 60, 66, 71],
      [50, 57, 62, 66, 69],
      [45, 52, 59, 64, 67],
      [48, 55, 62, 66, 71],
    ],
    arpScale: [64, 66, 67, 71, 74, 78, 83],
    kickSteps: [0, 8],
    hatSteps: [],
    padCutoff: 640,
    delayFeedback: 0.56,
  },
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class AmbientSynth {
  private ctx: AudioContext;
  private voiceBus: GainNode;
  private preFaderBus: GainNode;
  private outputGain: GainNode;
  private delayLeft: DelayNode;
  private delayRight: DelayNode;
  private delayFilter: BiquadFilterNode;
  private delayFeedback: GainNode;
  private delayWet: GainNode;
  private noiseBuffer: AudioBuffer;

  private mood: SynthMood = 'chill';
  private playing = false;
  private timerId: number | null = null;
  private step = 0;
  private chordIndex = 0;
  private nextStepTime = 0;
  private volume = 0.65;

  constructor(ctx: AudioContext, analyzerTarget: AudioNode) {
    this.ctx = ctx;

    // Dedicated dry voice bus splits to preFaderBus (dry) and stereo delay send.
    // delayWet returns ONLY to preFaderBus (never back into voiceBus/delayLeft),
    // ensuring delayFeedback (<= 0.56) is the sole unconditionally stable loop.
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 1.0;

    // Pre-fader bus splits to analyzer (always full dynamics while playing) and user output volume
    this.preFaderBus = ctx.createGain();
    this.preFaderBus.gain.value = 0.0001;

    this.outputGain = ctx.createGain();
    this.outputGain.gain.value = this.volume;

    // Lush stereo ping-pong delay line
    this.delayLeft = ctx.createDelay(1.0);
    this.delayRight = ctx.createDelay(1.0);
    this.delayLeft.delayTime.value = 0.32;
    this.delayRight.delayTime.value = 0.48;

    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.42;

    this.delayFilter = ctx.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayFilter.frequency.value = 2400;

    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0.34;

    // Dry path + send path (strictly acyclic outside delayLeft <-> delayRight feedback)
    this.voiceBus.connect(this.preFaderBus);
    this.voiceBus.connect(this.delayLeft);

    this.delayLeft.connect(this.delayFilter);
    this.delayFilter.connect(this.delayRight);
    this.delayRight.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayLeft);

    this.delayLeft.connect(this.delayWet);
    this.delayRight.connect(this.delayWet);
    this.delayWet.connect(this.preFaderBus);

    // Pre-fader tap -> analyzer; post-fader -> speakers
    this.preFaderBus.connect(analyzerTarget);
    this.preFaderBus.connect(this.outputGain);
    this.outputGain.connect(ctx.destination);

    // Pre-generate tiny white noise buffer for silky soft hi-hats
    const length = Math.floor(ctx.sampleRate * 0.12);
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getMood(): SynthMood {
    return this.mood;
  }

  getBpm(): number {
    return MOOD_PRESETS[this.mood].bpm;
  }

  setMood(mood: SynthMood): void {
    this.mood = mood;
    const preset = MOOD_PRESETS[mood];
    const now = this.ctx.currentTime;
    this.delayFeedback.gain.setTargetAtTime(preset.delayFeedback, now, 0.25);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.outputGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    this.step = 0;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.preFaderBus.gain.setTargetAtTime(0.85, this.ctx.currentTime, 0.05);
    this.outputGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.08);
    this.scheduler();
    this.timerId = window.setInterval(() => this.scheduler(), 45);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.preFaderBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    this.outputGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.10);
  }

  dispose(): void {
    this.stop();
    this.voiceBus.disconnect();
    this.delayLeft.disconnect();
    this.delayFilter.disconnect();
    this.delayRight.disconnect();
    this.delayFeedback.disconnect();
    this.delayWet.disconnect();
    this.preFaderBus.disconnect();
    this.outputGain.disconnect();
  }

  private scheduler(): void {
    if (!this.playing) return;
    // Prevent unbounded burst of past-scheduled nodes after background-tab throttling/sleep
    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
    }
    const lookaheadSec = 0.16;
    const preset = MOOD_PRESETS[this.mood];
    const sixteenth = 60 / preset.bpm / 4;

    while (this.nextStepTime < this.ctx.currentTime + lookaheadSec) {
      this.scheduleStep(this.step, this.nextStepTime, preset, sixteenth);
      this.nextStepTime += sixteenth;
      this.step = (this.step + 1) % 16;
      if (this.step === 0) {
        this.chordIndex = (this.chordIndex + 1) % preset.chords.length;
      }
    }
  }

  private scheduleStep(step: number, time: number, preset: MoodPreset, sixteenth: number): void {
    const chord = preset.chords[this.chordIndex];

    // 1. Lush warm evolving pad swell on bar start
    if (step === 0) {
      this.triggerPad(chord, time, sixteenth * 16.5, preset.padCutoff);
    }

    // 2. Rounded sub-kick / deep pulse
    if (preset.kickSteps.includes(step)) {
      this.triggerKick(time, this.mood === 'groove' ? 0.62 : 0.44);
    }

    // 3. Soft bassline anchor on grooves
    if (this.mood === 'groove' && (step === 0 || step === 6 || step === 10 || step === 14)) {
      this.triggerBass(chord[0] - 12, time, sixteenth * 1.8);
    } else if (this.mood !== 'groove' && step === 0) {
      this.triggerBass(chord[0] - 12, time, sixteenth * 6.0);
    }

    // 4. Delicate filtered shaker hat
    if (preset.hatSteps.includes(step)) {
      this.triggerHat(time);
    }

    // 5. Shimmering glass-bell arpeggio plucks (tasteful syncopation)
    const shouldPluck =
      this.mood === 'groove'
        ? step % 2 === 0 && (step === 2 || step === 6 || step === 10 || step === 14 || step === 8)
        : this.mood === 'chill'
          ? step === 2 || step === 7 || step === 11 || step === 14
          : step === 3 || step === 10;

    if (shouldPluck) {
      const idx = (step + this.chordIndex * 2) % preset.arpScale.length;
      this.triggerPluck(preset.arpScale[idx], time, this.mood === 'cosmic' ? 1.8 : 0.75);
    }
  }

  private triggerKick(time: number, gainPeak: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainPeak, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.34);

    osc.connect(gain);
    gain.connect(this.voiceBus);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(time);
    osc.stop(time + 0.36);
  }

  private triggerBass(midi: number, time: number, duration: number): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToHz(Math.max(30, midi)), time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.24, time + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.voiceBus);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    osc.start(time);
    osc.stop(time + duration + 0.04);
  }

  private triggerPad(chord: readonly number[], time: number, duration: number, cutoff: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(cutoff * 0.65, time);
    filter.frequency.linearRampToValueAtTime(cutoff * 1.35, time + duration * 0.45);
    filter.frequency.linearRampToValueAtTime(cutoff * 0.72, time + duration);

    const padGain = this.ctx.createGain();
    padGain.gain.setValueAtTime(0.0005, time);
    padGain.gain.linearRampToValueAtTime(0.075, time + duration * 0.28);
    padGain.gain.linearRampToValueAtTime(0.055, time + duration * 0.78);
    padGain.gain.exponentialRampToValueAtTime(0.0008, time + duration);

    filter.connect(padGain);
    padGain.connect(this.voiceBus);

    let remaining = chord.length;
    for (let i = 0; i < chord.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(midiToHz(chord[i]), time);
      osc.detune.setValueAtTime((i - 2) * 5.5, time);
      osc.connect(filter);
      osc.onended = () => {
        osc.disconnect();
        remaining--;
        if (remaining <= 0) {
          filter.disconnect();
          padGain.disconnect();
        }
      };
      osc.start(time);
      osc.stop(time + duration + 0.05);
    }
  }

  private triggerPluck(midi: number, time: number, duration: number): void {
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    const freq = midiToHz(midi);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, time);

    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.value = 0.22;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, time);
    filter.frequency.exponentialRampToValueAtTime(520, time + duration);

    gain.gain.setValueAtTime(0.0008, time);
    gain.gain.linearRampToValueAtTime(0.14, time + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + duration);

    osc.connect(filter);
    overtone.connect(overtoneGain);
    overtoneGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.voiceBus);

    let remaining = 2;
    const cleanup = () => {
      remaining--;
      if (remaining <= 0) {
        osc.disconnect();
        overtone.disconnect();
        overtoneGain.disconnect();
        filter.disconnect();
        gain.disconnect();
      }
    };
    osc.onended = cleanup;
    overtone.onended = cleanup;

    osc.start(time);
    overtone.start(time);
    osc.stop(time + duration + 0.05);
    overtone.stop(time + duration + 0.05);
  }

  private triggerHat(time: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6800, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0008, time);
    gain.gain.linearRampToValueAtTime(0.05, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.065);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.voiceBus);
    src.onended = () => {
      src.disconnect();
      hp.disconnect();
      gain.disconnect();
    };
    src.start(time);
    src.stop(time + 0.08);
  }
}
