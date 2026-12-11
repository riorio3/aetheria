import type { SynthMood } from '../audio/ambientSynth';
import type { AudioFrame } from '../audio/analyzer';
import type { AudioManager, AudioSourceKind, AudioStatus } from '../audio/audioManager';
import { MOOD_PALETTES } from '../core/palettes';
import type { AetheriaState, AetheriaStore, OpticalLens } from '../core/state';
import { WORLD_CATEGORIES, WORLDS, getWorldById, type WorldCategory } from '../core/worlds';
import { ICONS, worldMotifSvg } from './icons';

type TrayId = 'worlds' | 'moods' | 'feel' | 'sound' | 'help' | null;

export interface DockCallbacks {
  onCaptureSnapshot: () => void;
  onToggleFullscreen: () => void;
}

const INITIAL_GRACE_MS = 14_000;
const IDLE_TIMEOUT_MS = 6_000;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class LiquidGlassDock {
  private root: HTMLElement;
  private store: AetheriaStore;
  private audio: AudioManager;
  private callbacks: DockCallbacks;

  private activeTray: TrayId = null;
  private uiHidden = false;
  private bootTimeMs = performance.now();
  private lastActivityMs = performance.now();
  private hasInteracted = false;
  private hoveringUi = false;
  private toastTimer: number | null = null;

  // Live DOM references updated smoothly without tearing down drag gestures
  private brandReadoutEl!: HTMLElement;
  private dockEl!: HTMLElement;
  private trayEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private dropOverlayEl!: HTMLElement;
  private fileInputEl!: HTMLInputElement;
  private soundBtnEl!: HTMLButtonElement;
  private soundHaloEl!: HTMLElement;
  private dockButtons = new Map<Exclude<TrayId, null>, HTMLButtonElement>();

  // Sub-element caches for current tray (enables zero-jank in-place updates during continuous drag)
  private worldCategoryFilter: 'all' | WorldCategory = 'all';
  private feelPadEl: HTMLElement | null = null;
  private feelDragging = false;
  private lastSavedVibesKey = '';
  private blendSliderEl: HTMLInputElement | null = null;
  private blendPctEl: HTMLElement | null = null;
  private slotAEl: HTMLButtonElement | null = null;
  private slotBEl: HTMLButtonElement | null = null;
  private slotANameEl: HTMLElement | null = null;
  private slotBNameEl: HTMLElement | null = null;
  private hueSliderEl: HTMLInputElement | null = null;
  private hueDegEl: HTMLElement | null = null;
  private trackFillEl: HTMLElement | null = null;
  private trackCurrEl: HTMLElement | null = null;
  private trackDurEl: HTMLElement | null = null;
  private lastSoundStructureKey = '';

  // Memoized visual sync values to avoid redundant root CSS recalcs & DOM writes every rAF frame
  private lastAccentHex = '';
  private lastAccentR = -999;
  private lastAccentG = -999;
  private lastAccentB = -999;
  private lastBrandReadout = '';
  private lastBlendStr = '';
  private lastSlotAName = '';
  private lastSlotBName = '';
  private lastFeelXStr = '';
  private lastFeelYStr = '';
  private lastIdleState = false;

  private fullscreenSupported =
    typeof document !== 'undefined' && Boolean(document.documentElement.requestFullscreen);

  constructor(
    root: HTMLElement,
    store: AetheriaStore,
    audio: AudioManager,
    callbacks: DockCallbacks
  ) {
    this.root = root;
    this.store = store;
    this.audio = audio;
    this.callbacks = callbacks;

    this.buildShell();
    this.bindGlobalEvents();

    this.store.subscribe(() => this.syncFromStore());
    this.audio.subscribe((status) => this.syncFromAudio(status));
    this.syncFromStore();
    this.syncFromAudio(this.audio.getStatus());
  }

  private buildShell(): void {
    this.root.innerHTML = '';

    // 1. Top-left whisper brand pill
    const brand = document.createElement('div');
    brand.className = 'brand-whisper lg-surface';
    brand.innerHTML = `
      <span class="brand-droplet"></span>
      <span class="brand-title">AETHERIA</span>
      <span class="brand-sep"></span>
      <span class="brand-world-readout"></span>
    `;
    this.brandReadoutEl = brand.querySelector('.brand-world-readout') as HTMLElement;
    this.root.appendChild(brand);

    // 2. Top-right subtle toast
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'aetheria-toast lg-surface';
    this.root.appendChild(this.toastEl);

    // 3. Idle breathing glass droplet
    const idleBtn = document.createElement('button');
    idleBtn.type = 'button';
    idleBtn.className = 'idle-droplet';
    idleBtn.title = 'Show AETHERIA controls';
    idleBtn.setAttribute('aria-label', 'Show AETHERIA controls');
    idleBtn.addEventListener('click', () => this.wakeUi(true));
    this.root.appendChild(idleBtn);

    // 4. Bottom dock anchor + pop-up tray + floating Liquid Glass Orb Dock
    const anchor = document.createElement('div');
    anchor.className = 'dock-anchor';

    this.trayEl = document.createElement('div');
    this.trayEl.className = 'tray-panel lg-surface';
    this.trayEl.addEventListener('pointerenter', () => {
      this.hoveringUi = true;
      this.wakeUi(true);
    });
    this.trayEl.addEventListener('pointerleave', () => {
      this.hoveringUi = false;
      this.wakeUi(true);
    });
    anchor.appendChild(this.trayEl);

    this.dockEl = document.createElement('nav');
    this.dockEl.className = 'orb-dock lg-surface';
    this.dockEl.setAttribute('aria-label', 'AETHERIA controls');
    this.dockEl.addEventListener('pointerenter', () => {
      this.hoveringUi = true;
      this.wakeUi(true);
    });
    this.dockEl.addEventListener('pointerleave', () => {
      this.hoveringUi = false;
      this.wakeUi(true);
    });

    const addTrayBtn = (id: Exclude<TrayId, null>, label: string, iconHtml: string, extraClass = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dock-btn ${extraClass}`.trim();
      btn.innerHTML = `${iconHtml}<span class="dock-label">${label}</span>`;
      btn.addEventListener('click', () => {
        this.wakeUi(true);
        this.toggleTray(id);
      });
      this.dockButtons.set(id, btn);
      this.dockEl.appendChild(btn);
      return btn;
    };

    addTrayBtn('worlds', 'Worlds', ICONS.worlds);
    addTrayBtn('moods', 'Moods', `<span class="dock-mood-dot"></span>`);
    addTrayBtn('feel', 'Feel', ICONS.feel);
    this.soundBtnEl = addTrayBtn(
      'sound',
      'Sound',
      `<span class="dock-sound-wrap">${ICONS.sound}<span class="sound-halo"></span></span>`
    );
    this.soundHaloEl = this.soundBtnEl.querySelector('.sound-halo') as HTMLElement;

    const divider = document.createElement('span');
    divider.className = 'dock-divider';
    this.dockEl.appendChild(divider);

    const shotBtn = document.createElement('button');
    shotBtn.type = 'button';
    shotBtn.className = 'dock-btn dock-icon-btn';
    shotBtn.title = 'Save PNG snapshot (S)';
    shotBtn.setAttribute('aria-label', 'Save PNG snapshot');
    shotBtn.innerHTML = ICONS.camera;
    shotBtn.addEventListener('click', () => {
      this.wakeUi(true);
      this.callbacks.onCaptureSnapshot();
    });
    this.dockEl.appendChild(shotBtn);

    if (this.fullscreenSupported) {
      const fsBtn = document.createElement('button');
      fsBtn.type = 'button';
      fsBtn.className = 'dock-btn dock-icon-btn';
      fsBtn.title = 'Toggle fullscreen (F)';
      fsBtn.setAttribute('aria-label', 'Toggle fullscreen');
      fsBtn.innerHTML = ICONS.fullscreen;
      fsBtn.addEventListener('click', () => {
        this.wakeUi(true);
        this.callbacks.onToggleFullscreen();
      });
      this.dockEl.appendChild(fsBtn);
    }

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'dock-btn dock-icon-btn';
    helpBtn.title = 'Shortcuts & gestures';
    helpBtn.setAttribute('aria-label', 'Shortcuts and gestures');
    helpBtn.innerHTML = ICONS.help;
    helpBtn.addEventListener('click', () => {
      this.wakeUi(true);
      this.toggleTray('help');
    });
    this.dockButtons.set('help', helpBtn);
    this.dockEl.appendChild(helpBtn);

    anchor.appendChild(this.dockEl);
    this.root.appendChild(anchor);

    // 5. Hidden audio file picker + full-screen Liquid Glass drop overlay
    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.accept = 'audio/*,.mp3,.wav,.ogg,.m4a,.flac';
    this.fileInputEl.style.display = 'none';
    this.fileInputEl.addEventListener('change', () => {
      const file = this.fileInputEl.files?.[0];
      if (file) {
        void this.audio.loadAudioFile(file);
        this.showToast(`Loaded "${file.name.replace(/\.[^/.]+$/, '')}"`);
      }
      this.fileInputEl.value = '';
    });
    this.root.appendChild(this.fileInputEl);

    this.dropOverlayEl = document.createElement('div');
    this.dropOverlayEl.className = 'drop-overlay';
    this.dropOverlayEl.innerHTML = `
      <div class="drop-overlay-title">Drop audio to visualize</div>
      <div class="drop-overlay-sub">MP3, WAV, OGG, M4A, or FLAC — stays 100% local in your browser</div>
    `;
    this.root.appendChild(this.dropOverlayEl);
  }

  private bindGlobalEvents(): void {
    // Wake idle UI on pointer movement or click
    window.addEventListener('pointermove', () => this.wakeUi(true), { passive: true });
    window.addEventListener('pointerdown', (e) => {
      this.wakeUi(true);
      // Clicking directly on the artwork closes any open tray so the canvas stays unobstructed
      if (
        this.activeTray !== null &&
        e.target instanceof HTMLElement &&
        !this.trayEl.contains(e.target) &&
        !this.dockEl.contains(e.target)
      ) {
        this.toggleTray(null);
      }
    });

    // Drag & drop audio anywhere onto the window
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragDepth++;
        this.dropOverlayEl.classList.add('visible');
      }
    });
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        this.dropOverlayEl.classList.remove('visible');
      }
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      this.dropOverlayEl.classList.remove('visible');
      const file = e.dataTransfer?.files?.[0];
      if (file && (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name))) {
        void this.audio.loadAudioFile(file);
        this.toggleTray('sound');
        this.showToast(`Playing "${file.name.replace(/\.[^/.]+$/, '')}"`);
      }
    });
  }

  wakeUi(markInteracted = false): void {
    this.lastActivityMs = performance.now();
    if (markInteracted) this.hasInteracted = true;
    this.root.classList.remove('ui-idle');
  }

  toggleHidden(): void {
    this.uiHidden = !this.uiHidden;
    this.root.classList.toggle('ui-hidden', this.uiHidden);
    if (this.uiHidden) {
      this.toggleTray(null);
    } else {
      this.wakeUi(true);
    }
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 3200);
  }

  toggleTray(next: TrayId): void {
    this.wakeUi(true);
    this.activeTray = this.activeTray === next ? null : next;
    for (const [id, btn] of this.dockButtons) {
      btn.classList.toggle('active', id === this.activeTray);
    }
    if (!this.activeTray) {
      this.trayEl.classList.remove('open');
      this.clearTrayRefs();
      return;
    }
    this.renderTrayContent();
    this.trayEl.classList.add('open');
  }

  private clearTrayRefs(): void {
    this.feelPadEl = null;
    this.feelDragging = false;
    this.lastSavedVibesKey = '';
    this.blendSliderEl = null;
    this.blendPctEl = null;
    this.slotAEl = null;
    this.slotBEl = null;
    this.slotANameEl = null;
    this.slotBNameEl = null;
    this.hueSliderEl = null;
    this.hueDegEl = null;
    this.trackFillEl = null;
    this.trackCurrEl = null;
    this.trackDurEl = null;
    this.lastSoundStructureKey = '';
    this.lastBlendStr = '';
    this.lastSlotAName = '';
    this.lastSlotBName = '';
    this.lastFeelXStr = '';
    this.lastFeelYStr = '';
  }

  private renderTrayContent(): void {
    this.clearTrayRefs();
    const state = this.store.getState();

    if (this.activeTray === 'worlds') {
      this.renderWorldsTray(state);
    } else if (this.activeTray === 'moods') {
      this.renderMoodsTray(state);
    } else if (this.activeTray === 'feel') {
      this.renderFeelTray(state);
    } else if (this.activeTray === 'sound') {
      this.renderSoundTray(this.audio.getStatus());
    } else if (this.activeTray === 'help') {
      this.renderHelpTray();
    }
  }

  private renderWorldsTray(state: Readonly<AetheriaState>): void {
    const worldA = getWorldById(state.worldA);
    const worldB = getWorldById(state.worldB);
    const visibleWorlds =
      this.worldCategoryFilter === 'all'
        ? WORLDS
        : WORLDS.filter((w) => w.category === this.worldCategoryFilter);

    this.trayEl.innerHTML = `
      <div class="tray-header">
        <span class="tray-title">Dual-World Blender · 16 Worlds</span>
        <button type="button" class="glass-pill surprise-btn" data-surprise title="Surprise contrasting blend (R)">
          ${ICONS.sparkle}<span>Surprise</span>
        </button>
      </div>
      <div class="blend-deck">
        <button type="button" class="slot-pill slot-pill-a ${state.activeSlot === 'A' ? 'selected' : ''}" data-slot="A">
          <span class="slot-tag">A</span>
          <span class="slot-name">${worldA.name}</span>
        </button>
        <div class="blend-rail-wrap">
          <span class="blend-pct"></span>
          <input type="range" class="lg-slider blend-slider" min="0" max="1" step="0.005" value="${state.blend}" aria-label="Blend between World A and World B" />
        </div>
        <button type="button" class="slot-pill slot-pill-b ${state.activeSlot === 'B' ? 'selected' : ''}" data-slot="B">
          <span class="slot-tag">B</span>
          <span class="slot-name">${worldB.name}</span>
        </button>
      </div>
      <div class="world-cats">
        ${WORLD_CATEGORIES.map((cat) => {
          const isSelected = this.worldCategoryFilter === cat.id;
          const hasActive =
            cat.id !== 'all' && (worldA.category === cat.id || worldB.category === cat.id);
          return `
            <button type="button" class="glass-pill cat-pill ${isSelected ? 'active' : ''} ${hasActive ? 'has-active' : ''}" data-cat="${cat.id}">
              <span class="cat-dot"></span><span>${cat.label}</span>
            </button>
          `;
        }).join('')}
      </div>
      <div class="worlds-grid ${this.worldCategoryFilter === 'all' ? 'all-mode' : ''}">
        ${visibleWorlds
          .map((w) => {
            const bg = `radial-gradient(circle at 26% 24%, ${w.swatchColors[1]}88 0%, ${w.swatchColors[2]}55 48%, ${w.swatchColors[0]} 100%)`;
            return `
            <button type="button" class="world-card" data-world="${w.id}" style="background:${bg}">
              <div class="world-card-badges"></div>
              <div class="world-card-motif">${worldMotifSvg(w.motif)}</div>
              <span class="world-card-label">${w.name}</span>
            </button>
          `;
          })
          .join('')}
      </div>
    `;

    this.blendSliderEl = this.trayEl.querySelector('.blend-slider');
    this.blendPctEl = this.trayEl.querySelector('.blend-pct');
    this.slotAEl = this.trayEl.querySelector('.slot-pill-a');
    this.slotBEl = this.trayEl.querySelector('.slot-pill-b');
    this.slotANameEl = this.trayEl.querySelector('.slot-pill-a .slot-name');
    this.slotBNameEl = this.trayEl.querySelector('.slot-pill-b .slot-name');

    this.patchWorldsTray(state);

    this.trayEl.querySelector<HTMLButtonElement>('[data-surprise]')?.addEventListener('click', () => {
      this.store.surpriseBlend();
      const s = this.store.getState();
      this.showToast(`${getWorldById(s.worldA).name} × ${getWorldById(s.worldB).name}`);
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextCat = btn.dataset.cat as 'all' | WorldCategory;
        if (nextCat && nextCat !== this.worldCategoryFilter) {
          this.worldCategoryFilter = nextCat;
          this.renderWorldsTray(this.store.getState());
        }
      });
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.slot === 'B' ? 'B' : 'A';
        this.store.setActiveSlot(slot);
      });
    });

    this.blendSliderEl?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.store.setBlend(val);
      this.updateBlendReadout(val);
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-world]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.world;
        if (id) {
          this.store.selectWorld(id);
        }
      });
    });
  }

  private patchWorldsTray(state: Readonly<AetheriaState>): void {
    const worldA = getWorldById(state.worldA);
    const worldB = getWorldById(state.worldB);

    this.slotAEl?.classList.toggle('selected', state.activeSlot === 'A');
    this.slotBEl?.classList.toggle('selected', state.activeSlot === 'B');
    if (this.slotANameEl) this.slotANameEl.textContent = worldA.name;
    if (this.slotBNameEl) this.slotBNameEl.textContent = worldB.name;

    if (this.blendSliderEl && document.activeElement !== this.blendSliderEl) {
      this.blendSliderEl.value = state.blend.toFixed(3);
    }
    this.updateBlendReadout(state.blend);

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      const cat = btn.dataset.cat;
      const hasActive = cat !== 'all' && (worldA.category === cat || worldB.category === cat);
      btn.classList.toggle('has-active', hasActive);
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-world]').forEach((card) => {
      const id = card.dataset.world;
      const isA = id === state.worldA;
      const isB = id === state.worldB;
      card.classList.toggle('is-a', isA);
      card.classList.toggle('is-b', isB);
      const badges = card.querySelector('.world-card-badges');
      if (badges) {
        badges.innerHTML = `${isA ? '<span class="world-badge">A</span>' : ''}${isB ? '<span class="world-badge">B</span>' : ''}`;
      }
    });
  }

  private renderMoodsTray(state: Readonly<AetheriaState>): void {
    this.trayEl.innerHTML = `
      <div class="tray-header">
        <span class="tray-title">Color Moods</span>
        <span class="tray-meta">Perceptual liquid palettes</span>
      </div>
      <div class="moods-grid">
        ${MOOD_PALETTES.map(
          (m) => `
          <button type="button" class="mood-orb-btn" data-mood="${m.id}">
            <span class="mood-orb-sphere" style="background:${m.orbGradient}"></span>
            <span>${m.name}</span>
          </button>
        `
        ).join('')}
      </div>
      <div class="mood-footer-row">
        <div class="hue-control">
          <div class="mini-label">
            <span>Hue Drift</span>
            <span class="hue-deg"></span>
          </div>
          <input type="range" class="lg-slider hue-slider" min="0" max="1" step="0.005" value="${state.hueDrift}" aria-label="Hue drift" />
        </div>
        <button type="button" class="glass-pill" data-automood>
          <span class="pill-dot"></span>Auto-Color
        </button>
      </div>
    `;

    this.hueSliderEl = this.trayEl.querySelector('.hue-slider');
    this.hueDegEl = this.trayEl.querySelector('.hue-deg');
    this.patchMoodsTray(state);

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.mood) this.store.setMood(btn.dataset.mood);
      });
    });

    this.hueSliderEl?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.store.setHueDrift(val);
      if (this.hueDegEl) this.hueDegEl.textContent = `${Math.round(val * 360)}°`;
    });

    this.trayEl.querySelector<HTMLButtonElement>('[data-automood]')?.addEventListener('click', () => {
      this.store.setAutoMood(!this.store.getState().autoMood);
    });
  }

  private patchMoodsTray(state: Readonly<AetheriaState>): void {
    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mood === state.moodId);
    });
    if (this.hueSliderEl && document.activeElement !== this.hueSliderEl) {
      this.hueSliderEl.value = state.hueDrift.toFixed(3);
    }
    if (this.hueDegEl) {
      this.hueDegEl.textContent = `${Math.round(state.hueDrift * 360)}°`;
    }
    this.trayEl.querySelector<HTMLButtonElement>('[data-automood]')?.classList.toggle('active', state.autoMood);
  }

  private renderFeelTray(state: Readonly<AetheriaState>): void {
    const px = `${(state.feelX * 100).toFixed(1)}%`;
    const py = `${((1 - state.feelY) * 100).toFixed(1)}%`;

    this.trayEl.innerHTML = `
      <div class="tray-header">
        <span class="tray-title">Sculpt Feel</span>
        <span class="tray-meta">Glide the orb anywhere</span>
      </div>
      <div class="feel-pad" style="--pad-x:${px};--pad-y:${py}" role="slider" aria-label="Feel intensity and flow pad">
        <div class="feel-grid-lines"></div>
        <span class="feel-axis-label feel-axis-top">Hypnotic</span>
        <span class="feel-axis-label feel-axis-bottom">Slow</span>
        <span class="feel-axis-label feel-axis-left">Calm</span>
        <span class="feel-axis-label feel-axis-right">Intense</span>
        <div class="feel-orb"></div>
      </div>
      <div class="pills-row">
        <button type="button" class="glass-pill" data-toggle="autoEvolve">
          <span class="pill-dot"></span>Auto-Evolve
        </button>
        <button type="button" class="glass-pill" data-toggle="touchPlay">
          <span class="pill-dot"></span>Touch Play
        </button>
      </div>
      <div class="lens-row">
        <span class="tray-title">Lens</span>
        <div class="lens-bar" role="radiogroup" aria-label="Optical symmetry lens">
          <button type="button" class="lens-seg" data-lens="none">Off</button>
          <button type="button" class="lens-seg" data-lens="kaleido">Kaleido</button>
          <button type="button" class="lens-seg" data-lens="hex">Hex Tile</button>
          <button type="button" class="lens-seg" data-lens="prism">Prism</button>
        </div>
      </div>
      <div class="vibes-row">
        <span class="tray-title">Saved Vibes</span>
        <div class="vibes-slots"></div>
      </div>
    `;

    this.feelPadEl = this.trayEl.querySelector('.feel-pad');
    this.lastSavedVibesKey = '';
    this.patchFeelTray(state);

    if (this.feelPadEl) {
      const pad = this.feelPadEl;
      const updateFromEvent = (e: PointerEvent) => {
        const rect = pad.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
        pad.style.setProperty('--pad-x', `${(nx * 100).toFixed(1)}%`);
        pad.style.setProperty('--pad-y', `${((1 - ny) * 100).toFixed(1)}%`);
        this.store.setFeel(nx, ny);
      };

      pad.addEventListener('pointerdown', (e) => {
        this.feelDragging = true;
        try {
          pad.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic/jsdom pointer events may not supply an active pointerId
        }
        updateFromEvent(e);
      });
      pad.addEventListener('pointermove', (e) => {
        if (this.feelDragging) updateFromEvent(e);
      });
      const stopDrag = () => {
        this.feelDragging = false;
      };
      pad.addEventListener('pointerup', stopDrag);
      pad.addEventListener('pointercancel', stopDrag);
      pad.addEventListener('lostpointercapture', stopDrag);
    }

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle;
        const s = this.store.getState();
        if (key === 'autoEvolve') this.store.setAutoEvolve(!s.autoEvolve);
        if (key === 'touchPlay') this.store.setTouchPlay(!s.touchPlay);
      });
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-lens]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lens = btn.dataset.lens as OpticalLens;
        if (lens) this.store.setLens(lens);
      });
    });
  }

  private patchFeelTray(state: Readonly<AetheriaState>): void {
    if (this.feelPadEl && !this.feelDragging) {
      this.feelPadEl.style.setProperty('--pad-x', `${(state.feelX * 100).toFixed(1)}%`);
      this.feelPadEl.style.setProperty('--pad-y', `${((1 - state.feelY) * 100).toFixed(1)}%`);
    }

    this.trayEl.querySelector<HTMLButtonElement>('[data-toggle="autoEvolve"]')?.classList.toggle('active', state.autoEvolve);
    this.trayEl.querySelector<HTMLButtonElement>('[data-toggle="touchPlay"]')?.classList.toggle('active', state.touchPlay);
    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-lens]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lens === state.lens);
    });

    const vibesKey = JSON.stringify(state.savedVibes);
    if (vibesKey === this.lastSavedVibesKey) return;
    this.lastSavedVibesKey = vibesKey;

    const slotsEl = this.trayEl.querySelector('.vibes-slots');
    if (!slotsEl) return;

    slotsEl.innerHTML = state.savedVibes
      .map((vibe, idx) => {
        if (!vibe) {
          return `<button type="button" class="vibe-slot" data-vibe="${idx}" title="Save current look to slot ${idx + 1}">+</button>`;
        }
        const bg = `radial-gradient(circle at 30% 28%, #ffffff88 0%, ${vibe.swatch[0]} 48%, ${vibe.swatch[1]} 100%)`;
        return `
          <button type="button" class="vibe-slot filled" data-vibe="${idx}" style="background:${bg}" title="Recall Saved Vibe ${idx + 1}">
            <span class="vibe-clear" data-clear-vibe="${idx}" title="Clear slot">×</span>
          </button>
        `;
      })
      .join('');

    slotsEl.querySelectorAll<HTMLElement>('[data-clear-vibe]').forEach((xBtn) => {
      xBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(xBtn.dataset.clearVibe);
        this.store.clearVibe(idx);
        this.showToast(`Cleared Vibe ${idx + 1}`);
      });
    });

    slotsEl.querySelectorAll<HTMLButtonElement>('[data-vibe]').forEach((slotBtn) => {
      slotBtn.addEventListener('click', () => {
        const idx = Number(slotBtn.dataset.vibe);
        if (this.store.getState().savedVibes[idx]) {
          this.store.recallVibe(idx);
          this.showToast(`Loaded Vibe ${idx + 1}`);
        } else {
          this.store.saveVibe(idx);
          this.showToast(`Saved Vibe ${idx + 1}`);
        }
      });
      slotBtn.addEventListener('contextmenu', (e) => {
        const idx = Number(slotBtn.dataset.vibe);
        if (this.store.getState().savedVibes[idx]) {
          e.preventDefault();
          this.store.clearVibe(idx);
          this.showToast(`Cleared Vibe ${idx + 1}`);
        }
      });
    });
  }

  private soundStructureKey(status: Readonly<AudioStatus>): string {
    return `${status.source}|${status.playing}|${status.synthMood}|${status.trackName ?? ''}|${status.message ?? ''}|${status.selectedMicId}|${status.micDevices.length}|${status.hearingAudio}`;
  }

  private renderSoundTray(status: Readonly<AudioStatus>): void {
    this.lastSoundStructureKey = this.soundStructureKey(status);

    const sources: Array<{ id: AudioSourceKind; label: string; icon: string; unsupported?: boolean }> = [
      { id: 'synth', label: 'Synth', icon: ICONS.sparkle },
      { id: 'file', label: 'Track', icon: ICONS.upload },
      { id: 'mic', label: 'Mic', icon: ICONS.mic },
      { id: 'tab', label: 'Tab', icon: ICONS.tab, unsupported: !status.tabAudioSupported },
    ];

    const safeTrackName = status.trackName ? escapeHtml(status.trackName) : '';
    const safeMessage = status.message ? escapeHtml(status.message) : '';

    let stageHtml = '';
    if (status.source === 'synth') {
      const moods: Array<{ id: SynthMood; label: string }> = [
        { id: 'chill', label: 'Deep Chill' },
        { id: 'groove', label: 'Pulse Groove' },
        { id: 'cosmic', label: 'Cosmic Drift' },
      ];
      stageHtml = `
        <div class="sound-action-row">
          <button type="button" class="glass-pill primary-play-btn" data-synth-toggle>
            ${status.playing ? ICONS.pause : ICONS.play}
            <span>${status.playing ? 'Pause Synth' : 'Play Synth'}</span>
          </button>
          <div class="synth-moods">
            ${moods
              .map(
                (m) => `
              <button type="button" class="glass-pill chip-btn ${status.synthMood === m.id ? 'active' : ''}" data-synth-mood="${m.id}">
                ${m.label}
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    } else if (status.source === 'file') {
      const pct = status.duration > 0 ? Math.min(100, (status.currentTime / status.duration) * 100) : 0;
      stageHtml = `
        <div class="sound-action-row">
          ${
            status.trackName
              ? `
            <button type="button" class="glass-pill primary-play-btn" data-track-toggle>
              ${status.playing ? ICONS.pause : ICONS.play}
            </button>
            <div class="track-meta">
              <div class="track-name">${safeTrackName}</div>
              <div class="track-scrub" data-track-scrub>
                <div class="track-scrub-fill" style="width:${pct.toFixed(1)}%"></div>
              </div>
              <div class="track-time">
                <span data-track-curr>${formatTime(status.currentTime)}</span>
                <span data-track-dur>${formatTime(status.duration)}</span>
              </div>
            </div>
          `
              : ''
          }
          <button type="button" class="glass-pill chip-btn" data-pick-file>
            ${status.trackName ? 'Change' : 'Choose Audio File'}
          </button>
        </div>
        ${safeMessage ? `<div class="sound-note">${safeMessage}</div>` : ''}
      `;
    } else {
      const isLive = status.playing;
      const actionLabel =
        status.source === 'mic'
          ? isLive
            ? 'Stop Mic'
            : 'Start Listening'
          : isLive
            ? 'Stop Tab Sync'
            : 'Pick Browser Tab';
      const micSelectHtml =
        status.source === 'mic' && status.micDevices.length > 1
          ? `
            <select class="glass-select" data-mic-select aria-label="Select microphone input">
              ${status.micDevices
                .map(
                  (d) =>
                    `<option value="${escapeHtml(d.deviceId)}" ${d.deviceId === status.selectedMicId ? 'selected' : ''}>${escapeHtml(d.label)}</option>`
                )
                .join('')}
            </select>
          `
          : '';
      stageHtml = `
        <div class="sound-action-row">
          <button type="button" class="glass-pill primary-play-btn ${isLive && status.hearingAudio ? 'active' : ''}" data-stream-toggle>
            <span class="pill-dot"></span>
            <span>${actionLabel}</span>
          </button>
          ${micSelectHtml}
        </div>
        <div class="sound-note">
          ${
            safeMessage ||
            (status.source === 'mic'
              ? 'Reacts live to music in your room — 100% local in browser.'
              : 'Select any Spotify, YouTube, or SoundCloud tab and check "Share tab audio".')
          }
        </div>
      `;
    }

    const showVolume = status.source === 'synth' || status.source === 'file';

    this.trayEl.innerHTML = `
      <div class="tray-header">
        <span class="tray-title">Sound Reactivity</span>
        <span class="tray-meta">${status.playing ? 'Live synced' : 'Auto-pulse ready'}</span>
      </div>
      <div class="source-tabs">
        ${sources
          .map(
            (src) => `
          <button type="button" class="glass-pill source-tab ${status.source === src.id ? 'active' : ''} ${src.unsupported ? 'is-unsupported' : ''}" data-source="${src.id}" ${src.unsupported ? 'aria-disabled="true" title="Tab audio requires a Chromium desktop browser"' : ''}>
            ${src.icon}<span>${src.label}</span>
          </button>
        `
          )
          .join('')}
      </div>
      <div class="sound-stage">${stageHtml}</div>
      <div class="sound-sliders">
        ${
          showVolume
            ? `
          <div class="hue-control">
            <div class="mini-label"><span>Volume</span><span data-volume-val>${Math.round(status.volume * 100)}%</span></div>
            <input type="range" class="lg-slider" data-volume min="0" max="1" step="0.01" value="${status.volume}" aria-label="Audio volume" />
          </div>
        `
            : ''
        }
        <div class="hue-control" style="${showVolume ? '' : 'grid-column: 1 / -1'}">
          <div class="mini-label"><span>Reactivity</span><span data-sens-val>${status.sensitivity.toFixed(1)}×</span></div>
          <input type="range" class="lg-slider" data-sensitivity min="0.3" max="2.2" step="0.05" value="${status.sensitivity}" aria-label="Visual audio reactivity" />
        </div>
      </div>
    `;

    this.trackFillEl = this.trayEl.querySelector('.track-scrub-fill');
    this.trackCurrEl = this.trayEl.querySelector('[data-track-curr]');
    this.trackDurEl = this.trayEl.querySelector('[data-track-dur]');

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const src = btn.dataset.source as AudioSourceKind;
        void this.audio.selectSource(src);
      });
    });

    this.trayEl.querySelector<HTMLButtonElement>('[data-synth-toggle]')?.addEventListener('click', () => {
      void this.audio.toggleSynth();
    });

    this.trayEl.querySelectorAll<HTMLButtonElement>('[data-synth-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mood = btn.dataset.synthMood as SynthMood;
        void this.audio.setSynthMood(mood);
      });
    });

    this.trayEl.querySelector<HTMLButtonElement>('[data-pick-file]')?.addEventListener('click', () => {
      this.fileInputEl.click();
    });

    this.trayEl.querySelector<HTMLButtonElement>('[data-track-toggle]')?.addEventListener('click', () => {
      void this.audio.toggleTrackPlay();
    });

    this.trayEl.querySelector<HTMLElement>('[data-track-scrub]')?.addEventListener('click', (e) => {
      const bar = e.currentTarget as HTMLElement;
      const rect = bar.getBoundingClientRect();
      if (rect.width > 0) {
        this.audio.seekTrack((e.clientX - rect.left) / rect.width);
      }
    });

    this.trayEl.querySelector<HTMLButtonElement>('[data-stream-toggle]')?.addEventListener('click', () => {
      const s = this.audio.getStatus();
      if (s.playing) {
        this.audio.stopActiveSource();
      } else {
        void this.audio.selectSource(s.source);
      }
    });

    this.trayEl.querySelector<HTMLSelectElement>('[data-mic-select]')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      void this.audio.selectMicDevice(id);
    });

    this.trayEl.querySelector<HTMLInputElement>('[data-volume]')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.audio.setVolume(val);
      const label = this.trayEl.querySelector('[data-volume-val]');
      if (label) label.textContent = `${Math.round(val * 100)}%`;
    });

    this.trayEl.querySelector<HTMLInputElement>('[data-sensitivity]')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.audio.setSensitivity(val);
      const label = this.trayEl.querySelector('[data-sens-val]');
      if (label) label.textContent = `${val.toFixed(1)}×`;
    });
  }

  private renderHelpTray(): void {
    this.trayEl.innerHTML = `
      <div class="tray-header">
        <span class="tray-title">Shortcuts & Canvas Play</span>
        <span class="tray-meta">Effortless by default</span>
      </div>
      <div class="shortcuts-grid">
        <div class="shortcut-item"><span>Morph next world</span><span class="shortcut-key">Space</span></div>
        <div class="shortcut-item"><span>Surprise blend</span><span class="shortcut-key">R</span></div>
        <div class="shortcut-item"><span>Play / pause sound</span><span class="shortcut-key">M</span></div>
        <div class="shortcut-item"><span>Hide / show dock</span><span class="shortcut-key">H</span></div>
        <div class="shortcut-item"><span>Toggle fullscreen</span><span class="shortcut-key">F</span></div>
        <div class="shortcut-item"><span>Save PNG artwork</span><span class="shortcut-key">S</span></div>
      </div>
      <div class="touch-tip">
        <strong>Play directly on the canvas:</strong> Swirl your cursor or finger to bend light currents, tap to send harmonic ripples, or press &amp; hold to charge a glowing gravity vortex and release a burst. Drop any audio file onto the window anytime.
      </div>
    `;
  }

  private updateBlendReadout(blend: number): void {
    if (!this.blendPctEl) return;
    const pct = Math.round(blend * 100);
    this.blendPctEl.textContent =
      pct <= 2 ? 'PURE A' : pct >= 98 ? 'PURE B' : `${100 - pct}% · ${pct}%`;
  }

  private formatBrandReadout(state: Readonly<AetheriaState>): string {
    const wA = getWorldById(state.worldA);
    const wB = getWorldById(state.worldB);
    const narrow = window.innerWidth <= 560;
    if (narrow) {
      return state.blend >= 0.55 ? wB.name : wA.name;
    }
    return state.blend < 0.08
      ? wA.name
      : state.blend > 0.92
        ? wB.name
        : `${wA.name} × ${wB.name}`;
  }

  private syncFromStore(): void {
    const state = this.store.getState();
    const readout = this.formatBrandReadout(state);
    if (readout !== this.lastBrandReadout) {
      this.lastBrandReadout = readout;
      this.brandReadoutEl.textContent = readout;
    }

    // In-place patching keeps sliders & 2D Feel pad alive in DOM during continuous drags!
    if (this.activeTray === 'worlds') {
      this.patchWorldsTray(state);
    } else if (this.activeTray === 'moods') {
      this.patchMoodsTray(state);
    } else if (this.activeTray === 'feel') {
      this.patchFeelTray(state);
    }
  }

  private syncFromAudio(status: Readonly<AudioStatus>): void {
    this.soundBtnEl.classList.toggle('sound-live', status.playing);
    if (this.activeTray !== 'sound') return;

    const structureKey = this.soundStructureKey(status);
    if (structureKey !== this.lastSoundStructureKey) {
      this.renderSoundTray(status);
      return;
    }

    // Lightweight in-place updates (keeps Volume/Reactivity sliders smooth while dragging!)
    if (this.trackFillEl && this.trackCurrEl && this.trackDurEl) {
      const pct = status.duration > 0 ? Math.min(100, (status.currentTime / status.duration) * 100) : 0;
      this.trackFillEl.style.width = `${pct.toFixed(1)}%`;
      this.trackCurrEl.textContent = formatTime(status.currentTime);
      this.trackDurEl.textContent = formatTime(status.duration);
    }
  }

  tickVisuals(accentHex: string, audio: AudioFrame, nowMs: number): void {
    // 1. Live mood tint synced smoothly to Liquid Glass ambient rim light.
    // Quantize channel delta (>= 4) so 1-bit auto-hue micro-drift never triggers 60Hz :root backdrop-filter re-blurs!
    if (accentHex !== this.lastAccentHex && accentHex.length === 7) {
      const r = parseInt(accentHex.slice(1, 3), 16);
      const g = parseInt(accentHex.slice(3, 5), 16);
      const b = parseInt(accentHex.slice(5, 7), 16);
      if (
        Math.abs(r - this.lastAccentR) >= 4 ||
        Math.abs(g - this.lastAccentG) >= 4 ||
        Math.abs(b - this.lastAccentB) >= 4
      ) {
        this.lastAccentHex = accentHex;
        this.lastAccentR = r;
        this.lastAccentG = g;
        this.lastAccentB = b;
        document.documentElement.style.setProperty('--mood-accent', accentHex);
        document.documentElement.style.setProperty('--mood-glow', `${accentHex}3d`);
        document.documentElement.style.setProperty('--mood-glow-strong', `${accentHex}80`);
      }
    }

    // 2. Living sound halo ring on the dock icon (clears inline styles cleanly when stopped)
    if (audio.active) {
      const scale = 0.92 + audio.pulse * 0.42;
      this.soundHaloEl.style.transform = `scale(${scale.toFixed(3)})`;
      this.soundHaloEl.style.opacity = `${(0.28 + audio.energy * 0.72).toFixed(2)}`;
    } else if (this.soundHaloEl.style.opacity !== '') {
      this.soundHaloEl.style.opacity = '';
      this.soundHaloEl.style.transform = '';
    }

    // 3. Smoothly reflect Auto-Evolve drift in open Worlds or Feel trays without redundant DOM writes
    const state = this.store.getState();
    const readout = this.formatBrandReadout(state);
    if (readout !== this.lastBrandReadout) {
      this.lastBrandReadout = readout;
      this.brandReadoutEl.textContent = readout;
    }

    if (this.activeTray === 'worlds' && this.blendSliderEl && document.activeElement !== this.blendSliderEl) {
      const blendStr = state.blend.toFixed(3);
      if (blendStr !== this.lastBlendStr) {
        this.lastBlendStr = blendStr;
        this.blendSliderEl.value = blendStr;
        this.updateBlendReadout(state.blend);
      }
      const nameA = getWorldById(state.worldA).name;
      if (this.slotANameEl && nameA !== this.lastSlotAName) {
        this.lastSlotAName = nameA;
        this.slotANameEl.textContent = nameA;
      }
      const nameB = getWorldById(state.worldB).name;
      if (this.slotBNameEl && nameB !== this.lastSlotBName) {
        this.lastSlotBName = nameB;
        this.slotBNameEl.textContent = nameB;
      }
    }

    if (this.activeTray === 'feel' && this.feelPadEl && !this.feelDragging) {
      const xStr = `${(state.feelX * 100).toFixed(1)}%`;
      const yStr = `${((1 - state.feelY) * 100).toFixed(1)}%`;
      if (xStr !== this.lastFeelXStr) {
        this.lastFeelXStr = xStr;
        this.feelPadEl.style.setProperty('--pad-x', xStr);
      }
      if (yStr !== this.lastFeelYStr) {
        this.lastFeelYStr = yStr;
        this.feelPadEl.style.setProperty('--pad-y', yStr);
      }
    }

    // 4. Auto-fade dock into a tiny breathing glass droplet after graceful stillness
    const timeoutMs = this.hasInteracted ? IDLE_TIMEOUT_MS : INITIAL_GRACE_MS;
    const referenceMs = this.hasInteracted ? this.lastActivityMs : this.bootTimeMs;
    const shouldIdle =
      !this.uiHidden &&
      this.activeTray === null &&
      !this.hoveringUi &&
      nowMs - referenceMs > timeoutMs;
    if (shouldIdle !== this.lastIdleState) {
      this.lastIdleState = shouldIdle;
      this.root.classList.toggle('ui-idle', shouldIdle);
    }
  }
}
