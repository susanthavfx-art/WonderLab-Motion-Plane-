export type MapId = 'skyline' | 'canyon' | 'fields' | 'bay' | 'airfield'
export type ModeId = 'training' | 'advanced'
export type TrainingPhase = 'takeoff' | 'flight' | 'landing' | 'complete'
export type Phase = 'menu' | 'countdown' | 'playing' | 'paused' | 'round' | 'finished'
export type CameraStatus = 'off' | 'loading' | 'on' | 'error'
export type InputMethod = 'webcam' | 'keyboard'

export interface MapConfig {
  id: MapId
  name: string
  region: string
  tagline: string
  description: string
  difficulty: string
  accent: string
  skyTop: string
  skyBottom: string
  fog: string
  groundLow: string
  groundHigh: string
  water: string
  sun: string
}

export interface ModeConfig {
  id: ModeId
  name: string
  eyebrow: string
  description: string
  duration: number | null
}

export interface PosePoint {
  x: number
  y: number
  z?: number
  visibility?: number
}

export interface FlightControls {
  roll: number
  pitch: number
  pause: boolean
  active: boolean
  gesture: string
  confidence: number
  cursor: { x: number; y: number } | null
}

export interface GameStats {
  speed: number
  altitude: number
  score: number
  coins: number
  elapsed: number
  remaining: number | null
  progress: number
  rings: number
  ringsTotal: number
  combo: number
  warning: string | null
  roll: number
  pitch: number
  trainingPhase: TrainingPhase
  wave: number
  stars: number
  starsTotal: number
  hits: number
  missedStars: number
  missedRings: number
  maxStrikes: number
  throttle: number
}

export interface GameEvent {
  id: number
  text: string
  detail?: string
  tone: 'good' | 'bad' | 'neutral' | 'coin'
}

export interface FinishStats {
  mode: ModeId
  map: MapId
  elapsed: number
  score: number
  coins: number
  rings: number
  ringsTotal: number
  accuracy: number
  outcome: 'complete' | 'failed' | 'timeup'
  waves: number
  stars: number
  starsTotal: number
  hits: number
  missedStars: number
  missedRings: number
  reason?: string
}
