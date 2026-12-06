import { useCallback, useEffect, useRef, useState } from 'react'
import { Pose, type NormalizedLandmarkList } from '@mediapipe/pose'
import type { CameraStatus, FlightControls, PosePoint } from '../types'

const initialControls: FlightControls = {
  roll: 0,
  pitch: 0,
  pause: false,
  active: false,
  gesture: 'WAITING',
  confidence: 0,
  cursor: null,
}

function clamp(value: number, min = -1, max = 1) {
  return Math.max(min, Math.min(max, value))
}

function distance(a: PosePoint, b: PosePoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function armAngle(shoulder: PosePoint, wrist: PosePoint) {
  const horizontal = Math.max(0.035, Math.abs(wrist.x - shoulder.x))
  return Math.atan2(shoulder.y - wrist.y, horizontal)
}

export function usePoseControl() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<FlightControls>({ ...initialControls })
  const streamRef = useRef<MediaStream | null>(null)
  const poseRef = useRef<Pose | null>(null)
  const rafRef = useRef<number | null>(null)
  const runningRef = useRef(false)
  const lastSeenRef = useRef(0)
  const lastUiRef = useRef(0)
  const frameCountRef = useRef(0)
  const fpsTimeRef = useRef(0)

  const [status, setStatus] = useState<CameraStatus>('off')
  const [error, setError] = useState<string | null>(null)
  const [landmarks, setLandmarks] = useState<PosePoint[]>([])
  const [gesture, setGesture] = useState('WAITING')
  const [tracking, setTracking] = useState(false)
  const [fps, setFps] = useState(0)

  const attachPreview = useCallback((video: HTMLVideoElement | null) => {
    if (!video || !streamRef.current) return
    if (video.srcObject !== streamRef.current) video.srcObject = streamRef.current
    void video.play().catch(() => undefined)
  }, [])

  const stop = useCallback(() => {
    runningRef.current = false
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    void poseRef.current?.close()
    poseRef.current = null
    controlsRef.current = { ...initialControls }
    setLandmarks([])
    setTracking(false)
    setGesture('WAITING')
    setStatus('off')
    setError(null)
  }, [])

  const start = useCallback(async () => {
    if (runningRef.current || status === 'loading') return
    setError(null)
    setStatus('loading')

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera access needs HTTPS or localhost. Open the preview over its secure URL and try again.')
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      })
      streamRef.current = stream
      const video = videoRef.current
      if (!video) throw new Error('Camera preview is not ready yet. Please try again.')
      video.srcObject = stream
      await video.play()

      const pose = new Pose({
        locateFile: (file) => `${import.meta.env.BASE_URL}mediapipe/pose/${file}`,
      })
      poseRef.current = pose
      pose.setOptions({
        selfieMode: true,
        modelComplexity: 0,
        smoothLandmarks: true,
        enableSegmentation: false,
        minDetectionConfidence: 0.55,
        minTrackingConfidence: 0.55,
      })

      pose.onResults((results) => {
        if (!runningRef.current) return
        const points = results.poseLandmarks as NormalizedLandmarkList | undefined
        const now = performance.now()
        frameCountRef.current += 1

        if (!points || points.length < 33) {
          if (now - lastSeenRef.current > 450) {
            controlsRef.current = {
              ...controlsRef.current,
              active: false,
              roll: controlsRef.current.roll * 0.85,
              pitch: controlsRef.current.pitch * 0.85,
              pause: false,
              gesture: 'STEP INTO FRAME',
              confidence: 0,
              cursor: null,
            }
          }
        } else {
          lastSeenRef.current = now
          const leftShoulder = points[11]
          const rightShoulder = points[12]
          const leftElbow = points[13]
          const rightElbow = points[14]
          const leftWrist = points[15]
          const rightWrist = points[16]
          const leftHip = points[23]
          const rightHip = points[24]
          const leftEar = points[7]
          const rightEar = points[8]
          const nose = points[0]

          const shoulderCenter = {
            x: (leftShoulder.x + rightShoulder.x) / 2,
            y: (leftShoulder.y + rightShoulder.y) / 2,
          }
          const hipCenter = {
            x: (leftHip.x + rightHip.x) / 2,
            y: (leftHip.y + rightHip.y) / 2,
          }
          const shoulderWidth = Math.max(0.08, distance(leftShoulder, rightShoulder))
          const torso = Math.max(0.12, distance(shoulderCenter, hipCenter))
          const visible = [leftShoulder, rightShoulder, leftWrist, rightWrist, leftHip, rightHip]
            .every((point) => (point.visibility ?? 1) > 0.45)
          const confidence = visible
            ? Math.min(
                leftShoulder.visibility ?? 1,
                rightShoulder.visibility ?? 1,
                leftWrist.visibility ?? 1,
                rightWrist.visibility ?? 1,
                leftHip.visibility ?? 1,
                rightHip.visibility ?? 1,
              )
            : 0

          const rawRoll = clamp(((shoulderCenter.x - hipCenter.x) / shoulderWidth) * 2.35)
          const leftLift = armAngle(leftShoulder, leftWrist)
          const rightLift = armAngle(rightShoulder, rightWrist)
          const rawPitch = clamp(((leftLift + rightLift) / 2) / 1.15)

          const leftHandOnHead = leftWrist.y < shoulderCenter.y + torso * 0.08 &&
            distance(leftWrist, leftEar) < torso * 0.78
          const rightHandOnHead = rightWrist.y < shoulderCenter.y + torso * 0.08 &&
            distance(rightWrist, rightEar) < torso * 0.78
          const pause = leftHandOnHead && rightHandOnHead && visible

          const smooth = (previous: number, next: number, amount = 0.24) =>
            previous + (next - previous) * amount
          const roll = smooth(controlsRef.current.roll, rawRoll)
          const pitch = smooth(controlsRef.current.pitch, rawPitch)

          let nextGesture = 'TRACKING'
          if (pause) nextGesture = 'HANDS ON HEAD · PAUSE'
          else if (pitch > 0.34) nextGesture = 'ARMS UP · CLIMB'
          else if (pitch < -0.34) nextGesture = 'ARMS DOWN · DIVE'
          else if (roll > 0.28) nextGesture = 'LEAN RIGHT · BANK'
          else if (roll < -0.28) nextGesture = 'LEAN LEFT · BANK'
          else if (Math.abs(leftLift) < 0.3 && Math.abs(rightLift) < 0.3) nextGesture = 'WINGS LEVEL'

          const wristCenter = {
            x: clamp((leftWrist.x + rightWrist.x) / 2, 0.02, 0.98),
            y: clamp((leftWrist.y + rightWrist.y) / 2, 0.02, 0.98),
          }

          controlsRef.current = {
            roll,
            pitch,
            pause,
            active: visible,
            gesture: nextGesture,
            confidence,
            cursor: visible && !pause ? wristCenter : null,
          }
        }

        if (now - lastUiRef.current > 90) {
          lastUiRef.current = now
          setLandmarks(points ?? [])
          setTracking(Boolean(points?.length))
          setGesture(controlsRef.current.gesture)
        }
        if (now - fpsTimeRef.current > 1000) {
          setFps(Math.round((frameCountRef.current * 1000) / (now - fpsTimeRef.current)))
          frameCountRef.current = 0
          fpsTimeRef.current = now
        }
      })

      runningRef.current = true
      await pose.initialize()
      setStatus('on')
      fpsTimeRef.current = performance.now()

      const detect = () => {
        if (!runningRef.current) return
        if (video.readyState >= 2) {
          void pose.send({ image: video }).catch(() => {
            // A dropped frame should not end the camera session.
          })
        }
        rafRef.current = requestAnimationFrame(detect)
      }
      detect()
    } catch (cause) {
      console.error(cause)
      runningRef.current = false
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      void poseRef.current?.close()
      poseRef.current = null
      const message = cause instanceof Error ? cause.message : 'Could not start the camera.'
      setError(
        message.includes('Permission') || message.includes('denied')
          ? 'Camera permission was blocked. Allow camera access in your browser, then try again.'
          : message,
      )
      setStatus('error')
    }
  }, [status])

  useEffect(() => stop, [stop])

  return {
    videoRef,
    controlsRef,
    status,
    error,
    landmarks,
    gesture,
    tracking,
    fps,
    start,
    stop,
    attachPreview,
  }
}
