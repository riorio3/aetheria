import type { WorldMotif } from '../core/worlds';

export const ICONS = {
  worlds: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.25" cy="12" r="5.5"/><circle cx="14.75" cy="12" r="5.5"/></svg>`,
  moods: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16" fill="currentColor" fill-opacity="0.22"/></svg>`,
  feel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="14" cy="10" r="2.3" fill="currentColor" stroke="none"/><path d="M8 15.5c1.5-1.5 3.5-2.5 5.5-5" opacity="0.5"/></svg>`,
  sound: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4.5 13.5v-3"/><path d="M8.5 16.5v-9"/><path d="M12.5 19v-14"/><path d="M16.5 15.5v-7"/><path d="M20.5 13v-2"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.3-1.8a1.5 1.5 0 0 1 1.2-.6h2a1.5 1.5 0 0 1 1.2.6L15.5 6h2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z"/><circle cx="12" cy="12.5" r="3.2"/></svg>`,
  fullscreen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4H5a1 1 0 0 0-1 1v3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M16 20h3a1 1 0 0 0 1-1v-3"/></svg>`,
  help: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.6 1.2c0 1.6-2.2 2-2.2 3.3"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 5.6c0-1.1 1.2-1.8 2.2-1.2l9.7 6.4c.9.6.9 1.9 0 2.5l-9.7 6.4c-1 .6-2.2-.1-2.2-1.2V5.6Z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.6"/><rect x="13.5" y="5" width="4" height="14" rx="1.6"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9L12 3Z"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5"/><path d="m7.5 9.5 4.5-4.5 4.5 4.5"/><path d="M5 17.5v1A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-1"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/></svg>`,
  tab: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M3.5 9.5h17"/><circle cx="7" cy="7.2" r="0.7" fill="currentColor" stroke="none"/><circle cx="9.6" cy="7.2" r="0.7" fill="currentColor" stroke="none"/></svg>`,
  pulse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h3.5l2.5-6 4 12 2.5-6H21"/></svg>`,
} as const;

