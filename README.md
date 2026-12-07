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

There are two flight sessions, each split into three rounds. After every round, review your stats and choose **Next Round** when ready.

- **Training** — take off from Falcon Airfield, collect moving star lines, avoid balloons, and land on the far runway. Three missed stars end the flight. Three balloon hits also end the flight, independently of the star counter.
- **Advanced** — fly a precision ring course through the city or countryside. Three ring hits or misses end the flight. Ring-edge contact counts as a hit; flying wide counts as a miss. City buildings are solid obstacles.

Training uses automatic throttle. On keyboard, hold `W` or `↑` at rotate speed; lower your input to follow the landing glide. Webcam players raise both hands to take off and climb. Advanced starts airborne with manual bank, climb, and dive control.

## Maps

- **Skyline Sprint** — thread rings between detailed city buildings. Available in Advanced.
- **Sunken Canyon** — follow a winding canyon ring route. Available in Advanced.
- **Windswept Fields** — open rolling countryside with modeled houses and barns. Available in Advanced.
- **Driftwood Bay** — islands, coastline, water, and scattered buildings. Available in Advanced.
- **Training Grounds** — modeled runway markings, airport tower, hangars, houses, star lines, balloons, and a landing strip. Available in Training.

## Performance

The renderer automatically uses a lighter profile on low-core or low-memory devices: reduced pixel ratio, no antialiasing or dynamic shadows, simpler terrain, fewer trees/clouds, and fewer city buildings. Scenery models are loaded only for the relevant route and reused as prototypes. Training uses instanced stars and runway lights to keep draw calls modest.

## Privacy and assets

- Pose tracking runs locally in the browser. Video is never uploaded.
- MediaPipe Pose and its WASM/model assets are self-hosted in `public/mediapipe/pose/`.
- Aircraft model: **“Aircraft WW2 Spitfire” by mudroljub**, licensed under **CC BY 4.0**. Source: <https://sketchfab.com/3d-models/aircraft-ww2-spitfire-5bb0744e512f4c32bf140ae8d2a10ede>
- Airport/runway model: **“Airport” by nermin**, licensed under **CC BY 4.0**. Source: <https://sketchfab.com/3d-models/airport-734cef12f0a045df93fc8aa41401a123>
- Airport tower/hangar pack: **“Airport Outside Building Pack” by assetfactory**, licensed under the **Sketchfab Standard License**. Source: <https://sketchfab.com/3d-models/airport-outside-building-pack-31d5becbe2664f8a89dbf287e02ae214>
- City buildings: **“Buildings from Trainz Simulator 2012” by Mason**, licensed under **CC BY-NC 4.0**. Source: <https://sketchfab.com/3d-models/buildings-from-trainz-simulator-2012-df64ca205b774a019110bca76b2e75c7>
- Countryside buildings: **“Lowpoly Buildings and Structures Collection” by badd**, licensed under the **Sketchfab Standard License**. Source: <https://sketchfab.com/3d-models/lowpoly-buildings-and-structures-collection-fc1d689240af4d8d90bf0ed10307f454>
- Terrain, interface, and map artwork are generated in code.
- Training sky panorama is AI-generated and stored at `public/textures/training-sky.jpg`.
