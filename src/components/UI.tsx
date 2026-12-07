import type { RefObject } from 'react'
import { Camera, CameraOff, Check, LoaderCircle, ShieldCheck, X } from 'lucide-react'
import type { CameraStatus, MapConfig, PosePoint } from '../types'

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`logo ${compact ? 'logo--compact' : ''}`} aria-label="Updraft Flight Club">
      <svg className="logo__mark" viewBox="0 0 44 44" fill="none" aria-hidden="true">
        <path d="M22 3 27 17 41 22 27 27 22 41 17 27 3 22 17 17 22 3Z" fill="currentColor" />
        <path d="m22 11 3.2 7.8L33 22l-7.8 3.2L22 33l-3.2-7.8L11 22l7.8-3.2L22 11Z" fill="#10212a" />
      </svg>
      <div className="logo__type">
        <span>UPDRAFT</span>
        {!compact && <small>FLIGHT CLUB</small>}
      </div>
    </div>
  )
}

export function MapThumbnail({ map, large = false }: { map: MapConfig; large?: boolean }) {
  const id = `sky-${map.id}-${large ? 'lg' : 'sm'}`
  return (
    <svg className={`map-thumb ${large ? 'map-thumb--large' : ''}`} viewBox="0 0 320 148" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={map.skyTop} />
          <stop offset="1" stopColor={map.skyBottom} />
        </linearGradient>
        <linearGradient id={`${id}-water`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={map.water} />
          <stop offset="1" stopColor="#176b82" />
        </linearGradient>
      </defs>
      <rect width="320" height="148" fill={`url(#${id})`} />
      <circle cx="268" cy="30" r="15" fill={map.sun} opacity=".85" />
      {map.id === 'skyline' && (
        <>
          <path d="M0 105 40 86 78 98 118 72 162 95 207 69 254 91 320 66V148H0Z" fill="#6f8878" />
          <g fill="#58717c">
            <rect x="8" y="57" width="28" height="70" /><rect x="42" y="76" width="22" height="53" />
            <rect x="72" y="38" width="35" height="92" /><rect x="114" y="66" width="25" height="65" />
            <rect x="148" y="49" width="31" height="82" /><rect x="188" y="72" width="24" height="59" />
            <rect x="221" y="31" width="38" height="101" /><rect x="267" y="59" width="28" height="73" />
          </g>
          <g fill="#a6bbb7" opacity=".7">
            <rect x="79" y="47" width="5" height="30" /><rect x="90" y="47" width="5" height="30" />
            <rect x="228" y="41" width="6" height="38" /><rect x="242" y="41" width="6" height="38" />
          </g>
          <path d="M0 127 320 112V148H0Z" fill="#3e5357" />
          <path d="m146 123 17-3" stroke="#e9d28b" strokeWidth="2" strokeDasharray="7 6" />
        </>
      )}
      {map.id === 'canyon' && (
        <>
          <path d="M0 148V86l54-47 53 42 50-61 67 69 47-39 49 45v53Z" fill="#b96845" />
          <path d="m0 148 73-67 47 40 52-48 61 58 42-31 45 48Z" fill="#d88b57" />
          <path d="m0 148 65-31 55 14 57-39 53 35 48-17 42 38Z" fill="#8f4937" />
          <path d="M151 148c-8-24 28-31 18-49s-26-18-15-35" stroke="#67b6b4" strokeWidth="12" fill="none" opacity=".9" />
          <path d="M151 148c-8-24 28-31 18-49s-26-18-15-35" stroke="#b7e1d2" strokeWidth="3" fill="none" opacity=".6" />
        </>
      )}
      {map.id === 'fields' && (
        <>
          <path d="M0 104c48-39 86-24 132-5s100-27 188-4v53H0Z" fill="#82a94c" />
          <path d="M0 126c61-44 107-14 158-3s93-24 162-7v32H0Z" fill="#5e913f" />
          <path d="M0 143c75-32 132-7 195-4s83-13 125-5v14H0Z" fill="#477834" />
          <path d="M103 148c22-30 57-34 66-56" stroke="#d8c58b" strokeWidth="8" fill="none" opacity=".8" />
          <g fill="#315f35">
            <path d="m36 99 8-22 8 22Zm10 5 10-27 10 27Z" /><path d="m263 91 9-25 9 25Zm12 7 11-29 11 29Z" />
            <path d="m207 110 7-19 7 19Z" />
          </g>
        </>
      )}
      {map.id === 'bay' && (
        <>
          <rect y="83" width="320" height="65" fill={`url(#${id}-water)`} />
          <path d="M0 148V95l45-19 41 25 31-11 28 30 33 9v19Z" fill="#c8ba7d" />
          <path d="M0 148v-27l45-25 41 28 31-12 28 24 33 8 20 4Z" fill="#73a34e" />
          <path d="m320 148-53-31-38 9-30-18-42 30-24-4-20 14Z" fill="#c8ba7d" />
          <path d="m320 148-53-31-38 9-30-18-42 26-24-6-20 20Z" fill="#6b9b4c" />
          <g stroke="#66563c" strokeWidth="3" fill="none">
            <path d="M53 111c4-17 1-24-5-31M53 91l-12-7m12 4 10-9" /><path d="M278 112c-3-15 0-22 6-29m-6 22-11-7m11 3 9-8" />
          </g>
          <g stroke="#c8f2e9" strokeWidth="1.5" opacity=".55">
            <path d="M110 112h30m13 9h42m-74 13h24m83-25h33" />
          </g>
        </>
      )}
      {map.id === 'airfield' && (
        <>
          <path d="M0 105c55-23 94-12 145-4s112-16 175-2v49H0Z" fill="#7fa653" />
          <path d="m98 148 62-54 54 54Z" fill="#48575a" />
          <path d="m108 148 52-45 45 45Z" fill="#69777a" />
          <g stroke="#f5edcf" strokeWidth="2" strokeDasharray="7 7">
            <path d="m160 148 0-45" />
          </g>
          <g fill="#e7dfc2">
            <rect x="42" y="82" width="42" height="25" /><path d="m38 82 25-14 25 14Z" fill="#9caaa8" />
            <rect x="232" y="72" width="35" height="34" /><rect x="237" y="78" width="25" height="8" fill="#7d999d" />
          </g>
          <g stroke="#655841" strokeWidth="3" fill="none">
            <path d="M91 107V68m-14 12h28M91 68l13 12H91Z" />
          </g>
          <g fill="#416b3d">
            <path d="m23 112 9-25 9 25Zm18 8 11-30 11 30Zm243-4 9-24 9 24Z" />
          </g>
          <g fill="#ffd166">
            <path d="m176 47 2.5 6 6.5.5-5 4.3 1.5 6.4-5.5-3.4-5.5 3.4 1.5-6.4-5-4.3 6.5-.5Z" />
            <path d="m211 61 2 5 5 .4-4 3.4 1.2 5-4.2-2.7-4.2 2.7 1.2-5-4-3.4 5-.4Z" />
          </g>
        </>
      )}
      <g transform="translate(160 75)">
        <ellipse rx="31" ry="24" fill="none" stroke="#fff3d6" strokeWidth="5" opacity=".92" />
        <path d="M0-7 5 2 22 5 7 8 5 16 0 9-8 12-5 5-17 1-5-2-4-9Z" fill="#f17a38" />
      </g>
    </svg>
  )
}

const SKELETON_EDGES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [7, 8], [0, 7], [0, 8],
]