export function worldMotifSvg(motif: WorldMotif): string {
  switch (motif) {
    case 'vortex':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-linecap="round" opacity="0.82">
          <path d="M40 24c4-5 12-4 14 2 3 9-7 16-16 14-12-2-18-14-14-25 4-11 18-16 30-10" stroke-width="1.4"/>
          <path d="M40 24c-4 5-12 4-14-2-3-9 7-16 16-14 12 2 18 14 14 25-4 11-18 16-30 10" stroke-width="1.1" opacity="0.55"/>
          <circle cx="40" cy="24" r="2.2" fill="currentColor" stroke="none"/>
        </g>
      </svg>`;
    case 'cymatics':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" opacity="0.82" stroke-width="1.25">
          <circle cx="40" cy="24" r="6"/>
          <circle cx="40" cy="24" r="13" stroke-dasharray="4 3"/>
          <circle cx="40" cy="24" r="20" opacity="0.55"/>
          <path d="M16 24c8-10 16-10 24 0s16 10 24 0" opacity="0.75"/>
          <path d="M16 24c8 10 16 10 24 0s16-10 24 0" opacity="0.45"/>
        </g>
      </svg>`;
    case 'mandala':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" opacity="0.85" stroke-width="1.2">
          <polygon points="40,5 56,14.5 56,33.5 40,43 24,33.5 24,14.5"/>
          <polygon points="40,9 53,24 40,39 27,24" opacity="0.75"/>
          <circle cx="40" cy="24" r="6.5"/>
          <circle cx="40" cy="24" r="2" fill="currentColor" stroke="none"/>
        </g>
      </svg>`;
    case 'nebula':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-linecap="round" opacity="0.82">
          <path d="M8 34c10-12 20-4 32-12s20-12 32-4" stroke-width="1.6"/>
          <path d="M6 22c14-9 22 7 36 0s18-13 32-2" stroke-width="1.15" opacity="0.6"/>
          <circle cx="22" cy="14" r="1.4" fill="currentColor" stroke="none"/>
          <circle cx="58" cy="12" r="1.7" fill="currentColor" stroke="none"/>
          <circle cx="64" cy="34" r="1.2" fill="currentColor" stroke="none"/>
        </g>
      </svg>`;
    case 'hyperspace':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" opacity="0.85" stroke-width="1.2">
          <polygon points="40,4 61,14 61,34 40,44 19,34 19,14" opacity="0.42"/>
          <polygon points="40,10 54,17 54,31 40,38 26,31 26,17" opacity="0.7"/>
          <polygon points="40,16 47,20 47,28 40,32 33,28 33,20"/>
          <line x1="19" y1="14" x2="33" y2="20" opacity="0.45"/>
          <line x1="61" y1="14" x2="47" y2="20" opacity="0.45"/>
          <line x1="19" y1="34" x2="33" y2="28" opacity="0.45"/>
          <line x1="61" y1="34" x2="47" y2="28" opacity="0.45"/>
        </g>
      </svg>`;
    case 'hyperbolic':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" opacity="0.84" stroke-width="1.2">
          <circle cx="40" cy="24" r="19"/>
          <path d="M22 18c10 4 26 4 36 0"/>
          <path d="M22 30c10-4 26-4 36 0"/>
          <path d="M34 6c4 10 4 26 0 36"/>
          <path d="M46 6c-4 10-4 26 0 36"/>
        </g>
      </svg>`;
    case 'coral':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" opacity="0.82" stroke-width="1.25">
          <ellipse cx="27" cy="21" rx="9" ry="7"/>
          <ellipse cx="47" cy="18" rx="8" ry="9"/>
          <ellipse cx="38" cy="33" rx="10" ry="7"/>
          <ellipse cx="57" cy="31" rx="7" ry="6" opacity="0.65"/>
          <circle cx="27" cy="21" r="1.8" fill="currentColor" stroke="none"/>
          <circle cx="47" cy="18" r="1.8" fill="currentColor" stroke="none"/>
          <circle cx="38" cy="33" r="1.8" fill="currentColor" stroke="none"/>
        </g>
      </svg>`;
    case 'filament':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-linecap="round" opacity="0.85">
          <path d="M6 34C22 10 38 42 54 14c6-10 14-8 20-2" stroke-width="1.5"/>
          <path d="M6 26C24 6 36 34 54 20c8-6 14-4 20 4" stroke-width="1.15" opacity="0.6"/>
          <path d="M6 16C20 28 42 8 58 28c6 8 12 6 16 2" stroke-width="1.0" opacity="0.4"/>
        </g>
      </svg>`;
    case 'lissajous':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-linecap="round" opacity="0.9">
          <path d="M16 24C16 10 32 10 40 24s24 14 24 0-16-14-24 0-24 14-24 0Z" stroke-width="1.5"/>
          <path d="M22 14C34 38 46 38 58 14" stroke-width="1.1" opacity="0.55"/>
          <path d="M22 34C34 10 46 10 58 34" stroke-width="1.1" opacity="0.55"/>
        </g>
      </svg>`;
    case 'starlight':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g fill="currentColor" stroke="currentColor" stroke-linecap="round" opacity="0.88">
          <circle cx="40" cy="24" r="2.1" stroke="none"/>
          <circle cx="24" cy="14" r="1.8" stroke="none"/>
          <circle cx="58" cy="16" r="2.2" stroke="none"/>
          <circle cx="20" cy="34" r="1.5" stroke="none"/>
          <circle cx="62" cy="33" r="1.7" stroke="none"/>
          <circle cx="44" cy="9" r="1.3" stroke="none"/>
          <line x1="12" y1="10" x2="21" y2="13" stroke-width="1.1" opacity="0.55"/>
          <line x1="68" y1="11" x2="61" y2="15" stroke-width="1.1" opacity="0.55"/>
          <line x1="12" y1="38" x2="18" y2="35" stroke-width="1.1" opacity="0.45"/>
          <line x1="69" y1="37" x2="64" y2="34" stroke-width="1.1" opacity="0.45"/>
        </g>
      </svg>`;
    case 'cathedral':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-width="1.2" opacity="0.86">
          <rect x="20" y="8" width="40" height="32" rx="2"/>
          <rect x="28" y="14" width="24" height="20" rx="1.5" opacity="0.78"/>
          <rect x="34" y="19" width="12" height="10" rx="1"/>
          <line x1="20" y1="8" x2="34" y2="19" opacity="0.5"/>
          <line x1="60" y1="8" x2="46" y2="19" opacity="0.5"/>
          <line x1="20" y1="40" x2="34" y2="29" opacity="0.5"/>
          <line x1="60" y1="40" x2="46" y2="29" opacity="0.5"/>
        </g>
      </svg>`;
    case 'pearls':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-width="1.25" opacity="0.88">
          <circle cx="40" cy="24" r="11"/>
          <circle cx="24" cy="24" r="5.5" opacity="0.78"/>
          <circle cx="56" cy="24" r="5.5" opacity="0.78"/>
          <circle cx="40" cy="10" r="3.5" opacity="0.65"/>
          <circle cx="40" cy="38" r="3.5" opacity="0.65"/>
          <circle cx="36.5" cy="20.5" r="2.2" fill="currentColor" stroke="none" opacity="0.55"/>
        </g>
      </svg>`;
    case 'quasicrystal':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-width="1.2" opacity="0.86">
          <polygon points="40,5 58,18 51,40 29,40 22,18"/>
          <polygon points="40,12 52,24 40,36 28,24" opacity="0.75"/>
          <line x1="40" y1="5" x2="40" y2="40" opacity="0.45"/>
          <line x1="22" y1="18" x2="58" y2="18" opacity="0.45"/>
        </g>
      </svg>`;
    case 'quantum':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-width="1.2" opacity="0.86">
          <ellipse cx="40" cy="24" rx="22" ry="8.5" transform="rotate(28 40 24)"/>
          <ellipse cx="40" cy="24" rx="22" ry="8.5" transform="rotate(-28 40 24)"/>
          <circle cx="40" cy="24" r="4" fill="currentColor" fill-opacity="0.35"/>
          <circle cx="40" cy="24" r="1.8" fill="currentColor" stroke="none"/>
        </g>
      </svg>`;
    case 'opwave':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-width="1.3" opacity="0.88">
          <circle cx="30" cy="24" r="7"/>
          <circle cx="30" cy="24" r="14" opacity="0.7"/>
          <circle cx="50" cy="24" r="7"/>
          <circle cx="50" cy="24" r="14" opacity="0.7"/>
        </g>
      </svg>`;
    case 'oilmarble':
      return `<svg viewBox="0 0 80 48" fill="none" aria-hidden="true">
        <g stroke="currentColor" stroke-linecap="round" opacity="0.88">
          <path d="M8 14c12 10 22-8 34 4s18 14 30 2" stroke-width="1.7"/>
          <path d="M8 28c14-12 24 10 36-2s16-12 28 4" stroke-width="1.35" opacity="0.72"/>
          <path d="M12 38c14-8 24 4 38-6s12-4 20 2" stroke-width="1.1" opacity="0.5"/>
        </g>
      </svg>`;
  }
}
