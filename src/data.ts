import type { MapConfig, MapId, ModeConfig, ModeId } from './types'

export const MAPS: MapConfig[] = [
  {
    id: 'skyline',
    name: 'Skyline Sprint',
    region: 'Metropolitan district',
    tagline: 'Thread the glass canyons.',
    description: 'A fast, technical line between towering city blocks.',
    difficulty: 'Technical',
    accent: '#73d7e8',
    skyTop: '#427a9e',
    skyBottom: '#d8e7df',
    fog: '#b8d2d2',
    groundLow: '#69806c',
    groundHigh: '#a9ae83',
    water: '#3d96a6',
    sun: '#fff2cc',
  },
  {
    id: 'canyon',
    name: 'Sunken Canyon',
    region: 'Redrock reserve',
    tagline: 'Carve the winding canyon.',
    description: 'Low flights, towering walls, and a winding river of sky.',
    difficulty: 'Advanced',
    accent: '#f4a261',
    skyTop: '#477d9b',
    skyBottom: '#f5c99e',
    fog: '#d9ad8a',
    groundLow: '#a65337',
    groundHigh: '#e0a06c',
    water: '#4f9da2',
    sun: '#ffe0a3',
  },
  {
    id: 'fields',
    name: 'Windswept Fields',
    region: 'Highland countryside',
    tagline: 'Chase the open horizon.',
    description: 'Rolling green hills and long, lazy turns. Pure freedom.',
    difficulty: 'Relaxed',
    accent: '#c9dc76',
    skyTop: '#4289bd',
    skyBottom: '#e6efce',
    fog: '#c6d9bb',
    groundLow: '#5e913f',
    groundHigh: '#a9c65a',
    water: '#4c9ca5',
    sun: '#fff3bd',
  },
  {
    id: 'bay',
    name: 'Driftwood Bay',
    region: 'Azure coastline',
    tagline: 'Skim the island water.',
    description: 'Turquoise bays, scattered islands, and salty air.',
    difficulty: 'Intermediate',
    accent: '#5ee0cf',
    skyTop: '#247fa8',
    skyBottom: '#c9eee8',
    fog: '#a9d9d7',
    groundLow: '#c7b878',
    groundHigh: '#75a64b',
    water: '#199eb5',
    sun: '#fff0c2',
  },
  {
    id: 'airfield',
    name: 'Training Grounds',
    region: 'Falcon airfield',
    tagline: 'Master the runway and the sky.',
    description: 'Take off, collect star lines, clear balloon obstacles, then land.',
    difficulty: 'Medium',
    accent: '#ffd166',
    skyTop: '#3e93d2',
    skyBottom: '#d9f1f4',
    fog: '#c5e2df',
    groundLow: '#6f9b4f',
    groundHigh: '#a8c46a',
    water: '#4c9ca5',
    sun: '#fff0c2',
  },
]

export const MODES: ModeConfig[] = [
  {
    id: 'time',
    name: 'Time Trial',
    eyebrow: 'Race the clock',
    description: 'Clear every ring. Set your fastest line.',
    duration: null,
  },
  {
    id: 'coins',
    name: 'Coin Rush',
    eyebrow: '60 second sprint',
    description: 'Collect as many coins as you can before time runs out.',
    duration: 60,
  },
  {
    id: 'free',
    name: 'Free Roam',
    eyebrow: 'Just you and the sky',
    description: 'No timer. No score. Fly wherever the wind takes you.',
    duration: null,
  },
  {
    id: 'training',
    name: 'Training Fly',
    eyebrow: 'Medium · 3 waves',
    description: 'Take off, collect moving stars, avoid balloons, and land safely.',
    duration: null,
  },
  {
    id: 'warfield',
    name: 'War Field',
    eyebrow: 'Hard · coming soon',
    description: 'A combat flight course is being prepared.',
    duration: null,
  },
]

export const RING_COUNT = 14
export const RING_SPACING = 105
export const TRAINING_WAVES = 3
export const STARS_PER_WAVE = 12
export const BALLOONS_PER_WAVE = 5
export const TAKEOFF_SPEED = 34
export const LANDING_RUNWAY_Z = -3500

export function getMap(id: MapId): MapConfig {
  return MAPS.find((map) => map.id === id) ?? MAPS[2]
}

export function getMode(id: ModeId): ModeConfig {
  return MODES.find((mode) => mode.id === id) ?? MODES[0]
}

export function smoothstep(edge0: number, edge1: number, value: number) {
  const x = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)))
  return x * x * (3 - 2 * x)
}

export function courseX(map: MapId, index: number) {
  const seed = { skyline: 0.2, canyon: 0.65, fields: 0.85, bay: 0.45, airfield: 0 }[map]
  return Math.sin(index * 0.62 + seed) * (map === 'canyon' ? 82 : 66) + Math.sin(index * 0.21) * 20
}

export function terrainHeight(map: MapId, x: number, z: number) {
  if (map === 'airfield') return 0
  if (map === 'canyon') {
    const center = Math.sin(z * 0.0035) * 55
    const wall = smoothstep(58, 215, Math.abs(x - center))
    return 8 + wall * 92 + Math.sin(x * 0.035 + z * 0.012) * 5 + Math.cos(z * 0.025) * 3
  }
  if (map === 'fields') {
    return 7 + Math.sin(x * 0.011) * 8 + Math.cos(z * 0.007) * 7 + Math.sin((x + z) * 0.019) * 3
  }
  if (map === 'bay') {
    const center = Math.sin(z * 0.003) * 48
    const land = smoothstep(62, 155, Math.abs(x - center))
    return -13 + land * 78 + Math.sin(x * 0.035) * Math.cos(z * 0.018) * 5 * land
  }
  return 3 + Math.sin(x * 0.018) * 2.2 + Math.cos(z * 0.014) * 2.2
}

export function courseY(map: MapId, index: number) {
  const x = courseX(map, index)
  const z = -100 - index * RING_SPACING
  const base = map === 'bay' ? 39 : 48
  return Math.max(terrainHeight(map, x, z) + 31, base + Math.sin(index * 0.82) * 12)
}

export function formatTime(seconds: number, decimals = false) {
  const safe = Math.max(0, seconds)
  const mins = Math.floor(safe / 60)
  const secs = Math.floor(safe % 60)
  const base = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  return decimals ? `${base}.${Math.floor((safe % 1) * 10)}` : base
}