export function SkeletonOverlay({ points }: { points: PosePoint[] }) {
  if (!points.length) return null
  const px = (point: PosePoint) => point.x * 100
  const py = (point: PosePoint) => point.y * 100
  return (
    <svg className="skeleton" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {SKELETON_EDGES.map(([from, to]) => points[from] && points[to] && (
        <line
          key={`${from}-${to}`}
          x1={px(points[from])} y1={py(points[from])}
          x2={px(points[to])} y2={py(points[to])}
          stroke="rgba(119, 239, 208, .82)"
          strokeWidth=".65"
          strokeLinecap="round"
        />
      ))}
      {[0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24].map((index) => points[index] && (
        <circle key={index} cx={px(points[index])} cy={py(points[index])} r=".85" fill="#d7fff2" />
      ))}
    </svg>
  )
}

interface CameraPreviewProps {
  status: CameraStatus
  videoRef: RefObject<HTMLVideoElement | null>
  attachPreview: (video: HTMLVideoElement | null) => void
  landmarks: PosePoint[]
  gesture: string
  fps: number
  error: string | null
  onEnable: () => void
  onDisable: () => void
  mini?: boolean
}

export function CameraPreview({
  status,
  videoRef,
  attachPreview,
  landmarks,
  gesture,
  fps,
  error,
  onEnable,
  onDisable,
  mini = false,
}: CameraPreviewProps) {
  return (
    <div className={`camera-preview ${mini ? 'camera-preview--mini' : ''} camera-preview--${status}`}>
      <video
        ref={attachPreview}
        className="camera-preview__video"
        muted
        playsInline
        autoPlay
        style={{ transform: 'scaleX(-1)' }}
      />
      {status === 'on' && <SkeletonOverlay points={landmarks} />}

      {status !== 'on' && !mini && (
        <div className="camera-preview__empty">
          <div className="camera-preview__icon">
            {status === 'loading' ? <LoaderCircle className="spin" size={25} /> : status === 'error' ? <CameraOff size={25} /> : <Camera size={25} />}
          </div>
          <strong>{status === 'loading' ? 'WAKING THE CAMERA' : status === 'error' ? 'CAMERA NEEDS ATTENTION' : 'YOUR COCKPIT VIEW'}</strong>
          <p>{status === 'loading' ? 'Loading on-device pose tracking…' : error ?? 'Enable your webcam to steer with your body.'}</p>
          {status !== 'loading' && (
            <button className="camera-preview__enable" onClick={onEnable} data-pose-action="camera">
              {status === 'error' ? 'Try again' : 'Enable camera'}
            </button>
          )}
        </div>
      )}

      {status === 'on' && (
        <>
          <div className="camera-preview__top">
            <span className="live-badge"><i /> LIVE</span>
            <span className="fps-badge">{fps || '–'} FPS</span>
            {!mini && (
              <button className="camera-preview__stop" onClick={onDisable} aria-label="Turn camera off" data-pose-action="camera-off">
                <X size={13} />
              </button>
            )}
          </div>
          <div className="camera-preview__bottom">
            <span className="camera-preview__gesture">{gesture}</span>
            {!mini && <span className="camera-preview__private"><ShieldCheck size={11} /> ON-DEVICE</span>}
          </div>
          {!landmarks.length && <div className="camera-preview__waiting">STEP BACK SO WE CAN SEE YOUR WINGS</div>}
        </>
      )}
      {mini && status !== 'on' && (
        <div className="camera-preview__mini-off"><CameraOff size={18} /><span>CAMERA OFF</span></div>
      )}
    </div>
  )
}

