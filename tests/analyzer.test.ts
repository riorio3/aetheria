import { describe, expect, it } from 'vitest';
import { AudioAnalyzer } from '../src/audio/analyzer';

describe('AudioAnalyzer', () => {
  it('handles complete silence cleanly without NaN or runaway gain', () => {
    const analyzer = new AudioAnalyzer();
    const silent = new Uint8Array(128);
    let frame = analyzer.processBins(silent, 0.016, 1000, 1.0);
    for (let i = 0; i < 60; i++) {
      frame = analyzer.processBins(silent, 0.016, 1000 + i * 16, 1.0);
    }
    expect(Number.isFinite(frame.sub)).toBe(true);
    expect(Number.isFinite(frame.mid)).toBe(true);
    expect(Number.isFinite(frame.high)).toBe(true);
    expect(Number.isFinite(frame.energy)).toBe(true);
    expect(frame.energy).toBeLessThan(0.01);
  });

  it('auto-gains both quiet and loud signals into balanced [0, 1] visual range', () => {
    const quietAnalyzer = new AudioAnalyzer();
    const quietBins = new Uint8Array(128).fill(22);
    let quietFrame = quietAnalyzer.processBins(quietBins, 0.05, 1000, 1.0);
    for (let i = 0; i < 40; i++) {
      quietFrame = quietAnalyzer.processBins(quietBins, 0.05, 1000 + i * 50, 1.0);
    }

    const loudAnalyzer = new AudioAnalyzer();
    const loudBins = new Uint8Array(128).fill(245);
    let loudFrame = loudAnalyzer.processBins(loudBins, 0.05, 1000, 1.0);
    for (let i = 0; i < 40; i++) {
      loudFrame = loudAnalyzer.processBins(loudBins, 0.05, 1000 + i * 50, 1.0);
    }

    expect(quietFrame.energy).toBeGreaterThan(0.25);
    expect(quietFrame.energy).toBeLessThanOrEqual(1);
    expect(loudFrame.energy).toBeGreaterThan(0.45);
    expect(loudFrame.energy).toBeLessThanOrEqual(1);
  });

  it('detects a sudden bass drop/surge and decays it smoothly', () => {
    const analyzer = new AudioAnalyzer();
    const calm = new Uint8Array(128).fill(18);
    for (let i = 0; i < 30; i++) {
      analyzer.processBins(calm, 0.03, 1000 + i * 30, 1.0);
    }

    const drop = new Uint8Array(128).fill(40);
    for (let i = 0; i < 12; i++) drop[i] = 235;
    const hit = analyzer.processBins(drop, 0.03, 2000, 1.0);
    expect(hit.surge).toBeGreaterThan(0.35);

    // Smoothly decays over subsequent calm frames
    let later = hit;
    for (let i = 0; i < 50; i++) {
      later = analyzer.processBins(calm, 0.03, 2030 + i * 30, 1.0);
    }
    expect(later.surge).toBeLessThan(0.08);
  });

  it('calculates BPM from tapBeat intervals and resets after a >2.5s pause', () => {
    const analyzer = new AudioAnalyzer();
    // 120 BPM = 500ms interval
    analyzer.tapBeat(1000);
    analyzer.tapBeat(1500);
    analyzer.tapBeat(2000);
    const bpm120 = analyzer.tapBeat(2500);
    expect(bpm120).toBeCloseTo(120, 0);

    // Pause > 2.5s, then tap at 90 BPM (~666.7ms)
    analyzer.tapBeat(6000);
    const bpm90 = analyzer.tapBeat(6667);
    expect(bpm90).toBeCloseTo(90, 0);
  });

  it('separates true bass (60-150Hz) from treble (3-6kHz) accurately on 1024-bin 48kHz FFTs', () => {
    const bassAnalyzer = new AudioAnalyzer();
    const bassOnly = new Uint8Array(1024);
    // At 48kHz / 2048 FFT = 23.4375 Hz/bin -> bins 2..7 are ~47..164 Hz
    for (let i = 2; i <= 7; i++) bassOnly[i] = 210;
    let bassFrame = bassAnalyzer.processBins(bassOnly, 0.03, 1000, 1.0, 48000);
    for (let i = 0; i < 15; i++) {
      bassFrame = bassAnalyzer.processBins(bassOnly, 0.03, 1030 + i * 30, 1.0, 48000);
    }
    expect(bassFrame.sub).toBeGreaterThan(0.5);
    expect(bassFrame.high).toBeLessThan(0.1);

    const highAnalyzer = new AudioAnalyzer();
    const highOnly = new Uint8Array(1024);
    // Bins 130..250 are ~3.0..5.8 kHz (typical room mic treble range, well below 10kHz rolloff)
    for (let i = 130; i <= 250; i++) highOnly[i] = 190;
    let highFrame = highAnalyzer.processBins(highOnly, 0.03, 1000, 1.0, 48000);
    for (let i = 0; i < 15; i++) {
      highFrame = highAnalyzer.processBins(highOnly, 0.03, 1030 + i * 30, 1.0, 48000);
    }
    expect(highFrame.high).toBeGreaterThan(0.45);
    expect(highFrame.sub).toBeLessThan(0.1);
  });

  it('punches strongly on room-mic beats above steady background hum instead of flattening to constant DC', () => {
    const analyzer = new AudioAnalyzer();
    // Simulate steady room AC/speaker floor across low/mid bins (~45/255)
    const roomFloor = new Uint8Array(1024);
    for (let i = 1; i < 180; i++) roomFloor[i] = 45;

    let resting = analyzer.processBins(roomFloor, 0.04, 1000, 1.0, 48000);
    for (let i = 0; i < 60; i++) {
      resting = analyzer.processBins(roomFloor, 0.04, 1040 + i * 40, 1.0, 48000);
    }

    // Now a room kick drum hits (bass bins rise from 45 to 165 for ~120ms = 3 frames)
    const kickHit = new Uint8Array(roomFloor);
    for (let i = 2; i <= 9; i++) kickHit[i] = 165;
    let hitFrame = analyzer.processBins(kickHit, 0.04, 3500, 1.0, 48000);
    hitFrame = analyzer.processBins(kickHit, 0.04, 3540, 1.0, 48000);
    hitFrame = analyzer.processBins(kickHit, 0.04, 3580, 1.0, 48000);

    // Beat must produce unmistakable visual contrast & surge above the steady room floor
    expect(hitFrame.sub - resting.sub).toBeGreaterThan(0.28);
    expect(hitFrame.surge).toBeGreaterThan(0.3);
  });

  it('smooths rapid frame-to-frame room-mic jitter into fluid liquid motion (no jumpy frame snaps)', () => {
    const analyzer = new AudioAnalyzer();
    const quiet = new Uint8Array(1024).fill(6);
    const loudSpike = new Uint8Array(1024).fill(6);
    for (let i = 2; i <= 9; i++) loudSpike[i] = 245;

    // Warm up on quiet room
    for (let i = 0; i < 20; i++) {
      analyzer.processBins(quiet, 0.016, 1000 + i * 16, 1.0, 48000);
    }

    // Feed alternating harsh jitter spikes every 16ms frame
    let prevSub = analyzer.processBins(quiet, 0.016, 1500, 1.0, 48000).sub;
    let maxFrameDelta = 0;
    for (let i = 1; i <= 20; i++) {
      const bins = i % 2 === 0 ? quiet : loudSpike;
      const f = analyzer.processBins(bins, 0.016, 1500 + i * 16, 1.0, 48000);
      maxFrameDelta = Math.max(maxFrameDelta, Math.abs(f.sub - prevSub));
      prevSub = f.sub;
    }

    // Dual-stage liquid smoothing guarantees zero harsh single-frame snaps (< 0.09 per 16ms frame)
    expect(maxFrameDelta).toBeLessThan(0.09);
  });

  it('syncs BPM cleanly when setBpm is called', () => {
    const analyzer = new AudioAnalyzer();
    analyzer.setBpm(114);
    expect(analyzer.getBpm()).toBe(114);
  });
});
