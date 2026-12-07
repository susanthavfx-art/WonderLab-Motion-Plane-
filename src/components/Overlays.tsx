import {
  ArrowRight,
  Camera,
  Check,
  Coins,
  Gauge,
  Hand,
  Home,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react'
import { formatTime, getMap, getMode } from '../data'
import type { FinishStats, GameStats } from '../types'
import { Modal, PoseDiagram, type PoseDiagramKind } from './UI'

export function Countdown({ value, training = false }: { value: number | string; training?: boolean }) {
  return (
    <div className="countdown">
      <div className="countdown__ring" />
      <span className="countdown__label">{training ? 'RUNWAY CLEAR · AUTO THROTTLE' : 'CLEAR FOR TAKEOFF'}</span>
      <strong key={value} className={value === 'GO' ? 'countdown__go' : ''}>{value}</strong>
      <p>{training ? 'RAISE YOUR HANDS AT ROTATE SPEED' : 'WINGS LEVEL · EYES ON THE HORIZON'}</p>
    </div>
  )
}

interface PauseOverlayProps {
  stats: GameStats
  mapId: FinishStats['map']
  modeId: FinishStats['mode']
  onResume: () => void
  onRestart: () => void
  onSettings: () => void
  onQuit: () => void
}

export function PauseOverlay({ stats, mapId, modeId, onResume, onRestart, onSettings, onQuit }: PauseOverlayProps) {
  return (
    <div className="overlay">
      <section className="pause-card">
        <div className="pause-card__top">
          <span className="overlay-kicker"><Pause size={13} fill="currentColor" /> FLIGHT PAUSED</span>
          <button className="icon-button" onClick={onQuit} aria-label="Exit to hangar"><X size={18} /></button>
        </div>
        <h2>HOLD YOUR LINE.</h2>
        <p>{getMap(mapId).name} <span>·</span> {getMode(modeId).name}</p>
        <div className="pause-card__stats">
          <div>{modeId === 'free' ? <Wind size={16} /> : <Timer size={16} />}<span>{modeId === 'free' ? 'STATUS' : 'FLIGHT TIME'}</span><strong>{modeId === 'free' ? 'FREE' : formatTime(stats.elapsed, true)}</strong></div>
          <div>{modeId === 'training' ? <Target size={16} /> : <Target size={16} />}<span>{modeId === 'training' ? 'WAVE' : 'RINGS'}</span><strong>{modeId === 'training' ? <>{stats.wave}<small>/3</small></> : <>{stats.rings}<small>/{stats.ringsTotal}</small></>}</strong></div>
          <div>{modeId === 'training' ? <Star size={16} /> : <Coins size={16} />}<span>{modeId === 'training' ? 'STARS' : 'COINS'}</span><strong>{modeId === 'training' ? stats.stars : stats.coins}</strong></div>
        </div>
        <button className="button button--primary button--full" onClick={onResume}><Play size={17} fill="currentColor" /> RESUME FLIGHT <ArrowRight size={17} /></button>
        <div className="pause-card__actions">
          <button onClick={onRestart}><RotateCcw size={15} /> RESTART</button>
          <button onClick={onSettings}><Settings2 size={15} /> SETTINGS</button>
          <button onClick={onQuit}><Home size={15} /> HANGAR</button>
        </div>
        <div className="pause-card__hint"><Hand size={14} /> SPREAD YOUR ARMS TO RESUME</div>
      </section>
    </div>
  )
}

interface ResultsOverlayProps {
  stats: FinishStats
  isBest: boolean
  onAgain: () => void
  onHangar: () => void
}

export function ResultsOverlay({ stats, isBest, onAgain, onHangar }: ResultsOverlayProps) {
  const mode = getMode(stats.mode)
  const map = getMap(stats.map)
  return (
    <div className="overlay overlay--results">
      <section className="results-card">
        <div className="results-card__glow" />
        <span className="overlay-kicker"><Trophy size={14} /> {stats.mode === 'training' ? (stats.outcome === 'complete' ? 'TRAINING COMPLETE' : 'TRAINING ENDED') : stats.mode === 'coins' ? "TIME'S UP" : 'COURSE COMPLETE'}</span>
        <h2>{stats.mode === 'training'
          ? stats.outcome === 'complete' ? 'PERFECT LANDING.' : 'KEEP YOUR WINGS LEVEL.'
          : stats.mode === 'time'
            ? isBest ? 'A NEW PERSONAL BEST.' : 'BEAUTIFULLY FLOWN.'
            : stats.mode === 'coins' ? 'THE SKY WAS GENEROUS.' : 'FLIGHT LOGGED.'}</h2>
        <p>{map.name} <span>·</span> {mode.name}</p>
        {stats.mode === 'training' && stats.reason && <p className="results-card__reason">{stats.reason}</p>}
        {isBest && <div className="new-best"><Sparkles size={13} /> NEW PERSONAL BEST</div>}
        <div className="results-card__score">
          <span>{stats.mode === 'training' ? 'STARS COLLECTED' : stats.mode === 'free' ? 'FLIGHT TIME' : 'FINAL SCORE'}</span>
          <strong>{stats.mode === 'training' ? `${stats.stars}/${stats.starsTotal}` : stats.mode === 'free' ? formatTime(stats.elapsed, true) : stats.score.toLocaleString()}</strong>
        </div>
        {stats.mode === 'training' ? (
          <div className="results-card__grid results-card__grid--training">
            <div><Timer size={17} /><span>TIME</span><strong>{formatTime(stats.elapsed, true)}</strong></div>
            <div><Star size={17} /><span>STARS</span><strong>{stats.stars}</strong></div>
            <div><Target size={17} /><span>WAVE</span><strong>{stats.waves}<small>/3</small></strong></div>
            <div><ShieldAlert size={17} /><span>BALLOON HITS</span><strong>{stats.hits}</strong></div>
            <div><Star size={17} /><span>MISSED STARS</span><strong>{stats.missedStars}</strong></div>
          </div>
        ) : (
          <div className="results-card__grid">
            <div><Timer size={17} /><span>TIME</span><strong>{formatTime(stats.elapsed, true)}</strong></div>
            <div><Coins size={17} /><span>COINS</span><strong>{stats.coins}</strong></div>
            <div><Target size={17} /><span>RINGS</span><strong>{stats.rings}<small>/{stats.ringsTotal}</small></strong></div>
            <div><Gauge size={17} /><span>ACCURACY</span><strong>{Math.round(stats.accuracy * 100)}<small>%</small></strong></div>
          </div>
        )}
        <button className="button button--primary button--full" onClick={onAgain}><RotateCcw size={17} /> FLY AGAIN <ArrowRight size={17} /></button>
        <button className="button button--ghost button--full" onClick={onHangar}><Home size={16} /> BACK TO HANGAR</button>
      </section>
    </div>
  )
}

const controls: { kind: PoseDiagramKind; title: string; action: string; text: string }[] = [
  { kind: 'wings', title: 'Spread your wings', action: 'START · LEVEL · RESUME', text: 'Hold both arms straight out to start, fly level, or un-pause.' },
  { kind: 'bank', title: 'Lean into it', action: 'BANK LEFT / RIGHT', text: 'Lean your body left or right. The plane follows your bank.' },
  { kind: 'climb', title: 'Find your altitude', action: 'CLIMB / DIVE · ROTATE', text: 'Raise both arms to climb or rotate after takeoff. Lower them to dive toward the ground.' },
  { kind: 'pause', title: 'Take a breather', action: 'PAUSE', text: 'Put both hands on your head. Lower your arms to resume.' },
]

export function HowToPlay({ onClose, onStart }: { onClose: () => void; onStart: () => void }) {
  return (
    <Modal onClose={onClose} label="How to fly">
      <div className="modal__heading">
        <span className="overlay-kicker"><Wind size={14} /> PILOT BRIEFING</span>
        <h2>YOUR BODY IS<br /><em>THE CONTROLLER.</em></h2>
        <p>Stand about two meters from your webcam so your shoulders, hands, and hips are visible.</p>
      </div>
      <div className="how-grid">
        {controls.map((control, index) => (
          <article className="how-card" key={control.kind}>
            <span className="how-card__number">0{index + 1}</span>
            <PoseDiagram kind={control.kind} />
            <small>{control.action}</small>
            <h3>{control.title}</h3>
            <p>{control.text}</p>
          </article>
        ))}
      </div>
      <div className="how-notes">
        <div><Hand size={17} /><p><strong>Hand-controlled menus</strong><span>Hover a hand over a button and hold to select.</span></p></div>
        <div><Keyboard size={17} /><p><strong>Keyboard fallback</strong><span>WASD or arrow keys to fly. Esc to pause.</span></p></div>
        <div><Target size={17} /><p><strong>Training Fly</strong><span>Auto throttle. Raise hands to rotate, collect 3 star waves, avoid balloons, then land.</span></p></div>
        <div><ShieldCheck size={17} /><p><strong>Private by design</strong><span>Your video never leaves this device.</span></p></div>
      </div>
      <button className="button button--primary button--full" onClick={onStart}><Play size={17} fill="currentColor" /> GOT IT. LET'S FLY. <ArrowRight size={17} /></button>
    </Modal>
  )
}

interface SettingsModalProps {
  sensitivity: number
  onSensitivity: (value: number) => void
  soundEnabled: boolean
  onToggleSound: () => void
  cameraStatus: string
  onClose: () => void
}

export function SettingsModal({ sensitivity, onSensitivity, soundEnabled, onToggleSound, cameraStatus, onClose }: SettingsModalProps) {
  return (
    <Modal onClose={onClose} label="Flight settings">
      <div className="modal__heading modal__heading--small">
        <span className="overlay-kicker"><Settings2 size={14} /> COCKPIT SETTINGS</span>
        <h2>MAKE IT <em>YOURS.</em></h2>
      </div>
      <div className="settings-list">
        <div className="setting-row">
          <div><strong>Motion sensitivity</strong><span>How strongly your body movements steer the plane.</span></div>
          <b>{Math.round(sensitivity * 100)}%</b>
        </div>
        <input className="sensitivity-slider" type="range" min="0.6" max="1.6" step="0.05" value={sensitivity} onChange={(event) => onSensitivity(Number(event.target.value))} aria-label="Motion sensitivity" />
        <div className="slider-labels"><span>SMOOTH</span><span>RESPONSIVE</span></div>
        <div className="setting-row setting-row--divided">
          <div><strong>Flight audio</strong><span>Engine tone and course feedback.</span></div>
          <button className={`toggle ${soundEnabled ? 'is-on' : ''}`} onClick={onToggleSound} aria-label="Toggle flight audio"><span />{soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}</button>
        </div>
        <div className="setting-row setting-row--divided">
          <div><strong>Camera</strong><span>{cameraStatus === 'on' ? 'Connected and processing on-device.' : 'Enable your camera from the flight setup panel.'}</span></div>
          <span className={`setting-status ${cameraStatus === 'on' ? 'is-on' : ''}`}><i />{cameraStatus === 'on' ? 'READY' : 'OFF'}</span>
        </div>
      </div>
      <div className="settings-tip"><Camera size={16} /><p>For the cleanest tracking, face the camera in an evenly lit space and keep your hands in frame.</p></div>
      <button className="button button--primary button--full" onClick={onClose}><Check size={17} /> SAVE & CLOSE</button>
      <p className="credits">Aircraft: “WW2 Spitfire” by mudroljub · CC BY 4.0<br />Pose tracking: MediaPipe · Runs locally in your browser</p>
    </Modal>
  )
}

export function EventToast({ text, detail, tone }: { text: string; detail?: string; tone: string }) {
  return (
    <div className={`event-toast event-toast--${tone}`} key={text}>
      <span className="event-toast__icon">{tone === 'coin' ? <Coins size={18} /> : tone === 'bad' ? <X size={18} /> : <Check size={18} />}</span>
      <div><strong>{text}</strong>{detail && <span>{detail}</span>}</div>
    </div>
  )
}
