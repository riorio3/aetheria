import { AmbientSynth, type SynthMood } from './ambientSynth';
import { AudioAnalyzer, type AudioFrame } from './analyzer';

export type AudioSourceKind = 'synth' | 'file' | 'mic' | 'tab';

export interface MicDeviceInfo {
  deviceId: string;
  label: string;
}

export interface AudioStatus {
  source: AudioSourceKind;
  playing: boolean;
  synthMood: SynthMood;
  volume: number;
  sensitivity: number;
  trackName: string | null;
  currentTime: number;
  duration: number;
  bpm: number;
  message: string | null;
  tabAudioSupported: boolean;
  activeMicLabel: string | null;
  selectedMicId: string;
  micDevices: MicDeviceInfo[];
  hearingAudio: boolean;
}

type StatusListener = (status: Readonly<AudioStatus>) => void;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private silentSinkNode: GainNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));
  private analyzer = new AudioAnalyzer();
  private synth: AmbientSynth | null = null;

  // File playback nodes (pre-fader tapped!)
  private audioEl: HTMLAudioElement | null = null;
  private fileSourceNode: MediaElementAudioSourceNode | null = null;
  private fileGainNode: GainNode | null = null;
  private fileObjectUrl: string | null = null;

  // Live stream nodes (mic or tab audio) + mic preamp + async request generation guard
  private activeStream: MediaStream | null = null;
  private streamSourceNode: MediaStreamAudioSourceNode | null = null;
  private streamPreampNode: GainNode | null = null;
  private sourceReqId = 0;
  private lastHearingSignalMs = 0;

  private listeners = new Set<StatusListener>();
  private status: AudioStatus;

  constructor() {
    const tabAudioSupported =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function';

    this.status = {
      source: 'synth',
      playing: false,
      synthMood: 'chill',
      volume: 0.65,
      sensitivity: 1.0,
      trackName: null,
      currentTime: 0,
      duration: 0,
      bpm: 88,
      message: null,
      tabAudioSupported,
      activeMicLabel: null,
      selectedMicId: '',
      micDevices: [],
      hearingAudio: false,
    };
  }

  subscribe(fn: StatusListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getStatus(): Readonly<AudioStatus> {
    return this.status;
  }

  private update(patch: Partial<AudioStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const fn of this.listeners) {
      fn(this.status);
    }
  }

  private async resumeContext(ctx: AudioContext): Promise<void> {
    if (ctx.state === 'suspended') {
      // Never hang indefinitely if an automated/muted browser gates resume()
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
      ]);
    }
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyserNode = this.ctx.createAnalyser();
      // 2048 FFT gives crisp 23Hz bass resolution and silky Web Audio frame smoothing (0.78)
      this.analyserNode.fftSize = 2048;
      this.analyserNode.smoothingTimeConstant = 0.78;
      this.analyserNode.minDecibels = -88;
      this.analyserNode.maxDecibels = -22;
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyserNode.frequencyBinCount));

      // Zero-gain silent sink guarantees Chromium & Safari actively pull live MediaStreamSource audio
      // through the AnalyserNode while outputting 100% silence (zero speaker feedback!)
      this.silentSinkNode = this.ctx.createGain();
      this.silentSinkNode.gain.value = 0;
      this.analyserNode.connect(this.silentSinkNode);
      this.silentSinkNode.connect(this.ctx.destination);

      this.synth = new AmbientSynth(this.ctx, this.analyserNode);
      this.synth.setMood(this.status.synthMood);
      this.synth.setVolume(this.status.volume);
    }
    await this.resumeContext(this.ctx);
    return this.ctx;
  }

  private stopLiveStream(): void {
    if (this.streamPreampNode) {
      this.streamPreampNode.disconnect();
      this.streamPreampNode = null;
    }
    if (this.streamSourceNode) {
      this.streamSourceNode.disconnect();
      this.streamSourceNode = null;
    }
    if (this.activeStream) {
      for (const track of this.activeStream.getTracks()) {
        track.stop();
      }
      this.activeStream = null;
    }
  }

  private pauseTrack(): void {
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  stopActiveSource(): void {
    this.sourceReqId++;
    this.synth?.stop();
    this.pauseTrack();
    this.stopLiveStream();
    this.lastHearingSignalMs = 0;
    this.update({ playing: false, hearingAudio: false, message: null });
  }

  async selectSource(source: AudioSourceKind): Promise<void> {
    if (source === 'synth') {
      this.sourceReqId++;
      this.pauseTrack();
      this.stopLiveStream();
      this.lastHearingSignalMs = 0;
      this.update({
        source: 'synth',
        playing: this.synth?.isPlaying() ?? false,
        hearingAudio: false,
        message: null,
      });
      return;
    }
    if (source === 'file') {
      this.sourceReqId++;
      this.synth?.stop();
      this.stopLiveStream();
      this.lastHearingSignalMs = 0;
      this.update({
        source: 'file',
        playing: this.audioEl ? !this.audioEl.paused : false,
        hearingAudio: false,
        message: this.status.trackName ? null : 'Drop any audio file anywhere or choose a track',
      });
      return;
    }
    if (source === 'mic') {
      await this.enableMic();
      return;
    }
    if (source === 'tab') {
      await this.enableTabAudio();
    }
  }

  async toggleSynth(): Promise<void> {
    const reqId = ++this.sourceReqId;
    try {
      await this.ensureContext();
      if (reqId !== this.sourceReqId) return;
      this.pauseTrack();
      this.stopLiveStream();

      if (this.synth!.isPlaying()) {
        this.synth!.stop();
        this.update({ source: 'synth', playing: false, message: null });
      } else {
        this.synth!.start();
        const synthBpm = this.synth!.getBpm();
        this.analyzer.setBpm(synthBpm);
        this.update({
          source: 'synth',
          playing: true,
          bpm: synthBpm,
          message: null,
        });
      }
    } catch {
      this.update({ playing: false, message: 'Click once more to unlock browser audio' });
    }
  }

  async setSynthMood(mood: SynthMood): Promise<void> {
    const reqId = ++this.sourceReqId;
    try {
      await this.ensureContext();
      if (reqId !== this.sourceReqId) return;
      this.synth?.setMood(mood);
      const synthBpm = this.synth?.getBpm() ?? this.status.bpm;
      this.analyzer.setBpm(synthBpm);
      this.update({
        synthMood: mood,
        bpm: synthBpm,
      });
      if (this.status.source === 'synth' && !this.synth?.isPlaying()) {
        await this.toggleSynth();
      }
    } catch {
      if (reqId !== this.sourceReqId) return;
      this.update({ message: 'Click once more to unlock browser audio' });
    }
  }

  async loadAudioFile(file: File): Promise<void> {
    const reqId = ++this.sourceReqId;
    try {
      const ctx = await this.ensureContext();
      if (reqId !== this.sourceReqId) return;
      this.synth?.stop();
      this.stopLiveStream();

      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.crossOrigin = 'anonymous';
        this.audioEl.loop = true;
        this.audioEl.volume = 1.0; // Keep full pre-fader dynamics into MediaElementSource!

        this.fileSourceNode = ctx.createMediaElementSource(this.audioEl);
        this.fileGainNode = ctx.createGain();
        this.fileGainNode.gain.value = this.status.volume;

        // Pre-fader split to analyzer, post-fader to speakers
        this.fileSourceNode.connect(this.analyserNode!);
        this.fileSourceNode.connect(this.fileGainNode);
        this.fileGainNode.connect(ctx.destination);

        this.audioEl.addEventListener('loadedmetadata', () => {
          if (this.audioEl && this.status.source === 'file') {
            this.update({
              duration: Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0,
            });
          }
        });
        this.audioEl.addEventListener('timeupdate', () => {
          if (this.audioEl && this.status.source === 'file') {
            this.update({
              currentTime: this.audioEl.currentTime || 0,
              duration: Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0,
            });
          }
        });
        this.audioEl.addEventListener('ended', () => {
          if (this.status.source === 'file') {
            this.update({ playing: false });
          }
        });
      }

      if (this.fileObjectUrl) {
        URL.revokeObjectURL(this.fileObjectUrl);
      }
      this.fileObjectUrl = URL.createObjectURL(file);
      this.audioEl.src = this.fileObjectUrl;
      await this.audioEl.play();

      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      this.update({
        source: 'file',
        playing: true,
        trackName: cleanName,
        currentTime: 0,
        duration: Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0,
        message: null,
      });
    } catch {
      this.update({
        source: 'file',
        playing: false,
        message: 'Could not play this audio file — try MP3, WAV, or OGG',
      });
    }
  }

  async toggleTrackPlay(): Promise<void> {
    if (!this.audioEl || !this.status.trackName) return;
    const reqId = ++this.sourceReqId;
    try {
      await this.ensureContext();
      if (reqId !== this.sourceReqId) return;
      this.synth?.stop();
      this.stopLiveStream();

      if (this.audioEl.paused) {
        await this.audioEl.play();
        this.update({ source: 'file', playing: true, message: null });
      } else {
        this.audioEl.pause();
        this.update({ source: 'file', playing: false });
      }
    } catch {
      this.update({ playing: false, message: 'Unable to resume audio playback' });
    }
  }

  seekTrack(fraction: number): void {
    if (!this.audioEl || !Number.isFinite(this.audioEl.duration) || this.audioEl.duration <= 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(1, fraction));
    this.audioEl.currentTime = clamped * this.audioEl.duration;
    this.update({ currentTime: this.audioEl.currentTime });
  }

  async selectMicDevice(deviceId: string): Promise<void> {
    this.update({ selectedMicId: deviceId });
    await this.enableMic(deviceId);
  }

  private async refreshMicDevices(): Promise<MicDeviceInfo[]> {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const list = await navigator.mediaDevices.enumerateDevices();
      return list
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  async enableMic(deviceId?: string): Promise<void> {
    const reqId = ++this.sourceReqId;
    const requestedDevice = deviceId ?? this.status.selectedMicId;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.update({
        source: 'mic',
        playing: false,
        hearingAudio: false,
        message: 'Microphone capture is unavailable in this browser',
      });
      return;
    }

    try {
      const ctx = await this.ensureContext();
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(requestedDevice ? { deviceId: { exact: requestedDevice } } : {}),
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      } catch {
        // Fallback cleanly if exact deviceId or raw constraints are rejected
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      if (reqId !== this.sourceReqId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      this.synth?.stop();
      this.pauseTrack();
      this.stopLiveStream();

      this.activeStream = stream;
      this.streamSourceNode = ctx.createMediaStreamSource(stream);
      // Preamp boosts quiet room-speaker acoustic levels into AnalyserNode without touching speakers
      this.streamPreampNode = ctx.createGain();
      this.streamPreampNode.gain.value = 2.8;
      this.streamSourceNode.connect(this.streamPreampNode);
      this.streamPreampNode.connect(this.analyserNode!);

      // Explicitly resume AudioContext AFTER permission prompt resolves (critical on macOS Safari/Chrome!)
      await this.resumeContext(ctx);
      if (reqId !== this.sourceReqId) return;

      const micTrack = stream.getAudioTracks()[0];
      const activeMicLabel = micTrack?.label || 'Default Microphone';
      const micDevices = await this.refreshMicDevices();
      if (reqId !== this.sourceReqId) return;

      const matchedDevice = micDevices.find((d) => d.label === activeMicLabel);

      stream.getTracks().forEach((t) => {
        t.addEventListener('ended', () => {
          if (this.activeStream === stream) {
            this.stopLiveStream();
            if (this.status.source === 'mic') {
              this.update({ playing: false, hearingAudio: false, message: 'Microphone disconnected' });
            }
          }
        });
      });

      this.analyzer.reset();
      this.lastHearingSignalMs = 0;
      this.update({
        source: 'mic',
        playing: true,
        activeMicLabel,
        selectedMicId: matchedDevice?.deviceId ?? requestedDevice,
        micDevices,
        hearingAudio: false,
        message: `Listening on ${activeMicLabel} — play music in your room`,
      });
    } catch {
      if (reqId !== this.sourceReqId) return;
      this.update({
        source: 'mic',
        playing: false,
        hearingAudio: false,
        message: 'Mic access was declined — allow microphone permission or try Built-in Synth',
      });
    }
  }

  async enableTabAudio(): Promise<void> {
    const reqId = ++this.sourceReqId;
    if (!this.status.tabAudioSupported) {
      this.update({
        source: 'tab',
        playing: false,
        message: 'Tab audio works in Chromium desktop browsers — try Synth, Track, or Mic here',
      });
      return;
    }

    try {
      const ctx = await this.ensureContext();
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });

      // Discard video tracks immediately; we only want the audio stream
      for (const vTrack of stream.getVideoTracks()) {
        vTrack.stop();
        stream.removeTrack(vTrack);
      }

      if (reqId !== this.sourceReqId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      if (stream.getAudioTracks().length === 0) {
        this.update({
          source: 'tab',
          playing: false,
          message: 'No tab audio shared — check "Share tab audio" in the picker',
        });
        return;
      }

      this.synth?.stop();
      this.pauseTrack();
      this.stopLiveStream();

      this.activeStream = stream;
      this.streamSourceNode = ctx.createMediaStreamSource(stream);
      this.streamSourceNode.connect(this.analyserNode!);
      await this.resumeContext(ctx);
      if (reqId !== this.sourceReqId) return;

      stream.getAudioTracks().forEach((t) => {
        t.addEventListener('ended', () => {
          if (this.activeStream === stream) {
            this.stopLiveStream();
            if (this.status.source === 'tab') {
              this.update({ playing: false, message: 'Tab audio sharing ended' });
            }
          }
        });
      });

      this.analyzer.reset();
      this.lastHearingSignalMs = 0;
      this.update({
        source: 'tab',
        playing: true,
        hearingAudio: false,
        message: 'Synced live to your browser tab audio',
      });
    } catch {
      if (reqId !== this.sourceReqId) return;
      this.update({
        source: 'tab',
        playing: false,
        message: 'Tab capture canceled — pick any music tab and check "Share tab audio"',
      });
    }
  }

  setVolume(v: number): void {
    const volume = Math.max(0, Math.min(1, v));
    this.synth?.setVolume(volume);
    if (this.fileGainNode && this.ctx) {
      this.fileGainNode.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.05);
    }
    this.update({ volume });
  }

  setSensitivity(v: number): void {
    const sensitivity = Math.max(0.3, Math.min(2.2, v));
    this.update({ sensitivity });
  }

  tapBeat(nowMs = performance.now()): number {
    const bpm = this.analyzer.tapBeat(nowMs);
    this.update({ bpm });
    return bpm;
  }

  togglePrimaryPlayback(): void {
    if (this.status.source === 'file' && this.status.trackName) {
      void this.toggleTrackPlay();
    } else if (this.status.source === 'mic' || this.status.source === 'tab') {
      if (this.status.playing) {
        this.stopActiveSource();
      } else {
        void this.selectSource(this.status.source);
      }
    } else {
      void this.toggleSynth();
    }
  }

  sample(dtSeconds: number, nowMs = performance.now()): AudioFrame {
    if (this.status.playing && this.analyserNode) {
      // Gently ensure context stays awake if browser resumed late
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.analyserNode.getByteFrequencyData(this.freqBins);
      let sum = 0;
      for (let i = 0; i < this.freqBins.length; i++) sum += this.freqBins[i];
      const avgLevel = sum / Math.max(1, this.freqBins.length * 255);

      // If synth is playing while browser AudioContext is suspended/muted (below noise gate),
      // drive a rich rhythmic spectrum & visual pulse envelope
      if (avgLevel < 0.008 && this.status.source === 'synth') {
        return this.analyzer.tickIdle(dtSeconds, nowMs, true);
      }

      const frame = this.analyzer.processBins(
        this.freqBins,
        dtSeconds,
        nowMs,
        this.status.sensitivity,
        this.ctx?.sampleRate ?? 48000
      );

      if (this.status.source === 'mic' || this.status.source === 'tab') {
        if (frame.rawLevel > 0.015) {
          this.lastHearingSignalMs = nowMs;
          if (!this.status.hearingAudio) {
            this.update({
              hearingAudio: true,
              message:
                this.status.source === 'mic'
                  ? `Hearing room audio · ${this.status.activeMicLabel ?? 'Microphone'}`
                  : 'Hearing browser tab audio live',
            });
          }
        } else if (this.status.hearingAudio && nowMs - this.lastHearingSignalMs > 3000) {
          this.update({
            hearingAudio: false,
            message:
              this.status.source === 'mic'
                ? `Listening on ${this.status.activeMicLabel ?? 'Microphone'} — waiting for sound…`
                : 'Waiting for browser tab audio…',
          });
        }
      }

      return frame;
    }
    return this.analyzer.tickIdle(dtSeconds, nowMs, false);
  }

  dispose(): void {
    this.sourceReqId++;
    this.synth?.dispose();
    this.synth = null;
    this.pauseTrack();
    this.stopLiveStream();
    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
      this.fileObjectUrl = null;
    }
    this.fileGainNode?.disconnect();
    this.fileSourceNode?.disconnect();
    this.silentSinkNode?.disconnect();
    this.analyserNode?.disconnect();
    if (this.ctx) {
      void this.ctx.close?.().catch(() => {});
      this.ctx = null;
    }
    this.listeners.clear();
  }
}
