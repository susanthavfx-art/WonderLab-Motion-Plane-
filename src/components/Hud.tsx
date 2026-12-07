import type { CSSProperties, RefObject } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Crosshair,
  Gauge,
  Hand,
  Pause,
  PlaneTakeoff,
  ShieldAlert,
  ShieldCheck,
  Star,
  Target,
} from 'lucide-react'
import { getMap, getMode } from '../data'
import type { CameraStatus, GameStats, InputMethod, MapId, ModeId, PosePoint } from '../types'
import { CameraPreview, Logo } from './UI'

interface HudProps {
  stats: GameStats
  mapId: MapId
  modeId: ModeId
  inputMethod: InputMethod
  cameraStatus: CameraStatus
  videoRef: RefObject<HTMLVideoElement | null>
  attachPreview: (video: HTMLVideoElement | null) => void
  landmarks: PosePoint[]
  gesture: string
  fps: number
  cameraError: string | null
  onEnableCamera: () => void
  onDisableCamera: () => void
  onPause: () => void
  onVirtualInput: (roll: number, pitch: number) => void
}

export function Hud({
  stats,
  mapId,
  modeId,
  inputMethod,
  cameraStatus,
  videoRef,
  attachPreview,
  landmarks,
  gesture,
  fps,
  cameraError,
  onEnableCamera,
  onDisableCamera,
  onPause,
  onVirtualInput,
}: HudProps) {
  const map = getMap(mapId)
  const mode = getMode(modeId)
  const trainingLabel = stats.trainingPhase === 'takeoff' ? 'TAKEOFF' : stats.trainingPhase === 'landing' ? 'FINAL APPROACH' : stats.trainingPhase === 'complete' ? 'COMPLETE' : 'AIRBORNE'
  const circleStrikes = stats.hits + stats.missedRings
  const horizonStyle = {
    '--horizon-roll': `${stats.roll * -32}deg`,
    '--horizon-pitch': `${stats.pitch * 24}px`,
  } as CSSProperties

  return (
    <div className="hud">
      <div className="hud__vignette" />
      <header className="hud__top">
        <div className="hud__identity">
          <Logo compact />
          <div className="hud__route"><strong>{map.name}</strong><span>{mode.name}</span></div>
        </div>

        <div className="objective">
          {modeId === 'training' ? (
            <>
              <div className="objective__label"><PlaneTakeoff size={13} /> TRAINING · ROUND {stats.wave}/3</div>
              <div className="objective__value objective__value--text">{trainingLabel}</div>
              <div className="objective__bar"><span style={{ width: `${stats.progress * 100}%` }} /></div>
              <div className="training-meta">
                <span><Star size={11} /> {stats.stars}/{stats.starsTotal}</span>
                <span className="training-hits" title={`${stats.missedStars} missed stars · ${stats.hits} balloon hits`}>
                  {Array.from({ length: stats.maxStrikes }).map((_, index) => <i key={index} className={index < stats.missedStars ? 'is-hit' : ''} />)} STAR MISSES {stats.missedStars}/3
                </span>
                <span className="training-hits" title={`${stats.hits} balloon hits`}>
                  {Array.from({ length: stats.maxStrikes }).map((_, index) => <i key={index} className={index < stats.hits ? 'is-hit' : ''} />)} BALLOON HITS {stats.hits}/3
                </span>
              </div>
              {(stats.trainingPhase === 'takeoff' || stats.trainingPhase === 'landing') && (
                <div className="throttle-row"><span>THROTTLE</span><div><i style={{ width: `${stats.throttle * 100}%` }} /></div><b>{Math.round(stats.throttle * 100)}%</b></div>
              )}
            </>
          ) : (
            <>
              <div className="objective__label"><Crosshair size={13} /> ADVANCED · ROUND {stats.wave}/3</div>
              <div className="objective__value">{stats.rings}<span className="objective__coins">/ {stats.ringsTotal} RINGS</span></div>
              <div className="objective__progress">
                <div className="ring-dots" aria-label={`${stats.rings} of ${stats.ringsTotal} rings cleared`}>
                  {Array.from({ length: stats.ringsTotal }).map((_, index) => <i key={index} className={index < stats.rings ? 'is-done' : index === stats.rings ? 'is-next' : ''} />)}
                </div>
                <span>ROUND {stats.wave}/3</span>
              </div>
              <div className="training-meta">
                <span className="training-hits" title={`${stats.missedRings} missed rings · ${stats.hits} clipped rings`}>
                  {Array.from({ length: stats.maxStrikes }).map((_, index) => <i key={index} className={index < circleStrikes ? 'is-hit' : ''} />)} CIRCLE STRIKES {circleStrikes}/3
                </span>
                <span>MISSED {stats.missedRings} · HIT {stats.hits}</span>
              </div>
            </>
          )}
        </div>

        <div className="hud__actions">
          {inputMethod === 'webcam' && <span className={`hud__tracking ${cameraStatus === 'on' ? 'is-live' : ''}`}><i /> {cameraStatus === 'on' ? 'POSE LIVE' : 'CAMERA OFF'}</span>}
          <button className="hud__pause" onClick={onPause} aria-label="Pause flight"><Pause size={17} fill="currentColor" /><span>PAUSE</span><kbd>ESC</kbd></button>
        </div>
      </header>

      <div className="hud__reticle"><span /><span /><i /></div>

        {stats.warning && <div className="flight-warning"><span>{modeId === 'training' ? <ShieldAlert size={11} /> : '!'}</span>{stats.warning}</div>}

        {stats.combo >= 3 && <div className="combo"><strong>{stats.combo}×</strong><span>FLOW CHAIN</span></div>}

      <div className="hud__bottom">
        <div className="instruments">
          <div className="instrument">
            <span className="instrument__label"><Gauge size={12} /> AIRSPEED</span>
            <div className="instrument__reading"><strong>{stats.speed}</strong><span>KTS</span></div>
            <div className="instrument__tape"><i style={{ width: `${Math.min(100, (stats.speed / 120) * 100)}%` }} /></div>
          </div>
          <div className="horizon" style={horizonStyle}>
            <div className="horizon__world"><i /><i /></div>
            <div className="horizon__marker"><span /><b /><span /></div>
            <span className="horizon__label">ATTITUDE</span>
          </div>
          <div className="instrument instrument--alt">
            <span className="instrument__label">ALTITUDE</span>
            <div className="instrument__reading"><strong>{stats.altitude.toLocaleString()}</strong><span>FT</span></div>
            <div className="instrument__tape"><i style={{ width: `${Math.min(100, (stats.altitude / 700) * 100)}%` }} /></div>
          </div>
        </div>

        <div className="flight-assist">
          <div className="flight-assist__gesture">
            {inputMethod === 'webcam' ? <Hand size={15} /> : <span className="key-assist">WASD</span>}
            <span>{inputMethod === 'webcam' ? gesture : 'KEYBOARD CONTROL'}</span>
          </div>
          <p>{modeId === 'training'
            ? stats.trainingPhase === 'takeoff'
              ? inputMethod === 'webcam' ? 'AUTO THROTTLE · RAISE HANDS AT ROTATE SPEED' : 'AUTO THROTTLE · HOLD W OR ↑ AT ROTATE SPEED'
              : stats.trainingPhase === 'landing'
                ? inputMethod === 'webcam' ? 'LOWER ARMS TO DESCEND · ALIGN WITH THE RUNWAY' : 'HOLD S OR ↓ TO DESCEND · CENTER ON THE RUNWAY'
                : inputMethod === 'webcam' ? 'HOLD ARMS UP TO HOLD ALTITUDE · FLY OVER BALLOONS' : 'W / S CLIMB & DIVE · FOLLOW THE STAR LINE'
            : inputMethod === 'webcam'
              ? 'LEAN TO BANK · THREAD RINGS · AVOID BUILDINGS'
              : 'A / D BANK · W / S CLIMB & DIVE · AVOID BUILDINGS'}</p>
        </div>

        <div className="hud__right">
          <div className="touch-controls" aria-label="Touch flight controls">
            <button onPointerDown={() => onVirtualInput(0, 1)} onPointerUp={() => onVirtualInput(0, 0)} onPointerLeave={() => onVirtualInput(0, 0)} aria-label="Climb"><ArrowUp size={18} /></button>
            <div>
              <button onPointerDown={() => onVirtualInput(-1, 0)} onPointerUp={() => onVirtualInput(0, 0)} onPointerLeave={() => onVirtualInput(0, 0)} aria-label="Bank left"><ArrowLeft size={18} /></button>
              <button onPointerDown={() => onVirtualInput(1, 0)} onPointerUp={() => onVirtualInput(0, 0)} onPointerLeave={() => onVirtualInput(0, 0)} aria-label="Bank right"><ArrowRight size={18} /></button>
            </div>
            <button onPointerDown={() => onVirtualInput(0, -1)} onPointerUp={() => onVirtualInput(0, 0)} onPointerLeave={() => onVirtualInput(0, 0)} aria-label="Dive"><ArrowDown size={18} /></button>
          </div>
          {inputMethod === 'webcam' && (
            <div className="hud__camera">
              <CameraPreview
                mini
                status={cameraStatus}
                videoRef={videoRef}
                attachPreview={attachPreview}
                landmarks={landmarks}
                gesture={gesture}
                fps={fps}
                error={cameraError}
                onEnable={onEnableCamera}
                onDisable={onDisableCamera}
              />
              <div className="hud__camera-caption"><Camera size={10} /> MOTION INPUT <span><ShieldCheck size={10} /> PRIVATE</span></div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
