import * as THREE from 'three'
import type { MutableRefObject } from 'react'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  BALLOONS_PER_WAVE,
  LANDING_RUNWAY_Z,
  MAX_STRIKES,
  RING_COUNT,
  RING_SPACING,
  RINGS_PER_ROUND,
  STARS_PER_WAVE,
  TAKEOFF_SPEED,
  TRAINING_WAVES,
  courseX,
  courseY,
  getMap,
  terrainHeight,
} from '../data'
import type {
  FinishStats,
  FlightControls,
  GameEvent,
  GameStats,
  MapConfig,
  MapId,
  ModeId,
  TrainingPhase,
} from '../types'

interface SceneCallbacks {
  onStats: (stats: GameStats) => void
  onEvent: (event: GameEvent) => void
  onFinish: (stats: FinishStats) => void
  onRoundComplete: (stats: GameStats) => void
  onPauseRequest: () => void
  onLoading: () => void
  onReady: () => void
}

interface RingData {
  group: THREE.Group
  materials: THREE.MeshStandardMaterial[]
  glow: THREE.MeshBasicMaterial
  marker: THREE.Mesh
  index: number
  resolved: boolean
  hit: boolean
  mistake: 'none' | 'hit' | 'miss'
  resolvedAt: number
}

interface TrainingStar {
  base: THREE.Vector3
  position: THREE.Vector3
  collected: boolean
  phase: number
  wave: number
}

interface TrainingBalloon {
  group: THREE.Group
  base: THREE.Vector3
  position: THREE.Vector3
  phase: number
  wave: number
  hit: boolean
  envelopeMaterial: THREE.MeshStandardMaterial
}

interface BurstParticle {
  mesh: THREE.Mesh
  velocity: THREE.Vector3
  life: number
  maxLife: number
}

interface SceneryAssets {
  runway: THREE.Group | null
  airport: Record<string, THREE.Group>
  lowpoly: Record<string, THREE.Group>
  city: THREE.Group[]
}

interface BuildingCollider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  height: number
}

const TILE_SIZE = 720
const CITY_BUILDING_NAMES = [
  'sr_house_9-floors_07001_4',
  'sr_house_9-floors_07002_5',
  'sr_house_9-floors_07003_6',
  'sr_house_9-floors_03_7',
  'sr_house_9-floors_03001_8',
  'sr_house_9-floors_03002_9',
  'sr_house_9-floors_03003_10',
  'sr_house_9-floors_02_12',
  'sr_house_9-floors_02001_17',
  'sr_house_5-floors_03_14',
  'sr_house_5-floors_01_15',
  'sr_house_5-floors_01002_16',
  'office01_23',
  'office04_24',
  'mall_22',
  'theatre01_21',
]

function emptySceneryAssets(): SceneryAssets {
  return { runway: null, airport: {}, lowpoly: {}, city: [] }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt))
}

function seededRandom(seed: number) {
  let value = seed >>> 0
  return () => {
    value += 0x6d2b79f5
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      const materials = Array.isArray(child.material) ? child.material : [child.material]
      materials.forEach((material) => material.dispose())
    }
  })
}

function cloneSceneryObject(source: THREE.Object3D) {
  const clone = source.clone(true)
  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    child.geometry = child.geometry.clone()
    child.material = Array.isArray(child.material)
      ? child.material.map((material) => material.clone())
      : child.material.clone()
  })
  return clone
}

function prepareScenerySelection(source: THREE.Object3D, names: string[]) {
  const content = new THREE.Group()
  source.updateMatrixWorld(true)
  names.forEach((name) => {
    const object = source.getObjectByName(name)
    if (!object) return
    const clone = cloneSceneryObject(object)
    object.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale)
    content.add(clone)
  })
  const wrapper = new THREE.Group()
  wrapper.add(content)
  if (content.children.length > 0) {
    content.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(content)
    const center = box.getCenter(new THREE.Vector3())
    content.position.set(-center.x, -box.min.y, -center.z)
  }
  return wrapper
}

function disposeSceneryAssets(assets: SceneryAssets) {
  const roots = [assets.runway, ...Object.values(assets.airport), ...Object.values(assets.lowpoly), ...assets.city]
    .filter((object): object is THREE.Group => Boolean(object))
  const textures = new Set<THREE.Texture>()
  roots.forEach((root) => {
    root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return
      const materials = Array.isArray(child.material) ? child.material : [child.material]
      materials.forEach((material) => {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value)
        }
      })
    })
    disposeObject(root)
  })
  textures.forEach((texture) => texture.dispose())
}

class FlightAudio {
  private context: AudioContext | null = null
  private engine: OscillatorNode | null = null
  private engineGain: GainNode | null = null
  private filter: BiquadFilterNode | null = null
  private enabled = true

  unlock() {
    if (!this.context) {
      this.context = new AudioContext()
      this.engine = this.context.createOscillator()
      this.engine.type = 'sawtooth'
      this.engine.frequency.value = 52
      this.filter = this.context.createBiquadFilter()
      this.filter.type = 'lowpass'
      this.filter.frequency.value = 190
      this.engineGain = this.context.createGain()
      this.engineGain.gain.value = 0
      this.engine.connect(this.filter)
      this.filter.connect(this.engineGain)
      this.engineGain.connect(this.context.destination)
      this.engine.start()
    }
    if (this.context.state === 'suspended') void this.context.resume()
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (this.engineGain && this.context) {
      this.engineGain.gain.setTargetAtTime(enabled ? 0.022 : 0, this.context.currentTime, 0.08)
    }
  }

  update(speed: number, running: boolean) {
    if (!this.context || !this.engine || !this.engineGain || !this.filter) return
    const now = this.context.currentTime
    this.engine.frequency.setTargetAtTime(44 + speed * 1.25, now, 0.15)
    this.filter.frequency.setTargetAtTime(150 + speed * 3.2, now, 0.2)
    this.engineGain.gain.setTargetAtTime(this.enabled && running ? 0.022 : 0, now, 0.12)
  }

  chime(kind: 'ring' | 'coin' | 'miss' | 'finish') {
    if (!this.context || !this.enabled) return
    const context = this.context
    const notes = kind === 'finish' ? [523, 659, 784, 1047] : kind === 'ring' ? [660, 880] : kind === 'coin' ? [988] : [180, 140]
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const start = context.currentTime + index * 0.09
      oscillator.type = kind === 'miss' ? 'triangle' : 'sine'
      oscillator.frequency.setValueAtTime(frequency, start)
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(kind === 'coin' ? 0.055 : 0.075, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.3)
    })
  }

  dispose() {
    this.engine?.stop()
    void this.context?.close()
    this.context = null
  }
}

export class FlightScene {
  private canvas: HTMLCanvasElement
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private callbacks: SceneCallbacks
  private controlsRef: React.MutableRefObject<FlightControls>
  private mapConfig: MapConfig
  private mode: ModeId
  private mapId: MapId
  private audio = new FlightAudio()

  private plane = new THREE.Group()
  private fallbackPlane: THREE.Group | null = null
  private propeller: THREE.Group | null = null
  private world = new THREE.Group()
  private ringsGroup = new THREE.Group()
  private tiles = new Map<string, THREE.Group>()
  private rings: RingData[] = []
  private trainingGroup = new THREE.Group()
  private obstacleGroup = new THREE.Group()
  private buildingColliders: BuildingCollider[] = []
  private sceneryAssets: SceneryAssets = emptySceneryAssets()
  private sceneryKey = ''
  private sceneryLoadingKey = ''
  private sceneryToken = 0
  private trainingStars: TrainingStar[] = []
  private trainingBalloons: TrainingBalloon[] = []
  private starMesh: THREE.InstancedMesh | null = null
  private starDummy = new THREE.Object3D()
  private runwayGroup: THREE.Group | null = null
  private landingRunwayGroup: THREE.Group | null = null
  private bursts: BurstParticle[] = []
  private water: THREE.Mesh | null = null
  private sky: THREE.Mesh | null = null
  private skyTexture: THREE.Texture | null = null
  private lowSpec = false
  private sunLight: THREE.DirectionalLight
  private hemiLight: THREE.HemisphereLight

  private keys = new Set<string>()
  private virtualRoll = 0
  private virtualPitch = 0
  private sensitivity = 1
  private poseEnabled = true
  private soundEnabled = true
  private running = false
  private paused = false
  private finished = false
  private menuFlight = true
  private disposed = false
  private pauseLatch = false
  private animationFrame = 0
  private previousTime = performance.now()
  private worldTime = 0
  private lastTileX = Number.NaN
  private lastTileZ = Number.NaN
  private lastStatsAt = 0
  private eventId = 0
  private readySent = false
  private qualityElapsed = 0
  private qualityFrames = 0
  private qualityAdjusted = false

  private position = new THREE.Vector3(0, 58, 40)
  private roll = 0
  private pitch = 0
  private speed = 36
  private elapsed = 0
  private score = 0
  private ringsPassed = 0
  private combo = 0
  private warning: string | null = null
  private warningUntil = 0
  private trainingPhase: TrainingPhase = 'takeoff'
  private trainingWave = 1
  private trainingMissedStars = 0
  private trainingStarsCollected = 0
  private trainingHits = 0
  private trainingHitCooldown = 0
  private advancedMissedRings = 0
  private advancedHitRings = 0
  private advancedRoundResolved = 0
  private roundWaiting = false
  private throttle = 0

