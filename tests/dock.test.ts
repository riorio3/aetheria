import { beforeEach, describe, expect, it } from 'vitest';
import { AudioManager } from '../src/audio/audioManager';
import { AetheriaStore } from '../src/core/state';
import { LiquidGlassDock } from '../src/ui/dock';

describe('LiquidGlassDock interaction integrity', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    window.localStorage.clear();
    root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);
  });

  it('preserves the Blend slider DOM node during continuous drag input events', () => {
    const store = new AetheriaStore();
    const audio = new AudioManager();
    const dock = new LiquidGlassDock(root, store, audio, {
      onCaptureSnapshot: () => {},
      onToggleFullscreen: () => {},
    });

    dock.toggleTray('worlds');
    const slider = root.querySelector<HTMLInputElement>('.blend-slider')!;
    expect(slider).toBeTruthy();

    slider.value = '0.68';
    slider.dispatchEvent(new Event('input', { bubbles: true }));

    // Slider must remain attached (not destroyed/replaced by innerHTML rewrite!)
    expect(slider.isConnected).toBe(true);
    expect(root.querySelector('.blend-slider')).toBe(slider);
    expect(store.getState().blend).toBeCloseTo(0.68, 2);
  });

  it('preserves the 2D Feel XY pad DOM node across pointerdown and pointermove drags', () => {
    const store = new AetheriaStore();
    const audio = new AudioManager();
    const dock = new LiquidGlassDock(root, store, audio, {
      onCaptureSnapshot: () => {},
      onToggleFullscreen: () => {},
    });

    dock.toggleTray('feel');
    const pad = root.querySelector<HTMLElement>('.feel-pad')!;
    expect(pad).toBeTruthy();

    pad.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    pad.setPointerCapture = () => {};

    pad.dispatchEvent(new MouseEvent('pointerdown', { clientX: 50, clientY: 50, bubbles: true }));
    expect(pad.isConnected).toBe(true);

    // Move across pad: must still be dragging the SAME DOM node and update Feel continuously
    pad.dispatchEvent(new MouseEvent('pointermove', { clientX: 160, clientY: 20, bubbles: true }));
    expect(store.getState().feelX).toBeCloseTo(0.8, 2);
    expect(store.getState().feelY).toBeCloseTo(0.8, 2);
  });

  it('escapes HTML special characters in track names and keeps unsupported Tab source clickable for inline guidance', () => {
    const store = new AetheriaStore();
    const audio = new AudioManager();
    const dock = new LiquidGlassDock(root, store, audio, {
      onCaptureSnapshot: () => {},
      onToggleFullscreen: () => {},
    });

    dock.toggleTray('sound');
    // Tab button must not have hard disabled attribute so Safari/mobile users can tap for the inline hint
    const tabBtn = root.querySelector<HTMLButtonElement>('[data-source="tab"]')!;
    expect(tabBtn.disabled).toBe(false);

    // Simulate malicious track filename rendered in Track mode
    (audio as unknown as { update: (p: Record<string, unknown>) => void }).update({
      source: 'file',
      playing: true,
      trackName: '<img src=x onerror=alert(1)> Sunset',
      duration: 120,
      currentTime: 10,
    });
    expect(root.querySelector('.track-name img')).toBeNull();
    expect(root.querySelector('.track-name')?.textContent).toBe('<img src=x onerror=alert(1)> Sunset');

    // Toggling playing -> false in Track mode must update the Play/Pause icon (not get stuck in early return!)
    (audio as unknown as { update: (p: Record<string, unknown>) => void }).update({
      playing: false,
    });
    expect(root.querySelector('.tray-meta')?.textContent).toBe('Auto-pulse ready');

    // Simplified Sound tray omits redundant mini spectrum meter and Tap BPM pill
    expect(root.querySelector('#spectrum-canvas')).toBeNull();
    expect(root.querySelector('[data-tap-beat]')).toBeNull();
  });
});
