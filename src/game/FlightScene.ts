import * as THREE from 'three'
import type { MutableRefObject } from 'react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  RING_COUNT,
  RING_SPACING,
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
} from '../types'

interface SceneCallbacks {
  onStats: (stats: GameStats) => void
  onEvent: (event: GameEvent) => void
  onFinish: (stats: FinishStats) => void
  onPauseRequest: () => void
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
  resolvedAt: number
}

interface CoinData {
  position: THREE.Vector3
  collected: boolean
  collectedAt: number
  phase: number
}

interface BurstParticle {
  mesh: THREE.Mesh
  velocity: THREE.Vector3
  life: number
  maxLife: number
}

const TILE_SIZE = 720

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
  private coins: CoinData[] = []
  private coinMesh: THREE.InstancedMesh | null = null
  private coinDummy = new THREE.Object3D()
  private bursts: BurstParticle[] = []
  private water: THREE.Mesh | null = null
  private sky: THREE.Mesh | null = null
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

  private position = new THREE.Vector3(0, 58, 40)
  private roll = 0
  private pitch = 0
  private speed = 36
  private elapsed = 0
  private score = 0
  private coinsCollected = 0
  private ringsPassed = 0
  private combo = 0
  private warning: string | null = null
  private warningUntil = 0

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

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 3200)
    this.camera.position.set(0, 65, 58)

    this.hemiLight = new THREE.HemisphereLight(0xd9efff, 0x5b6245, 2.25)
    this.scene.add(this.hemiLight)
    this.sunLight = new THREE.DirectionalLight(0xfff0cf, 3.1)
    this.sunLight.position.set(-140, 230, 120)
    this.sunLight.castShadow = true
    this.sunLight.shadow.mapSize.set(2048, 2048)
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
    this.scene.add(this.plane)
    this.buildSky()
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
    const geometry = new THREE.SphereGeometry(2600, 32, 18)
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(this.mapConfig.skyTop) },
        bottomColor: { value: new THREE.Color(this.mapConfig.skyBottom) },
        sunColor: { value: new THREE.Color(this.mapConfig.sun) },
        sunDirection: { value: new THREE.Vector3(-0.45, 0.42, -0.78).normalize() },
      },
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 sunColor;
        uniform vec3 sunDirection;
        varying vec3 vDirection;
        void main() {
          float h = smoothstep(-0.08, 0.72, vDirection.y);
          vec3 color = mix(bottomColor, topColor, h);
          float sun = max(dot(normalize(vDirection), sunDirection), 0.0);
          color += sunColor * pow(sun, 180.0) * 0.42;
          color += sunColor * smoothstep(0.9992, 0.9998, sun) * 1.5;
          float horizon = exp(-abs(vDirection.y) * 14.0);
          color = mix(color, bottomColor, horizon * 0.18);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    })
    this.sky = new THREE.Mesh(geometry, material)
    this.sky.renderOrder = -10
    this.scene.add(this.sky)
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
        if (this.disposed) return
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

    this.ringsGroup.children.forEach((child) => {
      this.ringsGroup.remove(child)
      disposeObject(child)
    })
    this.rings = []
    if (this.coinMesh) {
      this.scene.remove(this.coinMesh)
      disposeObject(this.coinMesh)
      this.coinMesh = null
    }
    this.coins = []
    this.buildCourse()
    this.updateTiles(true)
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
        resolvedAt: 0,
      })
    }

    const coinCount = 88
    const geometry = new THREE.CylinderGeometry(2.05, 2.05, 0.52, 18)
    geometry.rotateX(Math.PI / 2)
    const material = new THREE.MeshStandardMaterial({
      color: 0xffc94a,
      emissive: 0xb86b08,
      emissiveIntensity: 0.55,
      metalness: 0.78,
      roughness: 0.24,
    })
    this.coinMesh = new THREE.InstancedMesh(geometry, material, coinCount)
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.coinMesh.castShadow = true
    this.coinMesh.frustumCulled = false
    this.scene.add(this.coinMesh)

    for (let index = 0; index < coinCount; index += 1) {
      const courseIndex = index / 3
      const x = courseX(this.mapId, courseIndex) + Math.sin(index * 1.71) * 25
      const z = -65 - index * 29.5
      const y = Math.max(
        terrainHeight(this.mapId, x, z) + 18,
        courseY(this.mapId, courseIndex) + Math.sin(index * 0.88) * 11,
      )
      this.coins.push({
        position: new THREE.Vector3(x, y, z),
        collected: false,
        collectedAt: 0,
        phase: index * 0.73,
      })
    }
    this.updateCoins(0)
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
    const segments = 34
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
      const index = Math.round((-z - 100) / RING_SPACING)
      return Math.abs(x - courseX(this.mapId, index)) < margin
    }

    if (this.mapId === 'skyline') {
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

    const treeCount = this.mapId === 'fields' ? 125 : this.mapId === 'canyon' ? 95 : 75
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
  }

  private addClouds(group: THREE.Group, tileX: number, tileZ: number, random: () => number) {
    const count = 11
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

    if (this.running && !this.paused) {
      this.updateFlight(dt, realDt)
    } else if (!this.paused) {
      this.updateMenuFlight(dt)
    }

    this.updateCamera(dt)
    this.updateRings()
    this.updateCoins(this.worldTime)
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
    if (!this.readySent) {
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
    this.checkRings(previousZ)
    this.checkCoins()

    if (this.controlsRef.current.pause && !this.pauseLatch) {
      this.pauseLatch = true
      this.callbacks.onPauseRequest()
    } else if (!this.controlsRef.current.pause) {
      this.pauseLatch = false
    }

    if (this.mode === 'coins' && this.elapsed >= 60) {
      this.finish()
    } else if (this.mode === 'time' && this.ringsPassed === RING_COUNT && this.position.z < -100 - (RING_COUNT - 1) * RING_SPACING - 8) {
      this.finish()
    }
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
      const distance = Math.hypot(this.position.x - ring.group.position.x, this.position.y - ring.group.position.y)
      ring.hit = distance < 15.6
      if (ring.hit) {
        this.ringsPassed += 1
        this.combo += 1
        if (this.mode !== 'free') this.score += 250 + Math.min(250, this.combo * 25)
        this.emit('RING CLEARED', this.mode === 'free' ? 'Clean line.' : `+${250 + Math.min(250, this.combo * 25)} · ${this.combo}× chain`, 'good')
        this.audio.chime('ring')
        this.spawnBurst(ring.group.position, 0x7ff0c1)
      } else {
        this.combo = 0
        this.emit('RING MISSED', 'Settle your wings and try the next line.', 'bad')
        this.audio.chime('miss')
      }
    }
  }

  private checkCoins() {
    this.coins.forEach((coin) => {
      if (coin.collected || coin.position.distanceToSquared(this.position) > 34) return
      coin.collected = true
      coin.collectedAt = this.worldTime
      this.coinsCollected += 1
      this.combo += 1
      if (this.mode !== 'free') this.score += 50
      this.emit('COIN COLLECTED', this.mode === 'free' ? 'Nice grab.' : '+50', 'coin')
      this.audio.chime('coin')
      this.spawnBurst(coin.position, 0xffcf55)
    })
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
          material.color.set(ring.hit ? 0x72e6ad : 0x7f6260)
          material.emissive.set(ring.hit ? 0x1b6f49 : 0x2b1515)
          material.opacity = Math.max(0.08, 0.82 - age * 0.45)
        })
        if (this.mode === 'free' && age > 1.1) {
          ring.index += RING_COUNT
          ring.group.position.copy(this.coursePoint(ring.index))
          ring.group.scale.setScalar(1)
          ring.resolved = false
          ring.hit = false
          ring.materials[0].color.set(0xf15a38)
          ring.materials[0].emissive.set(0x6b1708)
          ring.materials[0].opacity = 1
          ring.materials[1].color.set(0xfff0d2)
          ring.materials[1].emissive.set(0x6b5a35)
          ring.materials[1].opacity = 1
        }
      } else {
        ring.group.scale.setScalar(1)
        ring.materials.forEach((material) => { material.opacity = 1 })
      }
    })
  }

  private updateCoins(time: number) {
    if (!this.coinMesh) return
    this.coins.forEach((coin, index) => {
      if (this.mode === 'free' && coin.collected && time - coin.collectedAt > 1.4) {
        coin.position.z -= 2600
        coin.position.x = courseX(this.mapId, (-coin.position.z - 65) / 29.5 / 3) + Math.sin(index * 1.71) * 25
        coin.position.y = Math.max(
          terrainHeight(this.mapId, coin.position.x, coin.position.z) + 18,
          courseY(this.mapId, (-coin.position.z - 65) / 29.5 / 3) + Math.sin(index * 0.88) * 11,
        )
        coin.collected = false
      }
      this.coinDummy.position.copy(coin.position)
      this.coinDummy.rotation.set(0, time * 2.3 + coin.phase, 0)
      this.coinDummy.scale.setScalar(coin.collected ? 0 : 1)
      this.coinDummy.updateMatrix()
      this.coinMesh!.setMatrixAt(index, this.coinDummy.matrix)
    })
    this.coinMesh.instanceMatrix.needsUpdate = true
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
    const progress = this.mode === 'time'
      ? clamp(this.ringsPassed / RING_COUNT, 0, 1)
      : this.mode === 'coins'
        ? clamp(this.elapsed / 60, 0, 1)
        : clamp((-this.position.z) / 1800, 0, 1)
    return {
      speed: Math.round(this.speed * 1.94384),
      altitude: Math.round(this.position.y * 3.28084),
      score: this.mode === 'free' ? 0 : this.score,
      coins: this.coinsCollected,
      elapsed: this.elapsed,
      remaining: this.mode === 'coins' ? Math.max(0, 60 - this.elapsed) : null,
      progress,
      rings: this.ringsPassed,
      ringsTotal: RING_COUNT,
      combo: this.combo,
      warning: this.warning && this.worldTime < this.warningUntil ? this.warning : null,
      roll: this.roll,
      pitch: this.pitch,
    }
  }

  private emit(text: string, detail: string, tone: GameEvent['tone']) {
    this.callbacks.onEvent({ id: ++this.eventId, text, detail, tone })
  }

  private finish() {
    if (this.finished) return
    this.finished = true
    this.running = false
    if (this.mode === 'time') {
      const timeBonus = Math.max(0, Math.round((75 - this.elapsed) * 100))
      this.score += timeBonus
      this.emit('COURSE COMPLETE', `Time bonus +${timeBonus}`, 'good')
    } else if (this.mode === 'coins') {
      this.emit('TIME UP', 'Final coin count locked in.', 'good')
    }
    this.audio.chime('finish')
    this.callbacks.onFinish({
      mode: this.mode,
      map: this.mapId,
      elapsed: this.elapsed,
      score: this.score,
      coins: this.coinsCollected,
      rings: this.ringsPassed,
      ringsTotal: RING_COUNT,
      accuracy: this.ringsPassed / RING_COUNT,
    })
  }

  configure(mapId: MapId, mode: ModeId) {
    const mapChanged = mapId !== this.mapId
    this.mode = mode
    if (mapChanged) this.setMap(mapId)
    this.reset()
  }

  reset() {
    this.running = false
    this.paused = false
    this.finished = false
    this.pauseLatch = false
    this.elapsed = 0
    this.score = 0
    this.coinsCollected = 0
    this.ringsPassed = 0
    this.combo = 0
    this.speed = 36
    this.roll = 0
    this.pitch = 0
    this.warning = null
    this.position.set(courseX(this.mapId, 0), courseY(this.mapId, 0), 35)
    this.rings.forEach((ring) => {
      ring.index = this.rings.indexOf(ring)
      ring.group.position.copy(this.coursePoint(ring.index))
      ring.group.scale.setScalar(1)
      ring.resolved = false
      ring.hit = false
      ring.materials[0].color.set(0xf15a38)
      ring.materials[0].emissive.set(0x6b1708)
      ring.materials[0].opacity = 1
      ring.materials[1].color.set(0xfff0d2)
      ring.materials[1].emissive.set(0x6b5a35)
      ring.materials[1].opacity = 1
    })
    this.coins.forEach((coin, index) => {
      const courseIndex = index / 3
      coin.position.set(
        courseX(this.mapId, courseIndex) + Math.sin(index * 1.71) * 25,
        Math.max(
          terrainHeight(this.mapId, courseX(this.mapId, courseIndex) + Math.sin(index * 1.71) * 25, -65 - index * 29.5) + 18,
          courseY(this.mapId, courseIndex) + Math.sin(index * 0.88) * 11,
        ),
        -65 - index * 29.5,
      )
      coin.collected = false
      coin.collectedAt = 0
    })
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
    this.tiles.forEach((tile) => disposeObject(tile))
    this.tiles.clear()
    this.ringsGroup.children.forEach((child) => disposeObject(child))
    if (this.coinMesh) disposeObject(this.coinMesh)
    if (this.water) disposeObject(this.water)
    if (this.sky) disposeObject(this.sky)
    disposeObject(this.plane)
    this.renderer.dispose()
  }
}