  constructor(
    canvas: HTMLCanvasElement,
    mapId: MapId,
    mode: ModeId,
    controlsRef: MutableRefObject<FlightControls>,
    callbacks: SceneCallbacks,
  ) {
    this.canvas = canvas
    this.mapId = mapId
    this.mapConfig = getMap(mapId)
    this.mode = mode
    this.controlsRef = controlsRef
    this.callbacks = callbacks

    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
    this.lowSpec = (navigator.hardwareConcurrency ?? 8) <= 4 || memory <= 4
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.lowSpec,
      powerPreference: this.lowSpec ? 'low-power' : 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.lowSpec ? 1 : 1.5))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    this.renderer.shadowMap.enabled = !this.lowSpec
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 3200)
    this.camera.position.set(0, 65, 58)

    this.hemiLight = new THREE.HemisphereLight(0xd9efff, 0x5b6245, 2.25)
    this.scene.add(this.hemiLight)
    this.sunLight = new THREE.DirectionalLight(0xfff0cf, 3.1)
    this.sunLight.position.set(-140, 230, 120)
    this.sunLight.castShadow = true
    this.sunLight.shadow.mapSize.set(this.lowSpec ? 512 : 1024, this.lowSpec ? 512 : 1024)
    this.sunLight.shadow.camera.near = 1
    this.sunLight.shadow.camera.far = 650
    this.sunLight.shadow.camera.left = -170
    this.sunLight.shadow.camera.right = 170
    this.sunLight.shadow.camera.top = 170
    this.sunLight.shadow.camera.bottom = -170
    this.sunLight.shadow.bias = -0.00035
    this.scene.add(this.sunLight)
    this.scene.add(this.sunLight.target)

    this.scene.add(this.world)
    this.world.add(this.ringsGroup)
    this.scene.add(this.trainingGroup)
    this.scene.add(this.obstacleGroup)
    this.scene.add(this.plane)
    this.buildSky()
    this.loadSkyTexture()
    this.buildPlane()
    this.loadAircraft()
    this.setMap(mapId)
    this.resize()

    window.addEventListener('resize', this.resize)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    this.animationFrame = requestAnimationFrame(this.animate)
  }

  private buildSky() {
    const geometry = new THREE.SphereGeometry(2600, this.lowSpec ? 20 : 32, this.lowSpec ? 12 : 18)
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(this.mapConfig.skyTop) },
        bottomColor: { value: new THREE.Color(this.mapConfig.skyBottom) },
        sunColor: { value: new THREE.Color(this.mapConfig.sun) },
        sunDirection: { value: new THREE.Vector3(-0.45, 0.42, -0.78).normalize() },
        skyMap: { value: null },
        useSkyMap: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDirection;
        varying vec2 vUv;
        void main() {
          vDirection = normalize(position);
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 sunColor;
        uniform vec3 sunDirection;
        uniform sampler2D skyMap;
        uniform float useSkyMap;
        varying vec3 vDirection;
        varying vec2 vUv;
        void main() {
          float h = smoothstep(-0.08, 0.72, vDirection.y);
          vec3 color = mix(bottomColor, topColor, h);
          float sun = max(dot(normalize(vDirection), sunDirection), 0.0);
          color += sunColor * pow(sun, 180.0) * 0.42;
          color += sunColor * smoothstep(0.9992, 0.9998, sun) * 1.5;
          float horizon = exp(-abs(vDirection.y) * 14.0);
          color = mix(color, bottomColor, horizon * 0.18);
          if (useSkyMap > 0.5) color = texture2D(skyMap, vUv).rgb;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    })
    this.sky = new THREE.Mesh(geometry, material)
    this.sky.renderOrder = -10
    this.scene.add(this.sky)
  }

  private loadSkyTexture() {
    new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}textures/training-sky.jpg`,
      (texture) => {
        if (this.disposed) {
          texture.dispose()
          return
        }
        texture.colorSpace = THREE.SRGBColorSpace
        texture.mapping = THREE.EquirectangularReflectionMapping
        this.skyTexture = texture
        this.applySkyTexture()
      },
      undefined,
      () => undefined,
    )
  }

  private applySkyTexture() {
    if (!(this.sky instanceof THREE.Mesh)) return
    const material = this.sky.material as THREE.ShaderMaterial
    material.uniforms.skyMap.value = this.skyTexture
    material.uniforms.useSkyMap.value = this.mapId === 'airfield' && this.skyTexture ? 1 : 0
  }

  private buildPlane() {
    const orange = new THREE.MeshStandardMaterial({ color: 0xf27632, roughness: 0.42, metalness: 0.18 })
    const blue = new THREE.MeshStandardMaterial({ color: 0x49b9cf, roughness: 0.38, metalness: 0.22 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x26343b, roughness: 0.35, metalness: 0.55 })
    const glass = new THREE.MeshStandardMaterial({ color: 0x9ce7f2, roughness: 0.08, metalness: 0.45, transparent: true, opacity: 0.82 })
    const cream = new THREE.MeshStandardMaterial({ color: 0xffedcf, roughness: 0.5 })

    const group = new THREE.Group()
    const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.72, 5.3, 6, 12), orange)
    fuselage.rotation.x = Math.PI / 2
    group.add(fuselage)

    const wing = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.18, 2.15), blue)
    wing.position.set(0, 0.12, -0.2)
    group.add(wing)
    const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(11.65, 0.04, 0.38), cream)
    wingStripe.position.set(0, 0.23, -0.72)
    group.add(wingStripe)

    const tailWing = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.14, 1.05), blue)
    tailWing.position.set(0, 0.22, 2.75)
    group.add(tailWing)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.7, 1.15), orange)
    tail.position.set(0, 0.95, 2.72)
    group.add(tail)

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), glass)
    cockpit.scale.set(0.82, 0.72, 1.65)
    cockpit.position.set(0, 0.62, -0.45)
    group.add(cockpit)

    const prop = new THREE.Group()
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), dark)
    prop.add(hub)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.5, 0.09), dark)
    prop.add(blade)
    const blade2 = blade.clone()
    blade2.rotation.z = Math.PI / 2
    prop.add(blade2)
    prop.position.z = -3.72
    group.add(prop)
    this.propeller = prop

    const leftLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xff4b3e }),
    )
    leftLight.position.set(-5.78, 0.16, -0.2)
    group.add(leftLight)
    const rightLight = leftLight.clone()
    rightLight.material = new THREE.MeshBasicMaterial({ color: 0x62ff9a })
    rightLight.position.x = 5.78
    group.add(rightLight)

    group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true
        child.receiveShadow = true
      }
    })
    this.fallbackPlane = group
    this.plane.add(group)
  }

  private loadAircraft() {
    new GLTFLoader().load(
      `${import.meta.env.BASE_URL}models/aircraft_ww2_spitfire.glb`,
      (gltf) => {
        if (this.disposed) {
          disposeObject(gltf.scene)
          return
        }
        const model = gltf.scene
        const modelContainer = new THREE.Group()
        modelContainer.add(model)
        modelContainer.updateMatrixWorld(true)
        // The uploaded Spitfire is authored with its nose on -X and wings along Z.
        // Rotate it once so the nose points down the course (-Z) and the wings span X.
        modelContainer.rotation.y += Math.PI / 2
        modelContainer.updateMatrixWorld(true)
        let box = new THREE.Box3().setFromObject(modelContainer)
        const correctedSize = box.getSize(new THREE.Vector3())
        const scale = 10.8 / Math.max(0.1, correctedSize.z)
        modelContainer.scale.setScalar(scale)
        modelContainer.updateMatrixWorld(true)
        box = new THREE.Box3().setFromObject(modelContainer)
        const center = box.getCenter(new THREE.Vector3())
        modelContainer.position.sub(center)
        modelContainer.updateMatrixWorld(true)

        model.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true
            child.receiveShadow = true
            const materials = Array.isArray(child.material) ? child.material : [child.material]
            materials.forEach((material) => {
              if (material instanceof THREE.MeshStandardMaterial) {
                material.envMapIntensity = 0.75
                if (material.name.includes('Glass')) {
                  material.transparent = true
                  material.opacity = 0.72
                }
              }
            })
          }
        })

        const wrapper = new THREE.Group()
        wrapper.add(modelContainer)
        const prop = new THREE.Group()
        const propMaterial = new THREE.MeshStandardMaterial({ color: 0x2b3030, roughness: 0.4, metalness: 0.5 })
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.9, 0.08), propMaterial)
        prop.add(blade)
        const blade2 = blade.clone()
        blade2.rotation.z = Math.PI / 2
        prop.add(blade2)
        prop.position.z = -correctedSize.z * scale * 0.5 - 0.18
        wrapper.add(prop)
        this.propeller = prop

        const lightGeometry = new THREE.SphereGeometry(0.1, 8, 6)
        const leftLight = new THREE.Mesh(lightGeometry, new THREE.MeshBasicMaterial({ color: 0xff4b3e }))
        leftLight.position.set(-correctedSize.x * scale * 0.47, 0, 0)
        wrapper.add(leftLight)
        const rightLight = new THREE.Mesh(lightGeometry, new THREE.MeshBasicMaterial({ color: 0x62ff9a }))
        rightLight.position.x = correctedSize.x * scale * 0.47
        wrapper.add(rightLight)

        if (this.fallbackPlane) {
          this.plane.remove(this.fallbackPlane)
          disposeObject(this.fallbackPlane)
          this.fallbackPlane = null
        }
        this.plane.add(wrapper)
      },
      undefined,
      (error) => {
        if (this.disposed) return
        console.warn('Aircraft model could not be loaded; using the built-in aircraft.', error)
        this.callbacks.onEvent({
          id: ++this.eventId,
          text: 'FLYING THE CLUB AIRCRAFT',
          detail: 'The uploaded model is unavailable in this session.',
          tone: 'neutral',
        })
      },
    )
  }

  private setMap(mapId: MapId) {
    this.mapId = mapId
    this.mapConfig = getMap(mapId)
    this.scene.fog = new THREE.Fog(this.mapConfig.fog, 210, 1120)
    if (this.sky instanceof THREE.Mesh) {
      const material = this.sky.material as THREE.ShaderMaterial
      material.uniforms.topColor.value.set(this.mapConfig.skyTop)
      material.uniforms.bottomColor.value.set(this.mapConfig.skyBottom)
      material.uniforms.sunColor.value.set(this.mapConfig.sun)
    }
    this.applySkyTexture()
    this.hemiLight.color.set(this.mapConfig.skyBottom)
    this.hemiLight.groundColor.set(this.mapConfig.groundLow)
    this.sunLight.color.set(this.mapConfig.sun)

    this.tiles.forEach((tile) => {
      this.world.remove(tile)
      disposeObject(tile)
    })
    this.tiles.clear()
    this.lastTileX = Number.NaN
    this.lastTileZ = Number.NaN

    if (this.water) {
      this.scene.remove(this.water)
      disposeObject(this.water)
      this.water = null
    }
    if (mapId === 'bay') this.buildWater()

    ;[...this.ringsGroup.children].forEach((child) => {
      this.ringsGroup.remove(child)
      disposeObject(child)
    })
    this.rings = []
    ;[...this.trainingGroup.children].forEach((child) => {
      this.trainingGroup.remove(child)
      disposeObject(child)
    })
    this.trainingStars = []
    this.trainingBalloons = []
    this.starMesh = null
    this.runwayGroup = null
    this.landingRunwayGroup = null
    ;[...this.obstacleGroup.children].forEach((child) => {
      this.obstacleGroup.remove(child)
      disposeObject(child)
    })
    this.buildingColliders = []
    this.requestScenery()
    this.buildCourse()
    this.updateTiles(true)
  }

  private getSceneryKey() {
    return this.mapId === 'airfield'
      ? 'airport'
      : this.mapId === 'skyline'
        ? 'city'
        : this.mapId === 'fields' || this.mapId === 'bay'
          ? 'lowpoly'
          : 'none'
  }

  private requestScenery() {
    const key = this.getSceneryKey()
    if (key === 'none') {
      this.sceneryKey = 'none'
      return
    }
    if (this.sceneryKey === key || this.sceneryLoadingKey === key) return
    disposeSceneryAssets(this.sceneryAssets)
    this.sceneryAssets = emptySceneryAssets()
    this.sceneryKey = ''
    this.sceneryLoadingKey = key
    this.readySent = false
    this.callbacks.onLoading()
    const token = ++this.sceneryToken
    void this.loadScenery(key).then((assets) => {
      if (this.disposed || token !== this.sceneryToken) {
        disposeSceneryAssets(assets)
        return
      }
      this.sceneryLoadingKey = ''
      this.sceneryKey = key
      this.sceneryAssets = assets
      if (!this.running) this.setMap(this.mapId)
    }).catch((error) => {
      if (this.disposed || token !== this.sceneryToken) return
      this.sceneryLoadingKey = ''
      this.sceneryKey = key
      console.warn('Scenery models could not be loaded; using procedural scenery.', error)
    })
  }

  private loadGlb(path: string) {
    return new Promise<GLTF>((resolve, reject) => {
      new GLTFLoader().load(`${import.meta.env.BASE_URL}models/${path}`, resolve, undefined, reject)
    })
  }

  private async loadScenery(key: string): Promise<SceneryAssets> {
    const assets = emptySceneryAssets()
    if (key === 'city') {
      const result = await this.loadGlb('buildings_from_trainz_simulator_2012.glb')
      assets.city = CITY_BUILDING_NAMES.map((name) => prepareScenerySelection(result.scene, [name]))
        .filter((group) => group.children[0]?.children.length)
      disposeObject(result.scene)
      return assets
    }

    if (key === 'lowpoly') {
      const result = await this.loadGlb('lowpoly_buildings_and_structures_collection.glb')
      assets.lowpoly.house = prepareScenerySelection(result.scene, ['house1'])
      assets.lowpoly.barn = prepareScenerySelection(result.scene, ['barn1'])
      disposeObject(result.scene)
      return assets
    }

    const [airportResult, packResult, lowpolyResult] = await Promise.allSettled([
      this.loadGlb('airport.glb'),
      this.loadGlb('airport_outside_building_pack.glb'),
      this.loadGlb('lowpoly_buildings_and_structures_collection.glb'),
    ])
    if (airportResult.status === 'fulfilled') {
      assets.runway = prepareScenerySelection(airportResult.value.scene, ['parki2', 'parki'])
      disposeObject(airportResult.value.scene)
    }
    if (packResult.status === 'fulfilled') {
      const names = ['02.ControlTower', '03.AirplaneStairs', '04.Hangar', '06.Tunnel', '07.Modulo1', '07.Modulo2']
      names.forEach((name) => {
        assets.airport[name] = prepareScenerySelection(packResult.value.scene, [name])
      })
      disposeObject(packResult.value.scene)
    }
    if (lowpolyResult.status === 'fulfilled') {
      assets.lowpoly.house = prepareScenerySelection(lowpolyResult.value.scene, ['house1'])
      assets.lowpoly.barn = prepareScenerySelection(lowpolyResult.value.scene, ['barn1'])
      disposeObject(lowpolyResult.value.scene)
    }
    return assets
  }

  private buildWater() {
    const geometry = new THREE.PlaneGeometry(5200, 5200, 48, 48)
    geometry.rotateX(-Math.PI / 2)
    const material = new THREE.MeshPhysicalMaterial({
      color: this.mapConfig.water,
      roughness: 0.22,
      metalness: 0.12,
      transparent: true,
      opacity: 0.94,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    })
    this.water = new THREE.Mesh(geometry, material)
    this.water.position.set(0, 0, -1100)
    this.water.receiveShadow = true
    this.scene.add(this.water)
  }

  private buildCourse() {
    if (this.mode === 'training' && this.mapId === 'airfield') {
      this.buildTrainingCourse()
      return
    }
    this.buildAdvancedCourse()
  }

  private buildAdvancedCourse() {
    for (let index = 0; index < RING_COUNT; index += 1) {
      const group = new THREE.Group()
      const red = new THREE.MeshStandardMaterial({
        color: 0xf15a38,
        emissive: 0x6b1708,
        emissiveIntensity: 0.3,
        roughness: 0.38,
        metalness: 0.12,
        transparent: true,
      })
      const cream = new THREE.MeshStandardMaterial({
        color: 0xfff0d2,
        emissive: 0x6b5a35,
        emissiveIntensity: 0.16,
        roughness: 0.42,
        transparent: true,
      })
      const geometry = new THREE.TorusGeometry(17, 0.62, 8, 42, Math.PI)
      const first = new THREE.Mesh(geometry, red)
      const second = new THREE.Mesh(geometry, cream)
      second.rotation.z = Math.PI
      first.castShadow = true
      second.castShadow = true
      group.add(first, second)

      const glowMaterial = new THREE.MeshBasicMaterial({
        color: this.mapConfig.accent,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
      const glow = new THREE.Mesh(new THREE.TorusGeometry(17.8, 0.16, 6, 64), glowMaterial)
      group.add(glow)

      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.15),
        new THREE.MeshBasicMaterial({ color: this.mapConfig.accent }),
      )
      marker.position.y = 21.5
      group.add(marker)

      const point = this.coursePoint(index)
      group.position.copy(point)
      this.ringsGroup.add(group)
      this.rings.push({
        group,
        materials: [red, cream],
        glow: glowMaterial,
        marker,
        index,
        resolved: false,
        hit: false,
        mistake: 'none',
        resolvedAt: 0,
      })
    }
    if (this.mapId === 'skyline') this.buildCityBuildings()
  }

  private buildCityBuildings() {
    if (this.sceneryAssets.city.length === 0) return
    const random = seededRandom(24082012)
    const count = this.lowSpec ? 26 : 42
    for (let index = 0; index < count; index += 1) {
      const z = 70 - index * 47
      const routeIndex = Math.max(0, Math.round((-z - 100) / RING_SPACING))
      const side = index % 2 === 0 ? -1 : 1
      const x = courseX(this.mapId, routeIndex) + side * (92 + random() * 70)
      const prototype = this.sceneryAssets.city[index % this.sceneryAssets.city.length]
      const building = cloneSceneryObject(prototype)
      const size = new THREE.Box3().setFromObject(building).getSize(new THREE.Vector3())
      const targetHeight = 52 + random() * 82
      const scale = targetHeight / Math.max(1, size.y)
      building.scale.setScalar(scale)
      building.rotation.y = (random() - 0.5) * 0.55
      building.position.set(x, terrainHeight(this.mapId, x, z), z)
      building.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        child.castShadow = !this.lowSpec
        child.receiveShadow = true
      })
      building.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(building)
      this.buildingColliders.push({
        minX: box.min.x,
        maxX: box.max.x,
        minZ: box.min.z,
        maxZ: box.max.z,
        height: box.max.y,
      })
      this.obstacleGroup.add(building)
    }
  }

  private buildTrainingCourse() {
    this.runwayGroup = this.buildRunway(-40, 720, false)
    this.landingRunwayGroup = this.buildRunway(LANDING_RUNWAY_Z, 700, true)
    this.trainingGroup.add(this.runwayGroup, this.landingRunwayGroup)
    this.buildAirfieldProps()
    this.buildAirfieldProps(LANDING_RUNWAY_Z)

    const starShape = new THREE.Shape()
    for (let index = 0; index < 10; index += 1) {
      const angle = Math.PI / 2 + (index * Math.PI) / 5
      const radius = index % 2 === 0 ? 2.5 : 1.08
      const x = Math.cos(angle) * radius
      const y = Math.sin(angle) * radius
      if (index === 0) starShape.moveTo(x, y)
      else starShape.lineTo(x, y)
    }
    starShape.closePath()
    const starGeometry = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.5,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.12,
      bevelThickness: 0.12,
    })
    starGeometry.center()
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xd58a12,
      emissiveIntensity: 0.72,
      metalness: 0.55,
      roughness: 0.24,
    })
    const starCount = TRAINING_WAVES * STARS_PER_WAVE
    this.starMesh = new THREE.InstancedMesh(starGeometry, starMaterial, starCount)
    this.starMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.starMesh.castShadow = !this.lowSpec
    this.starMesh.frustumCulled = false
    this.trainingGroup.add(this.starMesh)

    for (let wave = 0; wave < TRAINING_WAVES; wave += 1) {
      const startZ = -430 - wave * 720
      for (let index = 0; index < STARS_PER_WAVE; index += 1) {
        const base = new THREE.Vector3(
          Math.sin(index * 0.48) * 19,
          53 + Math.sin(index * 0.62) * 7,
          startZ - index * 43,
        )
        this.trainingStars.push({
          base,
          position: base.clone(),
          collected: false,
          phase: index * 0.57,
          wave: wave + 1,
        })
      }
      for (let index = 0; index < BALLOONS_PER_WAVE; index += 1) {
        const base = new THREE.Vector3(
          38 + index * 5,
          24 + index * 2,
          startZ - 105 - index * 92,
        )
        const balloon = this.createBalloon(base, index)
        this.trainingBalloons.push(balloon)
        this.trainingGroup.add(balloon.group)
      }
    }
    this.updateTrainingObjects(0)
  }

  private buildRunway(centerZ: number, length: number, final: boolean) {
    const group = new THREE.Group()
    group.position.z = centerZ
    if (this.sceneryAssets.runway) {
      const asphalt = new THREE.MeshStandardMaterial({ color: 0x3f4b4d, roughness: 0.94, metalness: 0.02 })
      const runwayBase = new THREE.Mesh(new THREE.BoxGeometry(76, 0.35, length), asphalt)
      runwayBase.position.y = 0.16
      runwayBase.receiveShadow = true
      group.add(runwayBase)
      const runway = cloneSceneryObject(this.sceneryAssets.runway)
      const size = new THREE.Box3().setFromObject(runway).getSize(new THREE.Vector3())
      runway.scale.set(76 / Math.max(1, size.x), 1, length / Math.max(1, size.z))
      runway.position.y = 0.36
      runway.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        child.castShadow = false
        child.receiveShadow = true
      })
      group.add(runway)
      const lightGeometry = new THREE.SphereGeometry(0.42, this.lowSpec ? 5 : 7, this.lowSpec ? 4 : 5)
      const lightMaterial = new THREE.MeshBasicMaterial({ color: final ? 0x7ff0c1 : 0xffd166 })
      const lights = new THREE.InstancedMesh(lightGeometry, lightMaterial, 36)
      const dummy = new THREE.Object3D()
      let lightIndex = 0
      for (let index = 0; index < 18; index += 1) {
        for (const side of [-1, 1]) {
          dummy.position.set(side * 39.5, 0.75, -length / 2 + index * (length / 17))
          dummy.updateMatrix()
          lights.setMatrixAt(lightIndex++, dummy.matrix)
        }
      }
      group.add(lights)
      return group
    }
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x3f4b4d, roughness: 0.92, metalness: 0.02 })
    const paint = new THREE.MeshStandardMaterial({ color: 0xf4edd2, roughness: 0.8, emissive: 0x38352a, emissiveIntensity: 0.1 })
    const runway = new THREE.Mesh(new THREE.BoxGeometry(54, 0.45, length), asphalt)
    runway.position.y = 0.22
    runway.receiveShadow = true
    group.add(runway)

    const dashCount = Math.floor(length / 34)
    const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.05, 13), paint, dashCount)
    const dummy = new THREE.Object3D()
    for (let index = 0; index < dashCount; index += 1) {
      dummy.position.set(0, 0.48, -length / 2 + 20 + index * 34)
      dummy.updateMatrix()
      dashes.setMatrixAt(index, dummy.matrix)
    }
    group.add(dashes)

    const thresholds = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 0.06, 16), paint, 14)
    let thresholdIndex = 0
    for (const end of [-1, 1]) {
      for (let stripe = -3; stripe <= 3; stripe += 1) {
        dummy.position.set(stripe * 6.2, 0.5, end * (length / 2 - 24))
        dummy.updateMatrix()
        thresholds.setMatrixAt(thresholdIndex++, dummy.matrix)
      }
    }
    group.add(thresholds)

    const lightGeometry = new THREE.SphereGeometry(0.42, this.lowSpec ? 5 : 7, this.lowSpec ? 4 : 5)
    const lightMaterial = new THREE.MeshBasicMaterial({ color: final ? 0x7ff0c1 : 0xffd166 })
    const lights = new THREE.InstancedMesh(lightGeometry, lightMaterial, 36)
    let lightIndex = 0
    for (let index = 0; index < 18; index += 1) {
      for (const side of [-1, 1]) {
        dummy.position.set(side * 28.5, 0.75, -length / 2 + index * (length / 17))
        dummy.updateMatrix()
        lights.setMatrixAt(lightIndex++, dummy.matrix)
      }
    }
    group.add(lights)
    return group
  }

  private buildAirfieldProps(offsetZ = 0) {
    const grass = new THREE.MeshStandardMaterial({ color: 0x789d52, roughness: 1 })
    const wall = new THREE.MeshStandardMaterial({ color: 0xb7b7a1, roughness: 0.86 })
    const roof = new THREE.MeshStandardMaterial({ color: 0x63777a, roughness: 0.62, metalness: 0.22 })
    const dark = new THREE.MeshStandardMaterial({ color: 0x36484c, roughness: 0.66, metalness: 0.2 })

    const hangarPrototype = this.sceneryAssets.airport['04.Hangar']
    if (hangarPrototype) {
      for (const [x, z, scale] of [[88, 45, 1.25], [145, 5, 0.9], [-120, 95, 0.78]] as const) {
        const hangar = cloneSceneryObject(hangarPrototype)
        hangar.scale.setScalar(scale)
        hangar.position.set(x, 0, z + offsetZ)
        hangar.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return
          child.castShadow = !this.lowSpec
          child.receiveShadow = true
        })
        this.trainingGroup.add(hangar)
      }
    } else {
      for (const [x, z, width, depth, height] of [
        [88, 45, 44, 34, 15],
        [145, 5, 30, 26, 11],
        [-120, 95, 26, 22, 9],
      ] as const) {
        const hangar = new THREE.Group()
        const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), wall)
        body.position.y = height / 2
        body.castShadow = true
        body.receiveShadow = true
        hangar.add(body)
        const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.56, width * 0.56, depth, 12, 1, false, 0, Math.PI), roof)
        hangarRoof.rotation.x = Math.PI / 2
        hangarRoof.rotation.z = Math.PI / 2
        hangarRoof.position.y = height
        hangarRoof.scale.y = 0.55
        hangarRoof.castShadow = true
        hangar.add(hangarRoof)
        const door = new THREE.Mesh(new THREE.BoxGeometry(width * 0.62, height * 0.72, 0.4), dark)
        door.position.set(0, height * 0.36, depth / 2 + 0.25)
        hangar.add(door)
        hangar.position.set(x, 0, z + offsetZ)
        this.trainingGroup.add(hangar)
      }
    }

    const towerPrototype = this.sceneryAssets.airport['02.ControlTower']
    if (towerPrototype) {
      const tower = cloneSceneryObject(towerPrototype)
      tower.scale.setScalar(0.48)
      tower.position.set(-92, 0, -55 + offsetZ)
      tower.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        child.castShadow = !this.lowSpec
        child.receiveShadow = true
      })
      this.trainingGroup.add(tower)
    } else {
      const tower = new THREE.Group()
      const towerBody = new THREE.Mesh(new THREE.BoxGeometry(9, 28, 9), wall)
      towerBody.position.y = 14
      towerBody.castShadow = true
      tower.add(towerBody)
      const cab = new THREE.Mesh(new THREE.BoxGeometry(15, 7, 15), dark)
      cab.position.y = 30
      cab.castShadow = true
      tower.add(cab)
      const cabGlass = new THREE.Mesh(
        new THREE.BoxGeometry(15.4, 3.2, 15.4),
        new THREE.MeshStandardMaterial({ color: 0x8ed7df, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.72 }),
      )
      cabGlass.position.y = 31
      tower.add(cabGlass)
      const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(12, 5, 4), roof)
      towerRoof.rotation.y = Math.PI / 4
      towerRoof.position.y = 36
      tower.add(towerRoof)
      tower.position.set(-92, 0, -55 + offsetZ)
      this.trainingGroup.add(tower)
    }

    for (const [name, x, z, scale] of [
      ['house', -185, -170, 0.42],
      ['barn', 185, -230, 0.32],
      ['house', 205, 90, 0.36],
    ] as const) {
      const prototype = this.sceneryAssets.lowpoly[name]
      if (!prototype) continue
      const building = cloneSceneryObject(prototype)
      building.scale.setScalar(scale)
      building.position.set(x, 0, z + offsetZ)
      building.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        child.castShadow = !this.lowSpec
        child.receiveShadow = true
      })
      this.trainingGroup.add(building)
    }

    const windsockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 13, 7), dark)
    windsockPole.position.set(54, 6.5, -115 + offsetZ)
    this.trainingGroup.add(windsockPole)
    const windsock = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 6, 9, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xff8148, side: THREE.DoubleSide, roughness: 0.8 }),
    )
    windsock.rotation.z = -Math.PI / 2
    windsock.position.set(57, 12.5, -115 + offsetZ)
    this.trainingGroup.add(windsock)

    const pad = new THREE.Mesh(new THREE.BoxGeometry(170, 0.12, 230), grass)
    pad.position.set(80, 0.03, 40 + offsetZ)
    pad.receiveShadow = true
    this.trainingGroup.add(pad)
  }

  private createBalloon(base: THREE.Vector3, index: number): TrainingBalloon {
    const group = new THREE.Group()
    const colors = [0xf26b4f, 0xf4d35e, 0x5bc0be, 0xe78f5d, 0x8ecb7a]
    const envelopeMaterial = new THREE.MeshStandardMaterial({
      color: colors[index % colors.length],
      roughness: 0.72,
      metalness: 0.02,
      flatShading: true,
    })
    const envelope = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, this.lowSpec ? 10 : 14, this.lowSpec ? 7 : 10),
      envelopeMaterial,
    )
    envelope.scale.y = 1.22
    envelope.castShadow = !this.lowSpec
    group.add(envelope)
    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 2.3, 3.4),
      new THREE.MeshStandardMaterial({ color: 0x8a5d36, roughness: 0.9 }),
    )
    basket.position.y = -12.5
    basket.castShadow = !this.lowSpec
    group.add(basket)
    const ropeMaterial = new THREE.MeshStandardMaterial({ color: 0x5b4a38, roughness: 1 })
    const ropePoints = this.lowSpec ? [[-1.3, -1.3], [1.3, 1.3]] : [[-1.3, -1.3], [-1.3, 1.3], [1.3, -1.3], [1.3, 1.3]]
    for (const [x, z] of ropePoints) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 5.2, 5), ropeMaterial)
      rope.position.set(x, -9.6, z)
      group.add(rope)
    }
    group.position.copy(base)
    return {
      group,
      base,
      position: base.clone(),
      phase: index * 0.83,
      wave: 1,
      hit: false,
      envelopeMaterial,
    }
  }

  private coursePoint(index: number) {
    const x = courseX(this.mapId, index)
    const z = -100 - index * RING_SPACING
    return new THREE.Vector3(x, courseY(this.mapId, index), z)
  }

  private updateTiles(force = false) {
    const tileX = Math.floor(this.position.x / TILE_SIZE)
    const tileZ = Math.floor(this.position.z / TILE_SIZE)
    if (!force && tileX === this.lastTileX && tileZ === this.lastTileZ) return
    this.lastTileX = tileX
    this.lastTileZ = tileZ
    const needed = new Set<string>()
    for (let x = -1; x <= 1; x += 1) {
      for (let z = -1; z <= 1; z += 1) {
        needed.add(`${tileX + x},${tileZ + z}`)
      }
    }
    this.tiles.forEach((tile, key) => {
      if (!needed.has(key)) {
        this.world.remove(tile)
        disposeObject(tile)
        this.tiles.delete(key)
      }
    })
    needed.forEach((key) => {
      if (!this.tiles.has(key)) {
        const [x, z] = key.split(',').map(Number)
        const tile = this.buildTile(x, z)
        this.tiles.set(key, tile)
        this.world.add(tile)
      }
    })
  }

  private buildTile(tileX: number, tileZ: number) {
    const group = new THREE.Group()
    const segments = this.lowSpec ? 18 : this.mapId === 'airfield' ? 20 : 34
    const geometry = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE, segments, segments)
    geometry.rotateX(-Math.PI / 2)
    const positions = geometry.attributes.position
    const colors: number[] = []
    const low = new THREE.Color(this.mapConfig.groundLow)
    const high = new THREE.Color(this.mapConfig.groundHigh)
    const color = new THREE.Color()
    const random = seededRandom((tileX * 73856093) ^ (tileZ * 19349663))

    for (let index = 0; index < positions.count; index += 1) {
      const localX = positions.getX(index)
      const localZ = positions.getZ(index)
      const worldX = localX + tileX * TILE_SIZE
      const worldZ = localZ + tileZ * TILE_SIZE
      const height = terrainHeight(this.mapId, worldX, worldZ)
      positions.setY(index, height)
      const normalized = clamp(height / 105, 0, 1)
      color.copy(low).lerp(high, normalized)
      if (this.mapId === 'bay' && height < 4) color.set(0xcab980)
      if (this.mapId === 'canyon') {
        const stratum = 0.88 + (Math.floor(height / 13) % 3) * 0.065
        color.multiplyScalar(stratum)
      }
      const shade = 0.92 + random() * 0.15
      color.multiplyScalar(shade)
      colors.push(color.r, color.g, color.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.96,
      metalness: 0,
    })
    const terrain = new THREE.Mesh(geometry, material)
    terrain.position.set(tileX * TILE_SIZE, 0, tileZ * TILE_SIZE)
    terrain.receiveShadow = true
    group.add(terrain)

    this.addScenery(group, tileX, tileZ, random)
    this.addClouds(group, tileX, tileZ, random)
    return group
  }

  private addScenery(group: THREE.Group, tileX: number, tileZ: number, random: () => number) {
    const dummy = new THREE.Object3D()
    const worldOffsetX = tileX * TILE_SIZE
    const worldOffsetZ = tileZ * TILE_SIZE
    const nearCourse = (x: number, z: number, margin: number) => {
      if (this.mapId === 'airfield') return Math.abs(x) < 48
      const index = Math.round((-z - 100) / RING_SPACING)
      return Math.abs(x - courseX(this.mapId, index)) < margin
    }

    if (this.mapId === 'skyline') {
      if (this.sceneryAssets.city.length === 0) {
        const count = 38
        const buildings = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, 1, 1),
          new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.18 }),
          count,
        )
        const palette = [0x718b96, 0x536d7a, 0x8fa3a4, 0xaab3a4, 0x607b86, 0x91a0a0]
        let placed = 0
        let attempts = 0
        while (placed < count && attempts < count * 8) {
          attempts += 1
          const x = (random() - 0.5) * TILE_SIZE
          const z = (random() - 0.5) * TILE_SIZE
          const worldX = x + worldOffsetX
          const worldZ = z + worldOffsetZ
          if (nearCourse(worldX, worldZ, 42)) continue
          const ground = terrainHeight(this.mapId, worldX, worldZ)
          const width = 13 + random() * 21
          const depth = 13 + random() * 22
          const height = 24 + Math.pow(random(), 0.65) * 105
          dummy.position.set(x, ground + height / 2, z)
          dummy.scale.set(width, height, depth)
          dummy.rotation.set(0, 0, 0)
          dummy.updateMatrix()
          buildings.setMatrixAt(placed, dummy.matrix)
          buildings.setColorAt(placed, new THREE.Color(palette[Math.floor(random() * palette.length)]))
          placed += 1
        }
        buildings.count = placed
        buildings.castShadow = true
        buildings.receiveShadow = true
        group.add(buildings)
      }

      const roads = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0x3c4a4b, roughness: 0.9 }),
        4,
      )
      for (let index = 0; index < 4; index += 1) {
        const x = -270 + index * 180
        dummy.position.set(x, terrainHeight(this.mapId, x + worldOffsetX, worldOffsetZ) + 0.16, 0)
        dummy.scale.set(10, 0.22, TILE_SIZE)
        dummy.updateMatrix()
        roads.setMatrixAt(index, dummy.matrix)
      }
      roads.receiveShadow = true
      group.add(roads)
      return
    }

    const treeCount = this.lowSpec ? 32 : this.mapId === 'fields' ? 125 : this.mapId === 'canyon' ? 95 : 75
    const treePositions: { x: number; y: number; z: number; scale: number; rotation: number }[] = []
    let attempts = 0
    while (treePositions.length < treeCount && attempts < treeCount * 10) {
      attempts += 1
      const x = (random() - 0.5) * TILE_SIZE
      const z = (random() - 0.5) * TILE_SIZE
      const worldX = x + worldOffsetX
      const worldZ = z + worldOffsetZ
      const ground = terrainHeight(this.mapId, worldX, worldZ)
      if (ground < 2 || nearCourse(worldX, worldZ, 28)) continue
      treePositions.push({
        x,
        y: ground,
        z,
        scale: 0.7 + random() * 1.15,
        rotation: random() * Math.PI * 2,
      })
    }

    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.42, 0.62, 4.8, 6),
      new THREE.MeshStandardMaterial({ color: 0x71523a, roughness: 0.95 }),
      treePositions.length,
    )
    const crownGeometry = this.mapId === 'canyon'
      ? new THREE.ConeGeometry(3.2, 10, 7)
      : new THREE.IcosahedronGeometry(3.5, 0)
    const crownColor = this.mapId === 'canyon' ? 0x355c3d : this.mapId === 'bay' ? 0x3f8f5b : 0x568737
    const crowns = new THREE.InstancedMesh(
      crownGeometry,
      new THREE.MeshStandardMaterial({ color: crownColor, flatShading: true, roughness: 0.92 }),
      treePositions.length,
    )
    treePositions.forEach((tree, index) => {
      dummy.position.set(tree.x, tree.y + 2.4 * tree.scale, tree.z)
      dummy.scale.setScalar(tree.scale)
      dummy.rotation.set(0, tree.rotation, 0)
      dummy.updateMatrix()
      trunks.setMatrixAt(index, dummy.matrix)
      dummy.position.y = tree.y + (this.mapId === 'canyon' ? 7.2 : 6.2) * tree.scale
      dummy.scale.set(tree.scale, tree.scale * (this.mapId === 'canyon' ? 1.25 : 1), tree.scale)
      dummy.updateMatrix()
      crowns.setMatrixAt(index, dummy.matrix)
      crowns.setColorAt(index, new THREE.Color(crownColor).multiplyScalar(0.82 + random() * 0.32))
    })
    trunks.castShadow = true
    crowns.castShadow = true
    crowns.receiveShadow = true
    group.add(trunks, crowns)

    if (this.mapId === 'canyon' || this.mapId === 'bay') {
      const rocks = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(1, 0),
        new THREE.MeshStandardMaterial({ color: this.mapId === 'canyon' ? 0x9d5b40 : 0x8b9277, flatShading: true, roughness: 1 }),
        24,
      )
      for (let index = 0; index < 24; index += 1) {
        const x = (random() - 0.5) * TILE_SIZE
        const z = (random() - 0.5) * TILE_SIZE
        const worldX = x + worldOffsetX
        const worldZ = z + worldOffsetZ
        const ground = terrainHeight(this.mapId, worldX, worldZ)
        const scale = 2 + random() * 6
        dummy.position.set(x, ground + scale * 0.35, z)
        dummy.scale.set(scale, scale * 0.65, scale * (0.8 + random() * 0.5))
        dummy.rotation.set(random(), random() * Math.PI, random())
        dummy.updateMatrix()
        rocks.setMatrixAt(index, dummy.matrix)
      }
      rocks.castShadow = true
      rocks.receiveShadow = true
      group.add(rocks)
    }

    if (this.mapId === 'fields' || this.mapId === 'canyon') {
      const mountains = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1, 1, 8),
        new THREE.MeshStandardMaterial({ color: this.mapId === 'canyon' ? 0x9d5d43 : 0x779160, flatShading: true, roughness: 1 }),
        7,
      )
      for (let index = 0; index < 7; index += 1) {
        const angle = (index / 7) * Math.PI * 2 + random() * 0.35
        const radius = 250 + random() * 100
        const x = Math.cos(angle) * radius
        const z = Math.sin(angle) * radius
        const height = 75 + random() * 95
        dummy.position.set(x, terrainHeight(this.mapId, x + worldOffsetX, z + worldOffsetZ) + height / 2 - 5, z)
        dummy.scale.set(55 + random() * 55, height, 55 + random() * 55)
        dummy.rotation.set(0, random() * Math.PI, 0)
        dummy.updateMatrix()
        mountains.setMatrixAt(index, dummy.matrix)
      }
      group.add(mountains)
    }

    if ((this.mapId === 'fields' || this.mapId === 'bay') && this.sceneryAssets.lowpoly.house) {
      const count = this.lowSpec ? 2 : 4
      for (let index = 0; index < count; index += 1) {
        const x = (random() - 0.5) * TILE_SIZE
        const z = (random() - 0.5) * TILE_SIZE
        const worldX = x + worldOffsetX
        const worldZ = z + worldOffsetZ
        const ground = terrainHeight(this.mapId, worldX, worldZ)
        if (ground < 3 || nearCourse(worldX, worldZ, 55)) continue
        const prototype = index % 2 === 0 ? this.sceneryAssets.lowpoly.house : this.sceneryAssets.lowpoly.barn
        if (!prototype) continue
        const building = cloneSceneryObject(prototype)
        building.scale.setScalar(0.22 + random() * 0.16)
        building.rotation.y = random() * Math.PI * 2
        building.position.set(x, ground, z)
        building.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return
          child.castShadow = !this.lowSpec
          child.receiveShadow = true
        })
        group.add(building)
      }
    }
  }

  private addClouds(group: THREE.Group, tileX: number, tileZ: number, random: () => number) {
    const count = this.lowSpec ? 6 : 11
    const puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1,
        transparent: true,
        opacity: 0.86,
        flatShading: true,
        depthWrite: false,
      }),
      count * 3,
    )
    const dummy = new THREE.Object3D()
    for (let index = 0; index < count; index += 1) {
      const centerX = (random() - 0.5) * TILE_SIZE
      const centerZ = (random() - 0.5) * TILE_SIZE
      const centerY = 175 + random() * 75
      const scale = 10 + random() * 13
      for (let puff = 0; puff < 3; puff += 1) {
        dummy.position.set(
          centerX + (puff - 1) * scale * 0.95,
          centerY + (puff === 1 ? scale * 0.24 : 0),
          centerZ + (random() - 0.5) * scale * 0.45,
        )
        dummy.scale.set(scale * (puff === 1 ? 1.2 : 0.9), scale * 0.5, scale * 0.72)
        dummy.rotation.set(0, random() * Math.PI, 0)
        dummy.updateMatrix()
        puffs.setMatrixAt(index * 3 + puff, dummy.matrix)
      }
    }
    puffs.renderOrder = 2
    group.add(puffs)
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault()
    }
    this.keys.add(event.code)
  }

  private onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }

  private onBlur = () => {
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
  }

  private resize = () => {
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private readInput() {
    const keyboardRoll =
      (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) -
      (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0)
    const keyboardPitch =
      (this.keys.has('ArrowUp') || this.keys.has('KeyW') ? 1 : 0) -
      (this.keys.has('ArrowDown') || this.keys.has('KeyS') ? 1 : 0)
    const poseActive = this.poseEnabled && this.controlsRef.current.active
    const roll = clamp((keyboardRoll || this.virtualRoll || (poseActive ? this.controlsRef.current.roll : 0)) * this.sensitivity, -1, 1)
    const pitch = clamp((keyboardPitch || this.virtualPitch || (poseActive ? this.controlsRef.current.pitch : 0)) * this.sensitivity, -1, 1)
    return { roll, pitch }
  }

  private animate = (now: number) => {
    if (this.disposed) return
    const realDt = Math.max(0.001, (now - this.previousTime) / 1000)
    const dt = Math.min(0.05, realDt)
    this.previousTime = now
    this.worldTime += dt

    if (!this.qualityAdjusted && realDt < 0.25) {
      this.qualityElapsed += realDt
      this.qualityFrames += 1
      if (this.qualityElapsed >= 4) {
        const fps = this.qualityFrames / this.qualityElapsed
        if (fps < 34) {
          this.lowSpec = true
          this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1))
          this.renderer.shadowMap.enabled = false
          this.updateTiles(true)
          this.resize()
        }
        this.qualityAdjusted = true
      }
    }

    if (this.running && !this.paused) {
      this.updateFlight(dt, realDt)
    } else if (!this.paused && this.menuFlight) {
      this.updateMenuFlight(dt)
    }

    this.updateCamera(dt)
    this.updateRings()
    this.updateTrainingObjects(this.worldTime)
    this.updateBursts(dt)
    this.updateTiles()

    if (this.propeller) this.propeller.rotation.z += dt * (this.running ? 48 : 18)
    if (this.water) {
      this.water.position.y = Math.sin(this.worldTime * 0.55) * 0.16
      this.water.position.x = this.position.x
      this.water.position.z = this.position.z - 500
    }

    this.sunLight.position.set(this.position.x - 140, this.position.y + 230, this.position.z + 120)
    this.sunLight.target.position.copy(this.position)
    this.sky?.position.copy(this.camera.position)
    this.audio.update(this.speed, this.running && !this.paused)

    this.renderer.render(this.scene, this.camera)
    const requiredScenery = this.getSceneryKey()
    if (!this.readySent && (requiredScenery === 'none' || this.sceneryKey === requiredScenery)) {
      this.readySent = true
      this.callbacks.onReady()
    }
    if (now - this.lastStatsAt > 90) {
      this.lastStatsAt = now
      this.callbacks.onStats(this.getStats())
    }
    this.animationFrame = requestAnimationFrame(this.animate)
  }

  private updateMenuFlight(dt: number) {
    this.speed = damp(this.speed, 25, 2, dt)
    this.position.z -= this.speed * dt
    this.position.x = damp(this.position.x, Math.sin(this.worldTime * 0.17) * 28, 1.4, dt)
    const ground = terrainHeight(this.mapId, this.position.x, this.position.z)
    this.position.y = damp(this.position.y, Math.max(ground + 38, 54) + Math.sin(this.worldTime * 0.32) * 4, 1.8, dt)
    this.roll = damp(this.roll, -Math.sin(this.worldTime * 0.17) * 0.16, 2, dt)
    this.pitch = damp(this.pitch, Math.sin(this.worldTime * 0.23) * 0.035, 2, dt)
    if (this.position.z < -1250) this.position.z = 80
    this.applyPlaneTransform()
  }

  private updateFlight(dt: number, realDt: number) {
    this.elapsed += realDt
    if (this.mode === 'training') {
      this.updateTrainingFlight(dt, realDt)
    } else {
      this.updateAdvancedFlight(dt, realDt)
    }
  }

  private updateAdvancedFlight(dt: number, realDt: number) {
    const input = this.readInput()
    this.roll = damp(this.roll, input.roll * 0.82, 4.8, dt)
    this.pitch = damp(this.pitch, input.pitch * 0.43, 4.2, dt)
    this.speed = damp(this.speed, 36 + Math.min(8, this.elapsed * 0.035), 1.5, dt)

    const previousZ = this.position.z
    this.position.z -= this.speed * dt
    this.position.x += this.roll * 24 * dt
    this.position.y += Math.sin(this.pitch) * this.speed * 0.92 * dt

    const ground = terrainHeight(this.mapId, this.position.x, this.position.z)
    const ceiling = 220
    if (this.position.y < ground + 8) {
      this.position.y = damp(this.position.y, ground + 10, 9, dt)
      this.pitch = Math.max(this.pitch, 0.16)
      this.setWarning('TERRAIN · PULL UP', 0.7)
    }
    if (this.position.y > ceiling) {
      this.position.y = ceiling
      this.pitch = Math.min(this.pitch, 0)
      this.setWarning('CEILING · LEVEL OFF', 0.7)
    }
    if (Math.abs(this.position.x) > 285) {
      this.position.x = clamp(this.position.x, -285, 285)
      this.roll *= -0.25
      this.setWarning('AIRSPACE · TURN BACK', 0.8)
    }

    this.applyPlaneTransform()
    this.handlePauseGesture()
    if (this.finished) return
    this.checkBuildingCollision()
    if (this.finished) return
    this.checkRings(previousZ)
    if (this.finished) return
    if (this.advancedRoundResolved >= RINGS_PER_ROUND) this.completeAdvancedRound()
  }

  private updateTrainingFlight(dt: number, realDt: number) {
    const input = this.readInput()
    this.roll = damp(this.roll, input.roll * 0.82, 4.8, dt)
    this.pitch = damp(this.pitch, input.pitch * 0.43, 4.2, dt)
    this.trainingHitCooldown = Math.max(0, this.trainingHitCooldown - realDt)
    this.handlePauseGesture()

    if (this.trainingPhase === 'takeoff') {
      this.speed = damp(this.speed, 48, 0.58, dt)
      this.throttle = clamp((this.speed - 7) / 41, 0, 1)
      this.position.z -= this.speed * dt
      this.position.x = damp(this.position.x, input.roll * 13, 2.2, dt)
      this.position.y = 1.9
      if (this.speed >= TAKEOFF_SPEED) {
        if (input.pitch > 0.22) {
          this.trainingPhase = 'flight'
          this.position.y = 4.5
          this.pitch = 0.2
          this.setWarning('AIRBORNE · HOLD ARMS UP', 2.2)
          this.emit('AIRBORNE', 'Round 1 · collect the star line', 'good')
          this.audio.chime('ring')
        } else {
          this.setWarning('ROTATE · RAISE YOUR HANDS', 0.25)
        }
      }
      if (this.position.z < -335) this.finishTraining(false, 'Runway overrun')
      if (this.finished) {
        this.applyPlaneTransform()
        return
      }
      this.applyPlaneTransform()
      return
    }

    if (this.trainingPhase === 'flight') {
      this.speed = damp(this.speed, 43, 1.1, dt)
      this.throttle = 0.88
      this.position.z -= this.speed * dt
      this.position.x += this.roll * 23 * dt
      this.position.y += Math.sin(this.pitch) * this.speed * 0.88 * dt - 0.32 * dt
      this.position.x = clamp(this.position.x, -150, 150)
      this.position.y = Math.min(this.position.y, 170)
      if (this.position.y < 2.2) {
        this.finishTraining(false, 'Terrain strike')
        this.applyPlaneTransform()
        return
      }
      this.checkTrainingStars()
      if (this.finished) {
        this.applyPlaneTransform()
        return
      }
      this.checkTrainingBalloons()
      if (this.finished) {
        this.applyPlaneTransform()
        return
      }
      const waveEnd = -430 - (this.trainingWave - 1) * 720 - STARS_PER_WAVE * 43 - 70
      if (this.position.z < waveEnd) {
        if (this.trainingWave < TRAINING_WAVES) {
          this.completeTrainingRound()
        } else {
          this.trainingPhase = 'landing'
          this.speed = 38
          this.position.x = clamp(this.position.x, -18, 18)
          this.position.y = Math.min(this.position.y, 78)
          this.pitch = -0.03
          this.setWarning('FINAL APPROACH · LAND ON THE RUNWAY', 3)
          this.emit('FINAL APPROACH', 'Lower your arms and touch down on the far runway', 'neutral')
        }
      }
      this.applyPlaneTransform()
      return
    }

    if (this.trainingPhase === 'landing') {
      this.speed = damp(this.speed, 30, 0.28, dt)
      this.throttle = clamp(this.speed / 48, 0, 1)
      this.position.z -= this.speed * dt
      this.position.x = damp(this.position.x, input.roll * 18, 1.8, dt)
      this.pitch = damp(this.pitch, clamp(input.pitch * 0.16 - 0.035, -0.16, 0.06), 3, dt)
      const runwayStart = LANDING_RUNWAY_Z + 350
      const runwayEnd = LANDING_RUNWAY_Z - 350
      const distanceToRunway = Math.max(0, this.position.z - runwayStart)
      const controlAuthority = Math.min(7, distanceToRunway * 0.02)
      const glideAltitude = Math.max(2.1, 2.1 + distanceToRunway * 0.062 + input.pitch * controlAuthority)
      this.position.y = damp(this.position.y, glideAltitude, 1.15, dt)
      this.position.y = Math.min(this.position.y, 170)
      if (this.position.y <= 2.35) {
        const onRunway = this.position.z <= runwayStart && this.position.z >= runwayEnd && Math.abs(this.position.x) < 25
        const gentle = this.pitch > -0.22
        this.position.y = 2.1
        if (onRunway && gentle) this.finishTraining(true, 'Smooth landing')
        else this.finishTraining(false, onRunway ? 'Hard landing' : 'Missed the runway')
      } else if (this.position.z < runwayEnd - 20) {
        this.finishTraining(false, 'Landing runway overrun')
      }
      this.applyPlaneTransform()
    }
  }

  private handlePauseGesture() {
    if (this.controlsRef.current.pause && !this.pauseLatch) {
      this.pauseLatch = true
      this.callbacks.onPauseRequest()
    } else if (!this.controlsRef.current.pause) {
      this.pauseLatch = false
    }
  }

  private completeTrainingRound() {
    if (this.roundWaiting || this.finished) return
    this.roundWaiting = true
    this.running = false
    this.paused = true
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
    this.emit(`ROUND ${this.trainingWave} CLEAR`, 'Review your line, then continue when ready.', 'good')
    this.audio.chime('ring')
    this.callbacks.onRoundComplete(this.getStats())
  }

  private completeAdvancedRound() {
    if (this.roundWaiting || this.finished) return
    if (this.trainingWave >= TRAINING_WAVES) {
      this.finishAdvanced(true, 'All rings cleared')
      return
    }
    this.roundWaiting = true
    this.running = false
    this.paused = true
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
    this.emit(`ROUND ${this.trainingWave} CLEAR`, 'Next city block ready when you are.', 'good')
    this.audio.chime('ring')
    this.callbacks.onRoundComplete(this.getStats())
  }

  nextRound() {
    if (!this.roundWaiting || this.finished) return
    this.trainingWave += 1
    this.advancedRoundResolved = 0
    this.roundWaiting = false
    this.paused = false
    this.running = true
    this.previousTime = performance.now()
    this.emit(`ROUND ${this.trainingWave}`, this.mode === 'training' ? 'Follow the next star line.' : 'Thread the next five rings.', 'neutral')
    this.callbacks.onStats(this.getStats())
  }

  private checkBuildingCollision() {
    if (this.mapId !== 'skyline') return
    for (const building of this.buildingColliders) {
      if (this.position.y > building.height + 3) continue
      if (
        this.position.x > building.minX - 3 && this.position.x < building.maxX + 3 &&
        this.position.z > building.minZ - 3 && this.position.z < building.maxZ + 3
      ) {
        this.finishAdvanced(false, 'City building strike')
        return
      }
    }
  }

  private updateTrainingObjects(time: number) {
    if (!this.starMesh) return
    this.trainingStars.forEach((star, index) => {
      star.position.set(
        star.base.x + Math.sin(time * 0.95 + star.phase) * 5.5,
        star.base.y + Math.sin(time * 1.8 + star.phase) * 2.2,
        star.base.z,
      )
      this.starDummy.position.copy(star.position)
      this.starDummy.rotation.set(0, time * 1.9 + star.phase, Math.sin(time * 1.2 + star.phase) * 0.18)
      this.starDummy.scale.setScalar(star.collected ? 0 : 1)
      this.starDummy.updateMatrix()
      this.starMesh!.setMatrixAt(index, this.starDummy.matrix)
    })
    this.starMesh.instanceMatrix.needsUpdate = true
    this.trainingBalloons.forEach((balloon) => {
      balloon.position.set(
        balloon.base.x + Math.sin(time * 0.34 + balloon.phase) * 4,
        balloon.base.y + Math.sin(time * 0.82 + balloon.phase) * 2.2,
        balloon.base.z,
      )
      balloon.group.position.copy(balloon.position)
      balloon.group.rotation.y = Math.sin(time * 0.28 + balloon.phase) * 0.16
      balloon.group.rotation.z = balloon.hit ? damp(balloon.group.rotation.z, 0.35, 2, 0.016) : Math.sin(time * 0.42 + balloon.phase) * 0.035
    })
  }

  private checkTrainingStars() {
    this.trainingStars.forEach((star) => {
      if (star.collected || star.position.distanceToSquared(this.position) > 38) return
      star.collected = true
      this.trainingStarsCollected += 1
      this.combo += 1
      this.score += 100
      this.setWarning(`STAR ${this.trainingStarsCollected}/${this.trainingStars.length}`, 0.8)
      this.emit('STAR COLLECTED', `${this.trainingStarsCollected}/${this.trainingStars.length}`, 'coin')
      this.audio.chime('coin')
      this.spawnBurst(star.position, 0xffd166)
    })
    for (const star of this.trainingStars) {
      if (star.collected || this.position.z > star.position.z + 4) continue
      star.collected = true
      this.trainingMissedStars += 1
      this.combo = 0
      this.setWarning(`MISSED STAR ${this.trainingMissedStars}/3`, 1.2)
      this.emit('STAR MISSED', `${this.trainingMissedStars}/3 misses`, 'bad')
      this.audio.chime('miss')
      if (this.trainingMissedStars >= MAX_STRIKES) {
        this.finishTraining(false, 'Three stars missed')
        return
      }
    }
  }

  private checkTrainingBalloons() {
    if (this.trainingHitCooldown > 0) return
    for (const balloon of this.trainingBalloons) {
      if (balloon.hit) continue
      const dx = Math.abs(this.position.x - balloon.position.x)
      const dz = Math.abs(this.position.z - balloon.position.z)
      const dy = this.position.y - balloon.position.y
      if (dx < 10.5 && dz < 10.5 && dy > -14 && dy < 13.5) {
        balloon.hit = true
        balloon.envelopeMaterial.color.set(0x6b625b)
        this.trainingHits += 1
        this.trainingHitCooldown = 1.1
        this.combo = 0
        this.setWarning(`BALLOON HIT · ${this.trainingHits}/3`, 1.4)
        this.emit('BALLOON HIT', `${this.trainingHits}/3 hits · fly above them`, 'bad')
        this.audio.chime('miss')
        this.spawnBurst(balloon.position, 0xff775f)
        if (this.trainingHits >= MAX_STRIKES) this.finishTraining(false, 'Three balloon hits')
        break
      }
    }
  }

  private finishTraining(success: boolean, reason: string) {
    if (this.finished) return
    this.finished = true
    this.running = false
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
    this.trainingPhase = 'complete'
    this.emit(success ? 'TRAINING COMPLETE' : 'TRAINING ENDED', reason, success ? 'good' : 'bad')
    this.audio.chime(success ? 'finish' : 'miss')
    this.callbacks.onFinish({
      mode: this.mode,
      map: this.mapId,
      elapsed: this.elapsed,
      score: this.score,
      coins: 0,
      rings: 0,
      ringsTotal: 0,
      accuracy: this.trainingStarsCollected / Math.max(1, this.trainingStars.length),
      outcome: success ? 'complete' : 'failed',
      waves: this.trainingWave,
      stars: this.trainingStarsCollected,
      starsTotal: this.trainingStars.length,
      hits: this.trainingHits,
      missedStars: this.trainingMissedStars,
      missedRings: 0,
      reason,
    })
  }

  private applyPlaneTransform() {
    this.plane.position.copy(this.position)
    this.plane.rotation.order = 'YXZ'
    this.plane.rotation.set(this.pitch, -this.roll * 0.07, -this.roll)
  }

  private updateCamera(dt: number) {
    const targetPosition = new THREE.Vector3(
      this.position.x * 0.88,
      this.position.y + 6.1,
      this.position.z + 16.5,
    )
    this.camera.position.lerp(targetPosition, 1 - Math.exp(-4.6 * dt))
    const lookAt = new THREE.Vector3(
      this.position.x + this.roll * 8,
      this.position.y + 2.2 + this.pitch * 5,
      this.position.z - 31,
    )
    this.camera.lookAt(lookAt)
    const targetFov = 58 + Math.max(0, this.speed - 30) * 0.22
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = damp(this.camera.fov, targetFov, 2, dt)
      this.camera.updateProjectionMatrix()
    }
  }

  private checkRings(previousZ: number) {
    for (const ring of this.rings) {
      if (ring.resolved || previousZ <= ring.group.position.z || this.position.z > ring.group.position.z) continue
      ring.resolved = true
      ring.resolvedAt = this.worldTime
      this.advancedRoundResolved += 1
      const distance = Math.hypot(this.position.x - ring.group.position.x, this.position.y - ring.group.position.y)
      ring.hit = distance < 14.5
      ring.mistake = ring.hit ? 'none' : distance < 19.5 ? 'hit' : 'miss'
      if (ring.hit) {
        this.ringsPassed += 1
        this.combo += 1
        this.score += 250 + Math.min(250, this.combo * 25)
        this.emit('RING CLEARED', `+${250 + Math.min(250, this.combo * 25)} · ${this.combo}× chain`, 'good')
        this.audio.chime('ring')
        this.spawnBurst(ring.group.position, 0x7ff0c1)
      } else if (ring.mistake === 'hit') {
        this.advancedHitRings += 1
        this.combo = 0
        this.setWarning(`RING EDGE HIT · ${this.advancedHitRings + this.advancedMissedRings}/3`, 1.4)
        this.emit('RING EDGE HIT', 'Center the aircraft inside the ring.', 'bad')
        this.audio.chime('miss')
      } else {
        this.advancedMissedRings += 1
        this.combo = 0
        this.setWarning(`RING MISSED · ${this.advancedHitRings + this.advancedMissedRings}/3`, 1.4)
        this.emit('RING MISSED', 'Line up earlier and keep your wings level.', 'bad')
        this.audio.chime('miss')
      }
      if (this.advancedHitRings + this.advancedMissedRings >= MAX_STRIKES) {
        this.finishAdvanced(false, 'Three circle strikes · ring hits and misses')
        return
      }
    }
  }

  private updateRings() {
    const nextRing = this.rings.find((ring) => !ring.resolved)
    this.rings.forEach((ring) => {
      const isNext = ring === nextRing
      ring.glow.opacity = isNext ? 0.24 + Math.sin(this.worldTime * 3.2) * 0.12 : ring.resolved ? 0.05 : 0.1
      ring.marker.visible = isNext
      ring.marker.rotation.y = this.worldTime * 1.8
      ring.marker.position.y = 21.5 + Math.sin(this.worldTime * 2.4) * 0.8
      if (ring.resolved) {
        const age = this.worldTime - ring.resolvedAt
        const scale = 1 + Math.sin(Math.min(1, age) * Math.PI) * 0.13
        ring.group.scale.setScalar(scale)
        ring.materials.forEach((material) => {
          material.color.set(ring.hit ? 0x72e6ad : ring.mistake === 'hit' ? 0xffa15c : 0x7f6260)
          material.emissive.set(ring.hit ? 0x1b6f49 : ring.mistake === 'hit' ? 0x6b2f08 : 0x2b1515)
          material.opacity = Math.max(0.08, 0.82 - age * 0.45)
        })
      } else {
        ring.group.scale.setScalar(1)
        ring.materials.forEach((material) => { material.opacity = 1 })
      }
    })
  }

  private spawnBurst(position: THREE.Vector3, color: number) {
    for (let index = 0; index < 12; index += 1) {
      const geometry = new THREE.IcosahedronGeometry(0.42, 0)
      const material = new THREE.MeshBasicMaterial({ color, transparent: true })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.copy(position)
      const angle = (index / 12) * Math.PI * 2
      const velocity = new THREE.Vector3(Math.cos(angle) * (5 + Math.random() * 5), Math.sin(angle) * 5 + 3, (Math.random() - 0.5) * 8)
      const life = 0.7 + Math.random() * 0.35
      this.bursts.push({ mesh, velocity, life, maxLife: life })
      this.scene.add(mesh)
    }
  }

  private updateBursts(dt: number) {
    for (let index = this.bursts.length - 1; index >= 0; index -= 1) {
      const particle = this.bursts[index]
      particle.life -= dt
      particle.velocity.y -= 9 * dt
      particle.mesh.position.addScaledVector(particle.velocity, dt)
      particle.mesh.rotation.x += dt * 4
      particle.mesh.rotation.y += dt * 5
      const material = particle.mesh.material as THREE.MeshBasicMaterial
      material.opacity = Math.max(0, particle.life / particle.maxLife)
      particle.mesh.scale.setScalar(Math.max(0.1, particle.life / particle.maxLife))
      if (particle.life <= 0) {
        this.scene.remove(particle.mesh)
        particle.mesh.geometry.dispose()
        material.dispose()
        this.bursts.splice(index, 1)
      }
    }
  }

  private setWarning(text: string, duration: number) {
    this.warning = text
    this.warningUntil = this.worldTime + duration
  }

  private getStats(): GameStats {
    const progress = this.mode === 'training'
      ? clamp((-this.position.z + 220) / 3370, 0, 1)
      : clamp(this.ringsPassed / RING_COUNT, 0, 1)
    return {
      speed: Math.round(this.speed * 1.94384),
      altitude: Math.round(this.position.y * 3.28084),
      score: this.score,
      coins: 0,
      elapsed: this.elapsed,
      remaining: null,
      progress,
      rings: this.ringsPassed,
      ringsTotal: RING_COUNT,
      combo: this.combo,
      warning: this.warning && this.worldTime < this.warningUntil ? this.warning : null,
      roll: this.roll,
      pitch: this.pitch,
      trainingPhase: this.trainingPhase,
      wave: this.trainingWave,
      stars: this.trainingStarsCollected,
      starsTotal: this.trainingStars.length || TRAINING_WAVES * STARS_PER_WAVE,
      hits: this.mode === 'training' ? this.trainingHits : this.advancedHitRings,
      missedStars: this.trainingMissedStars,
      missedRings: this.advancedMissedRings,
      maxStrikes: MAX_STRIKES,
      throttle: this.throttle,
    }
  }

  private emit(text: string, detail: string, tone: GameEvent['tone']) {
    this.callbacks.onEvent({ id: ++this.eventId, text, detail, tone })
  }

  private finishAdvanced(success: boolean, reason: string) {
    if (this.finished) return
    this.finished = true
    this.running = false
    this.paused = false
    this.roundWaiting = false
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
    this.trainingPhase = 'complete'
    this.emit(success ? 'ADVANCED COMPLETE' : 'ADVANCED ENDED', reason, success ? 'good' : 'bad')
    this.audio.chime(success ? 'finish' : 'miss')
    this.callbacks.onFinish({
      mode: 'advanced',
      map: this.mapId,
      elapsed: this.elapsed,
      score: this.score,
      coins: 0,
      rings: this.ringsPassed,
      ringsTotal: RING_COUNT,
      accuracy: this.ringsPassed / RING_COUNT,
      outcome: success ? 'complete' : 'failed',
      waves: this.trainingWave,
      stars: 0,
      starsTotal: 0,
      hits: this.advancedHitRings,
      missedStars: 0,
      missedRings: this.advancedMissedRings,
      reason,
    })
  }

  configure(mapId: MapId, mode: ModeId) {
    this.mode = mode
    this.setMap(mapId)
    this.reset()
  }

  reset() {
    this.running = false
    this.paused = false
    this.finished = false
    this.menuFlight = false
    this.pauseLatch = false
    this.elapsed = 0
    this.score = 0
    this.ringsPassed = 0
    this.combo = 0
    this.trainingPhase = 'takeoff'
    this.trainingWave = 1
    this.trainingMissedStars = 0
    this.trainingStarsCollected = 0
    this.trainingHits = 0
    this.trainingHitCooldown = 0
    this.advancedMissedRings = 0
    this.advancedHitRings = 0
    this.advancedRoundResolved = 0
    this.roundWaiting = false
    this.throttle = 0
    this.speed = this.mode === 'training' ? 8 : 42
    this.roll = 0
    this.pitch = 0
    this.warning = null
    if (this.mode === 'training') this.position.set(0, 1.9, 220)
    else this.position.set(courseX(this.mapId, 0), courseY(this.mapId, 0), 35)
    this.rings.forEach((ring) => {
      ring.index = this.rings.indexOf(ring)
      ring.group.position.copy(this.coursePoint(ring.index))
      ring.group.scale.setScalar(1)
      ring.resolved = false
      ring.hit = false
      ring.mistake = 'none'
      ring.materials[0].color.set(0xf15a38)
      ring.materials[0].emissive.set(0x6b1708)
      ring.materials[0].opacity = 1
      ring.materials[1].color.set(0xfff0d2)
      ring.materials[1].emissive.set(0x6b5a35)
      ring.materials[1].opacity = 1
    })
    this.trainingStars.forEach((star) => { star.collected = false })
    const balloonColors = [0xf26b4f, 0xf4d35e, 0x5bc0be, 0xe78f5d, 0x8ecb7a]
    this.trainingBalloons.forEach((balloon, index) => {
      balloon.hit = false
      balloon.group.rotation.z = 0
      balloon.envelopeMaterial.color.set(balloonColors[index % balloonColors.length])
    })
    this.updateTrainingObjects(0)
    this.updateTiles(true)
    this.applyPlaneTransform()
    // Snap the chase camera after a reset so the aircraft starts perfectly centered.
    this.camera.position.set(this.position.x * 0.88, this.position.y + 6.1, this.position.z + 16.5)
    this.camera.lookAt(this.position.x, this.position.y + 2.2, this.position.z - 31)
    this.camera.updateProjectionMatrix()
    this.callbacks.onStats(this.getStats())
  }

  start() {
    this.audio.unlock()
    this.running = true
    this.paused = false
    this.finished = false
    this.roundWaiting = false
    this.menuFlight = false
    this.previousTime = performance.now()
  }

  pause() {
    this.paused = true
    this.keys.clear()
    this.virtualRoll = 0
    this.virtualPitch = 0
  }

  resume() {
    this.audio.unlock()
    this.paused = false
    this.previousTime = performance.now()
  }

  showMenu() {
    this.running = false
    this.paused = false
    this.finished = false
    this.menuFlight = true
    this.position.set(0, 58, 40)
  }

  setSensitivity(value: number) {
    this.sensitivity = value
  }

  setPoseEnabled(enabled: boolean) {
    this.poseEnabled = enabled
  }

  setSound(enabled: boolean) {
    this.soundEnabled = enabled
    this.audio.setEnabled(enabled)
  }

  unlockAudio() {
    this.audio.unlock()
    this.audio.setEnabled(this.soundEnabled)
  }

  setVirtualInput(roll: number, pitch: number) {
    this.virtualRoll = roll
    this.virtualPitch = pitch
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.animationFrame)
    window.removeEventListener('resize', this.resize)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.audio.dispose()
    this.bursts.forEach((burst) => disposeObject(burst.mesh))
    this.bursts = []
    this.tiles.forEach((tile) => disposeObject(tile))
    this.tiles.clear()
    this.ringsGroup.children.forEach((child) => disposeObject(child))
    this.trainingGroup.children.forEach((child) => disposeObject(child))
    this.obstacleGroup.children.forEach((child) => disposeObject(child))
    disposeSceneryAssets(this.sceneryAssets)
    this.sceneryAssets = emptySceneryAssets()
    if (this.water) disposeObject(this.water)
    if (this.sky) disposeObject(this.sky)
    this.skyTexture?.dispose()
    disposeObject(this.plane)
    this.renderer.dispose()
  }
}
