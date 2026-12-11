import './ui/liquidGlass.css';
import { AudioManager } from './audio/audioManager';
import { PointerField } from './core/pointerField';
import { AetheriaStore } from './core/state';
import { AetheriaRenderer } from './gl/renderer';
import { LiquidGlassDock } from './ui/dock';

function showWebGLFallback(uiRoot: HTMLElement): void {
  uiRoot.innerHTML = `
    <div class="webgl-fallback">
      <div class="webgl-fallback-card lg-surface">
        <h1>AETHERIA</h1>
        <p>Your browser does not have WebGL2 enabled, which AETHERIA uses for real-time visuals. Try enabling hardware acceleration or opening this page in a modern Chromium, Safari, or Firefox browser.</p>
      </div>
    </div>
  `;
}

function bootstrap(): void {
  const canvas = document.getElementById('aetheria-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('aetheria-ui') as HTMLElement | null;
  if (!canvas || !uiRoot) return;

  let renderer: AetheriaRenderer;
  try {
    renderer = new AetheriaRenderer(canvas);
  } catch (err) {
    console.error('AETHERIA WebGL2 initialization failed:', err);
    showWebGLFallback(uiRoot);
    return;
  }

  const store = new AetheriaStore();
  const audio = new AudioManager();
  const pointer = new PointerField();

  const dock = new LiquidGlassDock(uiRoot, store, audio, {
    onCaptureSnapshot: () => {
      try {
        const dataUrl = renderer.capturePng();
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `aetheria-${Date.now()}.png`;
        link.click();
        dock.showToast('Saved PNG artwork');
      } catch {
        dock.showToast('Unable to save snapshot');
      }
    },
    onToggleFullscreen: () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {
          dock.showToast('Fullscreen unavailable here');
        });
      } else {
        void document.exitFullscreen?.();
      }
    },
  });

  // Direct Interactive Canvas Play (strictly gated by Touch Play & scoped to canvas)
  const normPoint = (e: PointerEvent): [number, number] => [
    e.clientX / Math.max(1, window.innerWidth),
    e.clientY / Math.max(1, window.innerHeight),
  ];

  canvas.addEventListener('pointermove', (e) => {
    if (!store.getState().touchPlay) return;
    const [nx, ny] = normPoint(e);
    pointer.onMove(nx, ny);
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!store.getState().touchPlay) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture errors
    }
    const [nx, ny] = normPoint(e);
    pointer.onDown(nx, ny, performance.now());
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!store.getState().touchPlay) return;
    const [nx, ny] = normPoint(e);
    pointer.onUp(nx, ny, performance.now());
  });

  canvas.addEventListener('pointercancel', () => pointer.onCancel());
  canvas.addEventListener('lostpointercapture', () => pointer.onCancel());
  window.addEventListener('blur', () => pointer.onCancel());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pointer.onCancel();
  });

  // Quiet keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    const key = e.key.toLowerCase();
    if (e.code === 'Space') {
      e.preventDefault();
      store.morphNextWorld();
      dock.wakeUi(true);
      dock.showToast('Morphing into contrasting world blend');
    } else if (key === 'r') {
      store.surpriseBlend();
      dock.wakeUi(true);
      dock.showToast('Surprise dual-world blend');
    } else if (key === 'm') {
      audio.togglePrimaryPlayback();
      dock.wakeUi();
    } else if (key === 't') {
      const bpm = audio.tapBeat();
      dock.wakeUi();
      dock.showToast(`Beat synced · ${bpm} BPM`);
    } else if (key === 'h') {
      dock.toggleHidden();
    } else if (key === 'f') {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.();
      }
    } else if (key === 's') {
      e.preventDefault();
      const dataUrl = renderer.capturePng();
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `aetheria-${Date.now()}.png`;
      link.click();
      dock.showToast('Saved PNG artwork');
    } else if (key === 'escape') {
      dock.toggleTray(null);
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // Silky 60-120fps main loop
  let lastFrameMs = performance.now();
  const loop = (nowMs: number) => {
    const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const params = store.tick(dt, nowMs);
    const audioFrame = audio.sample(dt, nowMs);
    const pointerFrame = pointer.tick(dt, nowMs, store.getState().touchPlay);

    renderer.render(params, audioFrame, pointerFrame, dt);
    dock.tickVisuals(params.accentHex, audioFrame, nowMs);

    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}

bootstrap();
