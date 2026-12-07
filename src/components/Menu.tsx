import {
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  Coins,
  HelpCircle,
  Infinity as InfinityIcon,
  Keyboard,
  LoaderCircle,
  Lock,
  MapPin,
  PlaneTakeoff,
  Play,
  Settings2,
  Shield,
  Timer,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react'
import { MAPS, MODES, formatTime } from '../data'
import type { CameraStatus, InputMethod, MapId, ModeId, PosePoint } from '../types'
import type { RefObject } from 'react'
import { CameraPreview, CheckBadge, KeyCap, Logo, MapThumbnail } from './UI'

interface MenuProps {
  selectedMap: MapId
  selectedMode: ModeId
  onMap: (map: MapId) => void
  onMode: (mode: ModeId) => void
  onStart: () => void
  onHow: () => void
  onSettings: () => void
  soundEnabled: boolean
  onToggleSound: () => void
  sceneReady: boolean
  inputMethod: InputMethod
  onInputMethod: (method: InputMethod) => void
  cameraStatus: CameraStatus
  videoRef: RefObject<HTMLVideoElement | null>
  attachPreview: (video: HTMLVideoElement | null) => void
  landmarks: PosePoint[]
  gesture: string
  fps: number
  cameraError: string | null
  onEnableCamera: () => void
  onDisableCamera: () => void
  bestTimes: Partial<Record<MapId, number>>
}

const modeIcons = {
  time: Timer,
  coins: Coins,
  free: InfinityIcon,
  training: PlaneTakeoff,
  warfield: Shield,
}

export function Menu({
  selectedMap,
  selectedMode,
  onMap,
  onMode,
  onStart,
  onHow,
  onSettings,
  soundEnabled,
  onToggleSound,
  sceneReady,
  inputMethod,
  onInputMethod,
  cameraStatus,
  videoRef,
  attachPreview,
  landmarks,
  gesture,
  fps,
  cameraError,
  onEnableCamera,
  onDisableCamera,
  bestTimes,
}: MenuProps) {
  const best = bestTimes[selectedMap]
  return (
    <div className="menu-screen">
      <header className="topbar">
        <Logo />
        <nav className="topbar__nav" aria-label="Main navigation">
          <button className="topbar__link topbar__link--active" data-pose-action="fly">Fly</button>
          <button className="topbar__link" onClick={onHow} data-pose-action="how">How to play</button>
        </nav>
        <div className="topbar__actions">
          <span className={`camera-status camera-status--${cameraStatus}`}>
            <i /> {cameraStatus === 'on' ? 'CAMERA READY' : cameraStatus === 'loading' ? 'CONNECTING' : cameraStatus === 'error' ? 'CAMERA ERROR' : 'CAMERA OFF'}
          </span>
          <button className="icon-button" onClick={onToggleSound} aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'} data-pose-action="sound">
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          <button className="icon-button" onClick={onSettings} aria-label="Open settings" data-pose-action="settings"><Settings2 size={18} /></button>
        </div>
      </header>

      <main className="menu-main">
        <section className="hero">
          <div className="hero__eyebrow"><span /> WEBCAM FLIGHT SIMULATOR <b>V 1.0</b></div>
          <h1>YOUR BODY.<br /><em>YOUR SKY.</em></h1>
          <p className="hero__copy">{selectedMode === 'training' ? 'Start on the runway. Raise your hands to rotate, collect moving star lines, fly over the balloons, then bring it home for a perfect landing.' : 'No controller. No cockpit. Just spread your arms and fly. Lean into every turn, chase the rings, and find your line.'}</p>
          <div className="hero__actions">
            <button className="button button--primary button--large" onClick={onStart} disabled={!sceneReady} data-pose-action="start">
              {sceneReady ? <Play size={18} fill="currentColor" /> : <LoaderCircle size={18} className="spin" />}
              {sceneReady ? (selectedMode === 'training' ? 'START TRAINING' : 'START FLYING') : 'PREPARING AIRCRAFT'}
              <ArrowRight size={18} />
            </button>
            <button className="button button--ghost button--large" onClick={onHow} data-pose-action="how"><HelpCircle size={18} /> HOW TO FLY</button>
          </div>
          <div className="hero__meta">
            <span><Wind size={14} /> 5 HANDCRAFTED WORLDS</span>
            <i />
            <span><Camera size={14} /> 100% ON-DEVICE TRACKING</span>
          </div>
          {cameraStatus === 'on' && inputMethod === 'webcam' && (
            <div className="hero__pose-hint"><span className="pulse-dot" /> HOLD YOUR ARMS OUT TO START</div>
          )}
        </section>

        <aside className="setup-panel">
          <div className="setup-panel__header">
            <div>
              <span className="section-kicker">FLIGHT SETUP</span>
              <h2>Motion control</h2>
            </div>
            <span className="setup-panel__step">01</span>
          </div>

          <CameraPreview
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

          <div className="input-switch" role="group" aria-label="Control method">
            <button className={inputMethod === 'webcam' ? 'is-active' : ''} onClick={() => onInputMethod('webcam')} data-pose-action="input-webcam"><Camera size={14} /> WEBCAM</button>
            <button className={inputMethod === 'keyboard' ? 'is-active' : ''} onClick={() => onInputMethod('keyboard')} data-pose-action="input-keyboard"><Keyboard size={14} /> KEYBOARD</button>
          </div>

          {inputMethod === 'webcam' ? (
            <div className="control-list">
              <div><span className="control-list__icon"><span className="mini-wings">↔</span></span><p><strong>Wings out</strong><small>Start · fly level · resume</small></p></div>
              <div><span className="control-list__icon"><span className="mini-lean">↗</span></span><p><strong>Lean left / right</strong><small>Bank into a turn</small></p></div>
              <div><span className="control-list__icon"><span className="mini-arms">↑</span></span><p><strong>Arms up / down</strong><small>Climb or dive</small></p></div>
              <div><span className="control-list__icon"><span className="mini-pause">Ⅱ</span></span><p><strong>Hands on head</strong><small>Pause your flight</small></p></div>
            </div>
          ) : (
            <div className="keyboard-controls">
              <div><span><KeyCap>A</KeyCap><KeyCap>D</KeyCap></span><p>Bank left / right</p></div>
              <div><span><KeyCap>W</KeyCap><KeyCap>S</KeyCap></span><p>Climb / dive</p></div>
              <div><span><KeyCap>ESC</KeyCap></span><p>Pause flight</p></div>
              <small>{selectedMode === 'training' ? 'Auto throttle. Hold W at rotate speed; S to descend.' : 'Arrow keys work too. Great for testing your line.'}</small>
            </div>
          )}
        </aside>
      </main>

      <section className="route-dock">
        <div className="route-dock__top">
          <div className="route-dock__title"><span className="section-kicker">CHOOSE YOUR WORLD</span><span className="route-dock__count">05 ROUTES</span></div>
          <div className="mode-tabs" role="group" aria-label="Game mode">
            {MODES.map((mode) => {
              const Icon = modeIcons[mode.id]
              return (
                <button
                  key={mode.id}
                  className={selectedMode === mode.id ? 'is-active' : ''}
                  onClick={() => {
                    onMode(mode.id)
                    if (mode.id === 'training') onMap('airfield')
                  }}
                  disabled={mode.id === 'warfield'}
                  title={mode.id === 'warfield' ? 'Coming soon' : undefined}
                  data-pose-action={`mode-${mode.id}`}
                >
                  <Icon size={15} /><span>{mode.name}</span>
                  {mode.id === 'warfield' ? <Lock size={11} /> : selectedMode === mode.id ? <Check size={12} /> : null}
                </button>
              )
            })}
          </div>
        </div>
        <div className="map-grid">
          {MAPS.map((map, index) => (
            <button
              key={map.id}
              className={`map-card ${selectedMap === map.id ? 'is-active' : ''}`}
              onClick={() => onMap(map.id)}
              disabled={selectedMode === 'training' && map.id !== 'airfield'}
              data-pose-action={`map-${map.id}`}
              aria-pressed={selectedMap === map.id}
            >
              <div className="map-card__image">
                <MapThumbnail map={map} />
                <span className="map-card__number">0{index + 1}</span>
                {selectedMap === map.id && <CheckBadge />}
                <span className="map-card__difficulty">{map.difficulty}</span>
              </div>
              <div className="map-card__body">
                <div><h3>{map.name}</h3><p><MapPin size={10} /> {map.region}</p></div>
                <ChevronRight size={17} />
              </div>
            </button>
          ))}
        </div>
        <div className="route-dock__footer">
          <span>{MODES.find((mode) => mode.id === selectedMode)?.description}</span>
          {selectedMode === 'time' && best ? <span className="best-time"><Timer size={12} /> PERSONAL BEST <strong>{formatTime(best, true)}</strong></span> : <span className="route-dock__hint">SELECT A MODE + ROUTE, THEN TAKE FLIGHT <ArrowRight size={12} /></span>}
        </div>
      </section>
    </div>
  )
}
