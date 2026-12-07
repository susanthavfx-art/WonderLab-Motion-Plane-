import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Hand } from 'lucide-react'
import { Menu } from './components/Menu'
import { Hud } from './components/Hud'
import { Countdown, EventToast, HowToPlay, PauseOverlay, ResultsOverlay, RoundCompleteOverlay, SettingsModal } from './components/Overlays'
import { FlightScene } from './game/FlightScene'
import { usePoseControl } from './motion/usePoseControl'
import type {
  FinishStats,
  GameEvent,
  GameStats,
  InputMethod,
  MapId,
  ModeId,
  Phase,
} from './types'

const initialStats: GameStats = {
  speed: 70,
  altitude: 190,
  score: 0,
  coins: 0,
  elapsed: 0,
  remaining: null,
  progress: 0,
  rings: 0,
  ringsTotal: 15,
  combo: 0,
  warning: null,
  roll: 0,
  pitch: 0,
  trainingPhase: 'takeoff',
  wave: 1,
  stars: 0,
  starsTotal: 36,
  hits: 0,
  missedStars: 0,
  missedRings: 0,
  maxStrikes: 3,
  throttle: 0,
}

function loadBestTimes(): Partial<Record<MapId, number>> {
  try {
    const value = JSON.parse(localStorage.getItem('updraft-best-times') ?? '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<FlightScene | null>(null)
  const phaseRef = useRef<Phase>('menu')
  const modalRef = useRef<'how' | 'settings' | null>(null)
  const bestTimesRef = useRef<Partial<Record<MapId, number>>>(loadBestTimes())
  const hoverRef = useRef<{ element: Element | null; since: number; fired: boolean }>({ element: null, since: 0, fired: false })
  const menuHoldRef = useRef(0)
  const resumeHoldRef = useRef(0)

  const [selectedMap, setSelectedMap] = useState<MapId>('airfield')
  const [selectedMode, setSelectedMode] = useState<ModeId>('training')
  const [inputMethod, setInputMethod] = useState<InputMethod>('webcam')
  const [phase, setPhase] = useState<Phase>('menu')
  const [modal, setModal] = useState<'how' | 'settings' | null>(null)
  const [stats, setStats] = useState<GameStats>(initialStats)
  const [sceneReady, setSceneReady] = useState(false)
  const [webglError, setWebglError] = useState<string | null>(null)
  const [countdown, setCountdown] = useState<number | string>(3)
  const [finishStats, setFinishStats] = useState<FinishStats | null>(null)
  const [roundStats, setRoundStats] = useState<GameStats | null>(null)
  const [isBest, setIsBest] = useState(false)
  const [bestTimes, setBestTimes] = useState(bestTimesRef.current)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [sensitivity, setSensitivity] = useState(1)
  const [gameEvent, setGameEvent] = useState<GameEvent | null>(null)
  const [poseCursor, setPoseCursor] = useState<{ x: number; y: number } | null>(null)

  const {
    videoRef,
    controlsRef,
    status: cameraStatus,
    error: cameraError,
    landmarks,
    gesture,
    fps,
    start: startCamera,
    stop: stopCamera,
    attachPreview,
  } = usePoseControl()

  phaseRef.current = phase
  modalRef.current = modal

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let game: FlightScene
    try {
      game = new FlightScene(canvas, selectedMap, selectedMode, controlsRef, {
        onStats: setStats,
        onEvent: setGameEvent,
        onPauseRequest: () => {
          if (phaseRef.current !== 'playing') return
          gameRef.current?.pause()
          setPhase('paused')
        },
        onFinish: (result) => {
          setFinishStats(result)
          setRoundStats(null)
          setPhase('finished')
          if (result.mode === 'advanced' && result.outcome === 'complete') {
            const previous = bestTimesRef.current[result.map]
            const newBest = !previous || result.elapsed < previous
            setIsBest(newBest)
            if (newBest) {
              const next = { ...bestTimesRef.current, [result.map]: result.elapsed }
              bestTimesRef.current = next
              setBestTimes(next)
              try { localStorage.setItem('updraft-best-times', JSON.stringify(next)) } catch { /* Storage is optional. */ }
            }
          } else {
            setIsBest(false)
          }
        },
        onRoundComplete: (result) => {
          setRoundStats(result)
          setPhase('round')
        },
        onLoading: () => setSceneReady(false),
        onReady: () => setSceneReady(true),
      })
      gameRef.current = game
    } catch (error) {
      console.error(error)
      setWebglError('WebGL could not start. Try a current version of Chrome, Edge, Firefox, or Safari with hardware acceleration enabled.')
      return
    }
    return () => {
      game.dispose()
      gameRef.current = null
    }
    // The scene is created once; live options are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (phase === 'menu') {
      gameRef.current?.configure(selectedMap, selectedMode)
      gameRef.current?.showMenu()
    }
  }, [selectedMap, selectedMode, phase])

  useEffect(() => { gameRef.current?.setSensitivity(sensitivity) }, [sensitivity])
  useEffect(() => { gameRef.current?.setSound(soundEnabled) }, [soundEnabled])
  useEffect(() => { gameRef.current?.setPoseEnabled(inputMethod === 'webcam') }, [inputMethod])

  useEffect(() => {
    if (!gameEvent) return
    const timeout = window.setTimeout(() => setGameEvent(null), 2400)
    return () => window.clearTimeout(timeout)
  }, [gameEvent])

  const handleModeSelect = useCallback((mode: ModeId) => {
    setSelectedMode(mode)
    if (mode === 'training') setSelectedMap('airfield')
    else if (selectedMap === 'airfield') setSelectedMap('skyline')
  }, [selectedMap])

  const startFlight = useCallback(() => {
    if (!sceneReady) return
    if (inputMethod === 'webcam' && cameraStatus !== 'on') {
      setModal(null)
      setGameEvent({
        id: Date.now(),
        text: cameraStatus === 'loading' ? 'CAMERA IS WAKING UP' : 'ENABLE YOUR CAMERA',
        detail: cameraStatus === 'loading' ? 'Pose tracking will be ready in a moment.' : 'Allow camera access, or switch to keyboard control.',
        tone: 'neutral',
      })
      return
    }
    gameRef.current?.unlockAudio()
    gameRef.current?.configure(selectedMap, selectedMode)
    setFinishStats(null)
    setRoundStats(null)
    setGameEvent(null)
    setCountdown(3)
    setPhase('countdown')
  }, [cameraStatus, inputMethod, sceneReady, selectedMap, selectedMode])

  const startFlightRef = useRef(startFlight)
  startFlightRef.current = startFlight

  useEffect(() => {
    if (phase !== 'countdown') return
    setCountdown(3)
    const timers = [
      window.setTimeout(() => setCountdown(2), 650),
      window.setTimeout(() => setCountdown(1), 1300),
      window.setTimeout(() => setCountdown('GO'), 1950),
      window.setTimeout(() => {
        gameRef.current?.start()
        setPhase('playing')
      }, 2480),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [phase])

  const pauseFlight = useCallback(() => {
    if (phaseRef.current !== 'playing') return
    gameRef.current?.pause()
    setPhase('paused')
  }, [])

  const resumeFlight = useCallback(() => {
    if (phaseRef.current !== 'paused') return
    gameRef.current?.resume()
    setPhase('playing')
  }, [])

  const restartFlight = useCallback(() => {
    gameRef.current?.configure(selectedMap, selectedMode)
    setFinishStats(null)
    setRoundStats(null)
    setGameEvent(null)
    setCountdown(3)
    setPhase('countdown')
  }, [selectedMap, selectedMode])

  const nextRound = useCallback(() => {
    gameRef.current?.nextRound()
    setRoundStats(null)
    setPhase('playing')
  }, [])

  const quitToHangar = useCallback(() => {
    gameRef.current?.showMenu()
    setPhase('menu')
    setModal(null)
    setFinishStats(null)
    setRoundStats(null)
    setGameEvent(null)
    setPoseCursor(null)
  }, [])

  const toggleSound = useCallback(() => {
    setSoundEnabled((current) => {
      const next = !current
      if (next) gameRef.current?.unlockAudio()
      return next
    })
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (modalRef.current) {
          setModal(null)
        } else if (phaseRef.current === 'playing') {
          pauseFlight()
        } else if (phaseRef.current === 'paused') {
          resumeFlight()
        }
      }
      if (event.code === 'Enter' && !modalRef.current) {
        if (phaseRef.current === 'menu') startFlightRef.current()
        else if (phaseRef.current === 'finished') restartFlight()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pauseFlight, restartFlight, resumeFlight])

  useEffect(() => {
    const clearHover = () => {
      hoverRef.current.element?.removeAttribute('data-pose-hover')
      hoverRef.current = { element: null, since: 0, fired: false }
    }
    const interval = window.setInterval(() => {
      const controls = controlsRef.current
      const interactive = phaseRef.current === 'menu' || phaseRef.current === 'paused' || phaseRef.current === 'round' || phaseRef.current === 'finished'
      if (cameraStatus !== 'on' || !controls.active || !controls.cursor || !interactive) {
        setPoseCursor(null)
        clearHover()
        menuHoldRef.current = 0
        resumeHoldRef.current = 0
        return
      }

      const x = controls.cursor.x * window.innerWidth
      const y = controls.cursor.y * window.innerHeight
      setPoseCursor({ x, y })
      const element = document.elementFromPoint(x, y)?.closest('[data-pose-action]') ?? null
      const hover = hoverRef.current
      if (element !== hover.element) {
        hover.element?.removeAttribute('data-pose-hover')
        hoverRef.current = { element, since: performance.now(), fired: false }
        element?.setAttribute('data-pose-hover', 'true')
      } else if (element && !hover.fired && performance.now() - hover.since > 850) {
        hover.fired = true
        if (element instanceof HTMLElement) element.click()
      }

      if (phaseRef.current === 'menu' && !modalRef.current && inputMethod === 'webcam' && !element) {
        menuHoldRef.current = controls.gesture === 'WINGS LEVEL' && !controls.pause ? menuHoldRef.current + 70 : 0
        if (menuHoldRef.current > 1350) {
          menuHoldRef.current = 0
          startFlightRef.current()
        }
      } else {
        menuHoldRef.current = 0
      }

      if (phaseRef.current === 'paused' && !modalRef.current && inputMethod === 'webcam' && !element) {
        resumeHoldRef.current = controls.gesture === 'WINGS LEVEL' && !controls.pause ? resumeHoldRef.current + 70 : 0
        if (resumeHoldRef.current > 900) {
          resumeHoldRef.current = 0
          resumeFlight()
        }
      } else {
        resumeHoldRef.current = 0
      }
    }, 70)
    return () => {
      window.clearInterval(interval)
      clearHover()
    }
  }, [cameraStatus, controlsRef, inputMethod, resumeFlight])

  const showHud = phase === 'playing' || phase === 'countdown' || phase === 'paused' || phase === 'round'

  return (
    <div className={`app app--${phase}`}>
      <canvas ref={canvasRef} className="flight-canvas" aria-label="3D flight game world" />
      <video ref={videoRef} className="processing-video-source" muted playsInline autoPlay />
      <div className="cinematic-shade" />

      {webglError && (
        <div className="webgl-error"><AlertTriangle size={20} /><div><strong>3D renderer unavailable</strong><p>{webglError}</p></div></div>
      )}

      {phase === 'menu' && (
        <Menu
          selectedMap={selectedMap}
          selectedMode={selectedMode}
          onMap={setSelectedMap}
          onMode={handleModeSelect}
          onStart={startFlight}
          onHow={() => setModal('how')}
          onSettings={() => setModal('settings')}
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          sceneReady={sceneReady}
          inputMethod={inputMethod}
          onInputMethod={setInputMethod}
          cameraStatus={cameraStatus}
          videoRef={videoRef}
          attachPreview={attachPreview}
          landmarks={landmarks}
          gesture={gesture}
          fps={fps}
          cameraError={cameraError}
          onEnableCamera={() => { void startCamera() }}
          onDisableCamera={stopCamera}
          bestTimes={bestTimes}
        />
      )}

      {showHud && (
        <Hud
          stats={stats}
          mapId={selectedMap}
          modeId={selectedMode}
          inputMethod={inputMethod}
          cameraStatus={cameraStatus}
          videoRef={videoRef}
          attachPreview={attachPreview}
          landmarks={landmarks}
          gesture={gesture}
          fps={fps}
          cameraError={cameraError}
          onEnableCamera={() => { void startCamera() }}
          onDisableCamera={stopCamera}
          onPause={pauseFlight}
          onVirtualInput={(roll, pitch) => gameRef.current?.setVirtualInput(roll, pitch)}
        />
      )}

      {phase === 'countdown' && <Countdown value={countdown} training={selectedMode === 'training'} />}
      {phase === 'paused' && (
        <PauseOverlay
          stats={stats}
          mapId={selectedMap}
          modeId={selectedMode}
          onResume={resumeFlight}
          onRestart={restartFlight}
          onSettings={() => setModal('settings')}
          onQuit={quitToHangar}
        />
      )}
      {phase === 'round' && roundStats && (
        <RoundCompleteOverlay stats={roundStats} modeId={selectedMode} onNext={nextRound} onQuit={quitToHangar} />
      )}
      {phase === 'finished' && finishStats && (
        <ResultsOverlay stats={finishStats} isBest={isBest} onAgain={restartFlight} onHangar={quitToHangar} />
      )}

      {modal === 'how' && <HowToPlay onClose={() => setModal(null)} onStart={startFlight} />}
      {modal === 'settings' && (
        <SettingsModal
          sensitivity={sensitivity}
          onSensitivity={setSensitivity}
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          cameraStatus={cameraStatus}
          onClose={() => setModal(null)}
        />
      )}

      {gameEvent && phase !== 'finished' && <EventToast text={gameEvent.text} detail={gameEvent.detail} tone={gameEvent.tone} />}

      {poseCursor && phase !== 'playing' && phase !== 'countdown' && (
        <div className="pose-cursor" style={{ left: poseCursor.x, top: poseCursor.y }}><Hand size={15} /><span>HOLD</span></div>
      )}

    </div>
  )
}