export type PoseDiagramKind = 'wings' | 'bank' | 'climb' | 'pause'

export function PoseDiagram({ kind }: { kind: PoseDiagramKind }) {
  const arms = {
    wings: 'M35 42 15 42M65 42 85 42',
    bank: 'M35 42 18 51M65 42 82 51',
    climb: 'M35 42 23 17M65 42 77 17',
    pause: 'M35 42 24 23 31 13M65 42 76 23 69 13',
  }[kind]
  return (
    <svg viewBox="0 0 100 82" className="pose-diagram" aria-hidden="true">
      <circle cx="50" cy="18" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M50 27v26M40 58h20M50 53 39 75M50 53l11 22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d={arms} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {kind === 'bank' && <path d="M17 61h18m-5-4 5 4-5 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
      {kind === 'climb' && <path d="M50 39V7m-4 5 4-5 4 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
      {kind === 'wings' && <path d="M8 42h8m68 0h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  )
}

export function KeyCap({ children }: { children: React.ReactNode }) {
  return <kbd className="key-cap">{children}</kbd>
}

export function CheckBadge() {
  return <span className="check-badge"><Check size={12} strokeWidth={3} /></span>
}

export function Modal({ children, onClose, label }: { children: React.ReactNode; onClose: () => void; label: string }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal" role="dialog" aria-modal="true" aria-label={label}>
        <button className="modal__close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        {children}
      </section>
    </div>
  )
}
