import { describe, expect, it } from 'vitest';
import { AmbientSynth } from '../src/audio/ambientSynth';

interface MockParam {
  value: number;
  setTargetAtTime: (v: number, t: number, tc: number) => void;
  setValueAtTime: (v: number, t: number) => void;
  linearRampToValueAtTime: (v: number, t: number) => void;
  exponentialRampToValueAtTime: (v: number, t: number) => void;
}

interface MockNode {
  id: string;
  targets: MockNode[];
  connect: (dest: MockNode) => void;
  disconnect: () => void;
  start?: (t?: number) => void;
  stop?: (t?: number) => void;
  gain?: MockParam;
  delayTime?: MockParam;
  frequency?: MockParam;
  detune?: MockParam;
  Q?: MockParam;
  type?: string;
  buffer?: unknown;
}

function makeParam(initial = 0): MockParam {
  return {
    value: initial,
    setTargetAtTime(v: number) {
      this.value = v;
    },
    setValueAtTime(v: number) {
      this.value = v;
    },
    linearRampToValueAtTime(v: number) {
      this.value = v;
    },
    exponentialRampToValueAtTime(v: number) {
      this.value = v;
    },
  };
}

function createMockAudioContext() {
  let idSeq = 0;
  const nodes: MockNode[] = [];
  let oscCount = 0;

  const makeNode = (prefix: string): MockNode => {
    const node: MockNode = {
      id: `${prefix}_${++idSeq}`,
      targets: [],
      connect(dest: MockNode) {
        this.targets.push(dest);
      },
      disconnect() {
        this.targets = [];
      },
    };
    nodes.push(node);
    return node;
  };

  const destination = makeNode('destination');
  const analyzer = makeNode('analyzer');

  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    destination,
    createGain() {
      const n = makeNode('gain');
      n.gain = makeParam(1);
      return n;
    },
    createDelay() {
      const n = makeNode('delay');
      n.delayTime = makeParam(0);
      return n;
    },
    createBiquadFilter() {
      const n = makeNode('filter');
      n.frequency = makeParam(1000);
      n.Q = makeParam(1);
      n.type = 'lowpass';
      return n;
    },
    createOscillator() {
      oscCount++;
      const n = makeNode('osc');
      n.frequency = makeParam(440);
      n.detune = makeParam(0);
      n.type = 'sine';
      n.start = () => {};
      n.stop = () => {};
      return n;
    },
    createBufferSource() {
      const n = makeNode('bufsrc');
      n.start = () => {};
      n.stop = () => {};
      return n;
    },
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    },
  };

  return {
    ctx: ctx as unknown as AudioContext & { currentTime: number },
    analyzer: analyzer as unknown as AudioNode,
    nodes,
    getOscCount: () => oscCount,
  };
}

describe('AmbientSynth signal graph stability', () => {
  it('routes delayWet only to the post-delay mix bus (no unstable delayWet -> delayLeft loop) and silences analyzer bus on stop', () => {
    const { ctx, analyzer, nodes } = createMockAudioContext();
    const synth = new AmbientSynth(ctx, analyzer);

    const delayNodes = nodes.filter((n) => n.id.startsWith('delay_'));
    expect(delayNodes.length).toBeGreaterThanOrEqual(2);
    const delayLeft = delayNodes[0];

    const feedersToDelayLeft = nodes.filter((n) => n.targets.includes(delayLeft));
    const analyzerTarget = analyzer as unknown as MockNode;
    const analyzerFeeder = nodes.find((n) => n.targets.includes(analyzerTarget));
    expect(analyzerFeeder).toBeDefined();

    // The pre-fader mix bus feeding the analyzer MUST NOT also feed delayLeft
    expect(feedersToDelayLeft).not.toContain(analyzerFeeder);

    // On stop(), the analyzer-feeding bus must be attenuated near zero so paused synth doesn't bleed into FFT
    synth.start();
    synth.stop();
    expect(analyzerFeeder!.gain!.value).toBeLessThan(0.01);
  });

  it('caps catch-up scheduling after a long background-tab sleep instead of spawning hundreds of voices', () => {
    const { ctx, analyzer, getOscCount } = createMockAudioContext();
    const synth = new AmbientSynth(ctx, analyzer);
    synth.start();
    const beforeSleep = getOscCount();

    // Simulate browser tab suspended for 60 seconds, then scheduler fires once
    ctx.currentTime = 60;
    (synth as unknown as { scheduler: () => void }).scheduler();
    const spawnedAfterWake = getOscCount() - beforeSleep;

    synth.stop();
    // Should schedule at most 1 lookahead window (~1-2 steps), never 60 seconds of backlog
    expect(spawnedAfterWake).toBeLessThan(20);
  });

  it('disconnects finished voice gain/filter subgraphs on oscillator onended to prevent long-session node leaks', () => {
    const { ctx, analyzer, nodes } = createMockAudioContext();
    const synth = new AmbientSynth(ctx, analyzer);
    synth.start();

    const oscs = nodes.filter((n) => n.id.startsWith('osc_')) as Array<MockNode & { onended?: () => void }>;
    expect(oscs.length).toBeGreaterThan(0);
    // Every scheduled oscillator must attach an onended cleanup handler
    for (const osc of oscs) {
      expect(typeof osc.onended).toBe('function');
      osc.onended?.();
    }
    // After voices finish, their oscillators have cleanly disconnected
    expect(oscs.every((o) => o.targets.length === 0)).toBe(true);
    synth.dispose();
  });
});
