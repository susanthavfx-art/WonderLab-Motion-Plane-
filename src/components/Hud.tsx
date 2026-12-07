import type { CSSProperties, RefObject } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Coins,
  Crosshair,
  Gauge,
  Hand,
  Pause,
  PlaneTakeoff,
  ShieldAlert,
  ShieldCheck,
  Star,
  Timer,
} from 'lucide-react'
import { formatTime, getMap, getMode } from '../data'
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
              <div className="objective__label"><PlaneTakeoff size={13} /> TRAINING FLY · WAVE {stats.wave}/3</div>
              <div className="objective__value objective__value--text">{trainingLabel}</div>
              <div className="objective__bar"><span style={{ width: `${stats.progress * 100}%` }} /></div>
              <div className="training-meta">
                <span><Star size={11} /> {stats.stars}/{stats.starsTotal}</span>
                <span className="training-hits" title={`${stats.hits} balloon hits · ${stats.missedStars} missed stars`}>{Array.from({ length: stats.maxStrikes }).map((_, index) => <i key={index} className={index < stats.hits + stats.missedStars ? 'is-hit' : ''} />)} HITS {stats.hits} · MISSES {stats.missedStars}</span>
              </div>
              {(stats.trainingPhase === 'takeoff' || stats.trainingPhase === 'landing') && (
                <div className="throttle-row"><span>THROTTLE</span><div><i style={{ width: `${stats.throttle * 100}%` }} /></div><b>{Math.round(stats.throttle * 100)}%</b></div>
              )}
            </>
          ) : (
            <>
              <div className="objective__label">
                {modeId === 'time' ? <Timer size={13} /> : modeId === 'coins' ? <Coins size={13} /> : <Crosshair size={13} />}
                {modeId === 'time' ? 'TIME TRIAL' : modeId === 'coins' ? 'COIN RUSH' : 'FREE ROAM'}
              </div>
              <div className="objective__value">
                {modeId === 'coins' ? formatTime(stats.remaining ?? 0, true) : modeId === 'time' ? formatTime(stats.elapsed, true) : '∞'}
                {modeId === 'coins' && <span className="objective__coins"><Coins size={16} /> {stats.coins}</span>}
              </div>
              {modeId === 'time' && (
                <div className="objective__progress">
                  <div className="ring-dots" aria-label={`${stats.rings} of ${stats.ringsTotal} rings cleared`}>
                    {Array.from({ length: stats.ringsTotal }).map((_, index) => <i key={index} className={index < stats.rings ? 'is-done' : index === stats.rings ? 'is-next' : ''} />)}
                  </div>
                  <span>{stats.rings}/{stats.ringsTotal} RINGS</span>
                </div>
              )}
              {modeId === 'coins' && <div className="objective__bar"><span style={{ width: `${(1 - stats.progress) * 100}%` }} /></div>}
              {modeId === 'free' && <div className="objective__free">NO TIMER · NO SCORE · NO LIMITS</div>}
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

      {stats.combo >= 3 && modeId !== 'free' && <div className="combo"><strong>{stats.combo}×</strong><span>FLOW CHAIN</span></div>}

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
              ? 'LEAN TO BANK · ARMS UP TO CLIMB · HANDS ON HEAD TO PAUSE'
              : 'A / D BANK · W / S CLIMB & DIVE · ESC PAUSE'}</p>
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
