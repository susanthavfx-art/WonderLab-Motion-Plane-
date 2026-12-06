# UPDRAFT — Flight Club

A webcam-powered 3D flight game built with React, Three.js, and MediaPipe Pose. Your body is the controller: spread your arms, lean to bank, raise or lower your arms to climb and dive, and put both hands on your head to pause.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite. Camera access requires `https://` or `localhost`. The Arena preview is served over HTTPS and works directly.

Production build:

```bash
npm run build
npm run preview
```

## Controls

| Action | Webcam | Keyboard |
| --- | --- | --- |
| Start / fly level / resume | Hold both arms out | Enter to start |
| Bank left / right | Lean left / right | `A` / `D` or arrow keys |
| Climb / dive | Raise / lower both arms | `W` / `S` or arrow keys |
| Pause | Both hands on head | `Esc` or `P` |
| Select menu buttons | Hover a hand and hold | Click normally |

Stand roughly two meters from the camera with your shoulders, hands, and hips visible. Motion sensitivity can be adjusted in Settings.

## Modes

- **Time Trial** — clear all 14 rings and set a personal best.
- **Coin Rush** — collect as many coins as possible in 60 seconds.
- **Free Roam** — no timer and no score.

## Maps

- **Skyline Sprint** — fly between city towers.
- **Sunken Canyon** — follow a winding canyon route.
- **Windswept Fields** — open rolling countryside.
- **Driftwood Bay** — islands, coastline, and water.

## Privacy and assets

- Pose tracking runs locally in the browser. Video is never uploaded.
- MediaPipe Pose and its WASM/model assets are self-hosted in `public/mediapipe/pose/`.
- Aircraft model: **“Aircraft WW2 Spitfire” by mudroljub**, licensed under **CC BY 4.0**. Source: <https://sketchfab.com/3d-models/aircraft-ww2-spitfire-5bb0744e512f4c32bf140ae8d2a10ede>
- Terrain, scenery, interface, and map artwork are generated in code.
