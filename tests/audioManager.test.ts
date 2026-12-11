import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../src/audio/audioManager';

interface GraphNode {
  kind: string;
  targets: GraphNode[];
  connect: (dest: GraphNode) => void;
  disconnect: () => void;
  gain?: { value: number; setTargetAtTime: (v: number) => void };
  fftSize?: number;
  smoothingTimeConstant?: number;
  minDecibels?: number;
  maxDecibels?: number;
  frequencyBinCount?: number;
  getByteFrequencyData?: (buf: Uint8Array) => void;
  delayTime?: { value: number };
  frequency?: { value: number };
  Q?: { value: number };
  type?: string;
}

describe('AudioManager room-mic pipeline', () => {
  const origAudioContext = window.AudioContext;
  const origMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    window.AudioContext = origAudioContext;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: origMediaDevices,
      configurable: true,
    });
  });

  it('connects AnalyserNode through a silent 0-gain sink to destination, uses a mic preamp, resumes post-getUserMedia, and exposes mic label', async () => {
    const nodes: GraphNode[] = [];
    let resumeCalls = 0;
    let getUserMediaResolved = false;
    let resumedAfterGetUserMedia = false;

    const makeNode = (kind: string): GraphNode => {
      const n: GraphNode = {
        kind,
        targets: [],
        connect(dest: GraphNode) {
          this.targets.push(dest);
        },
        disconnect() {
          this.targets = [];
        },
      };
      nodes.push(n);
      return n;
    };

    const destination = makeNode('destination');
    let analyserRef: GraphNode | null = null;
    let ctxRef: { state: string } | null = null;

    class MockAudioContext {
      state = 'suspended';
      sampleRate = 48000;
      currentTime = 0;
      destination = destination;
      constructor() {
        ctxRef = this;
      }
      async resume() {
        resumeCalls++;
        if (getUserMediaResolved) resumedAfterGetUserMedia = true;
        this.state = 'running';
      }
      createAnalyser() {
        const a = makeNode('analyser');
        a.fftSize = 2048;
        Object.defineProperty(a, 'frequencyBinCount', {
          get: () => Math.floor((a.fftSize ?? 2048) / 2),
        });
        a.getByteFrequencyData = (buf: Uint8Array) => buf.fill(0);
        analyserRef = a;
        return a;
      }
      createGain() {
        const g = makeNode('gain');
        g.gain = {
          value: 1,
          setTargetAtTime(v: number) {
            this.value = v;
          },
        };
        return g;
      }
      createDelay() {
        const d = makeNode('delay');
        d.delayTime = { value: 0 };
        return d;
      }
      createBiquadFilter() {
        const f = makeNode('filter');
        f.frequency = { value: 1000 };
        f.Q = { value: 1 };
        return f;
      }
      createBuffer(_c: number, len: number) {
        const data = new Float32Array(len);
        return { getChannelData: () => data };
      }
      createMediaStreamSource() {
        return makeNode('streamSource');
      }
      async close() {
        this.state = 'closed';
      }
    }

    window.AudioContext = MockAudioContext as unknown as typeof AudioContext;

    const fakeTrack = {
      label: 'MacBook Pro Microphone',
      stop: vi.fn(),
      addEventListener: vi.fn(),
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getAudioTracks: () => [fakeTrack],
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          // Simulate macOS/Safari suspending AudioContext during mic permission dialog
          if (ctxRef) ctxRef.state = 'suspended';
          getUserMediaResolved = true;
          return fakeStream;
        }),
        enumerateDevices: vi.fn(async () => [
          { kind: 'audioinput', deviceId: 'mic-1', label: 'MacBook Pro Microphone' },
        ]),
      },
    });

    const mgr = new AudioManager();
    await mgr.enableMic();

    // 1. Analyser uses 2048 FFT for accurate musical bass/mid/high separation
    expect(analyserRef!.fftSize).toBe(2048);

    // 2. Analyser MUST connect to a 0-gain silent sink -> destination so Chromium/Safari pulls mic frames!
    const silentSink = analyserRef!.targets.find(
      (n) => n.kind === 'gain' && n.gain?.value === 0 && n.targets.includes(destination)
    );
    expect(silentSink).toBeDefined();

    // 3. Mic stream routes through a preamp gain >= 2.0 into analyserNode
    const streamSrc = nodes.find((n) => n.kind === 'streamSource')!;
    const preamp = streamSrc.targets.find(
      (n) => n.kind === 'gain' && (n.gain?.value ?? 0) >= 2.0 && n.targets.includes(analyserRef!)
    );
    expect(preamp).toBeDefined();

    // 4. Context resumed after getUserMedia resolved
    expect(resumeCalls).toBeGreaterThanOrEqual(2);
    expect(resumedAfterGetUserMedia).toBe(true);

    // 5. Status reports the real active microphone label
    expect(mgr.getStatus().activeMicLabel).toBe('MacBook Pro Microphone');

    // 6. Switching away from Mic cleanly resets hearingAudio and stops mic tracks
    await mgr.selectSource('synth');
    expect(mgr.getStatus().hearingAudio).toBe(false);
    expect(fakeTrack.stop).toHaveBeenCalled();

    mgr.dispose();
  });
});
