export type WorldCategory = 'kinetic' | '3d' | 'geometry' | 'organic';

export type WorldMotif =
  | 'vortex'
  | 'cymatics'
  | 'mandala'
  | 'nebula'
  | 'hyperspace'
  | 'hyperbolic'
  | 'coral'
  | 'filament'
  | 'lissajous'
  | 'starlight'
  | 'cathedral'
  | 'pearls'
  | 'quasicrystal'
  | 'quantum'
  | 'opwave'
  | 'oilmarble';

export interface WorldDef {
  readonly id: string;
  readonly index: number;
  readonly name: string;
  readonly subtitle: string;
  readonly category: WorldCategory;
  readonly swatchColors: readonly [string, string, string];
  readonly motif: WorldMotif;
}

export const WORLD_CATEGORIES: ReadonlyArray<{ readonly id: 'all' | WorldCategory; readonly label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'kinetic', label: 'Kinetic' },
  { id: '3d', label: '3D' },
  { id: 'geometry', label: 'Geometry' },
  { id: 'organic', label: 'Organic' },
];

export const WORLDS: readonly WorldDef[] = [
  // 0..7: Original 8 signature worlds
  {
    id: 'vortex',
    index: 0,
    name: 'Vortex Constants',
    subtitle: 'Harmonic spirals',
    category: 'kinetic',
    swatchColors: ['#090b1a', '#52e5ff', '#a855f7'],
    motif: 'vortex',
  },
  {
    id: 'cymatics',
    index: 1,
    name: 'Liquid Cymatics',
    subtitle: 'Standing waves',
    category: 'kinetic',
    swatchColors: ['#071320', '#2dd4bf', '#93c5fd'],
    motif: 'cymatics',
  },
  {
    id: 'mandala',
    index: 2,
    name: 'Sacred Mandala',
    subtitle: 'Crystal rosette',
    category: 'geometry',
    swatchColors: ['#13091f', '#f59e0b', '#ec4899'],
    motif: 'mandala',
  },
  {
    id: 'nebula',
    index: 3,
    name: 'Nebula Drift',
    subtitle: 'Velvet aurora',
    category: 'organic',
    swatchColors: ['#08091a', '#818cf8', '#34d399'],
    motif: 'nebula',
  },
  {
    id: 'hyperspace',
    index: 4,
    name: 'Hyperspace Warp',
    subtitle: '3D light tunnel',
    category: '3d',
    swatchColors: ['#050712', '#38bdf8', '#c084fc'],
    motif: 'hyperspace',
  },
  {
    id: 'hyperbolic',
    index: 5,
    name: 'Hyperbolic Bloom',
    subtitle: 'Curved kaleidoscope',
    category: '3d',
    swatchColors: ['#160921', '#f472b6', '#60a5fa'],
    motif: 'hyperbolic',
  },
  {
    id: 'coral',
    index: 6,
    name: 'Turing Coral',
    subtitle: 'Living cells',
    category: 'organic',
    swatchColors: ['#061717', '#10b981', '#a78bfa'],
    motif: 'coral',
  },
  {
    id: 'filament',
    index: 7,
    name: 'Filament Flow',
    subtitle: 'Starlight currents',
    category: 'organic',
    swatchColors: ['#090b18', '#fbbf24', '#6366f1'],
    motif: 'filament',
  },
  // 8..15: 8 brand-new radically distinct visual species
  {
    id: 'lissajous',
    index: 8,
    name: 'Laser Lissajous',
    subtitle: 'Audio laser scope',
    category: 'kinetic',
    swatchColors: ['#050911', '#22d3ee', '#f43f5e'],
    motif: 'lissajous',
  },
  {
    id: 'starlight',
    index: 9,
    name: 'Starlight Swarm',
    subtitle: '3D particle galaxy',
    category: 'kinetic',
    swatchColors: ['#040610', '#fde047', '#38bdf8'],
    motif: 'starlight',
  },
  {
    id: 'cathedral',
    index: 10,
    name: 'Fractal Cathedral',
    subtitle: '3D lit architecture',
    category: '3d',
    swatchColors: ['#120a18', '#fb923c', '#8b5cf6'],
    motif: 'cathedral',
  },
  {
    id: 'pearls',
    index: 11,
    name: "Indra's Pearls",
    subtitle: 'Reflective spheres',
    category: '3d',
    swatchColors: ['#0b101d', '#e2e8f0', '#60a5fa'],
    motif: 'pearls',
  },
  {
    id: 'quasicrystal',
    index: 12,
    name: 'Quasicrystal',
    subtitle: 'Faceted mosaic',
    category: 'geometry',
    swatchColors: ['#100d24', '#34d399', '#f472b6'],
    motif: 'quasicrystal',
  },
  {
    id: 'quantum',
    index: 13,
    name: 'Quantum Orbitals',
    subtitle: 'Atomic wave shells',
    category: 'geometry',
    swatchColors: ['#070d1f', '#a78bfa', '#22d3ee'],
    motif: 'quantum',
  },
  {
    id: 'opwave',
    index: 14,
    name: 'Chromatic Op',
    subtitle: 'Full-frame op-art',
    category: 'geometry',
    swatchColors: ['#1c0929', '#f97316', '#06b6d4'],
    motif: 'opwave',
  },
  {
    id: 'oilmarble',
    index: 15,
    name: 'Liquid Marble',
    subtitle: 'Psychedelic ink',
    category: 'organic',
    swatchColors: ['#1a0b24', '#ec4899', '#facc15'],
    motif: 'oilmarble',
  },
] as const;

const WORLD_MAP = new Map<string, WorldDef>(WORLDS.map((w) => [w.id, w]));

export function getWorldById(id: string): WorldDef {
  return WORLD_MAP.get(id) ?? WORLDS[0];
}

export function isValidWorldId(id: unknown): id is string {
  return typeof id === 'string' && WORLD_MAP.has(id);
}
