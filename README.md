# sukuna-dismantle

English | [简体中文](README.zh-CN.md)

A browser-based 3D hand-gesture sandbox inspired by Sukuna's net-style Dismantle (*Jujutsu Kaisen*). Point a webcam at your hand, form a two-finger sword gesture, and slash down to slice a Shinjuku office tower into irregular blocks.

Everything runs locally in the browser with no build step, no imported 3D models, and no external audio files. Textures, building geometry, slash shaders, and sound effects are all generated in code.

## Quick Start

Requirements: Python 3 and a modern Chromium/Firefox/Edge browser. Internet access is needed on load to fetch Three.js and MediaPipe Hands from jsDelivr.

```bash
git clone https://github.com/HbS66-pro/sukuna-dismantle.git
cd sukuna-dismantle
python server.py
```

On Windows, you can also double-click `启动.bat`.

`server.py` binds to an available local port starting at `18765`, disables response caching, and opens the page in your default browser. Do not open `index.html` directly via `file://`, as browsers block webcam access outside a local server context.

## Controls

1. Click **开启摄像头剑指** (Enable Webcam) and grant camera permission. First-time model loading takes about 2–4 seconds.
2. Hold your index and middle fingers straight and together while folding your ring and pinky fingers:
   - **Gray skeleton**: idle.
   - **Amber skeleton**: gesture detected, stabilizing (~130 ms) to ignore hand-raising motion.
   - **Red skeleton + fingertip ring**: armed.
3. Slash cleanly downward (or diagonally/horizontally) to trigger the net slash.
4. Without a webcam, press `Space` or click/drag on the viewport to cast. Press `R` to reset the building.

## Project Structure

| File | Role |
| --- | --- |
| `index.html`, `style.css` | Full-viewport WebGL container, HUD controls, webcam skeleton preview, and GPU-composited flash overlay |
| `js/scene.js` | Three.js Shinjuku street scene, procedural PBR office tower, custom GLSL slash shader, pre-built irregular fracture slices, and `InstancedMesh` pools for sparks and glass |
| `js/hand.js` | MediaPipe Hands tracking, perspective-invariant two-finger detection, three-state arming machine, and downward-slash trigger logic |
| `js/audio.js` | Procedural Web Audio synthesizer (rapid multi-slash bursts, brief silence, low-frequency collapse and glass shatter) |
| `js/main.js` | Connects scene, hand tracker, audio, keyboard/pointer fallbacks, and flash timing |
| `server.py`, `启动.bat` | Zero-dependency local HTTP server with automatic port selection |

## How It Works and Limits

- **Delayed collapse timing**: 18 skewed orthogonal slashes fire in randomized cross-axis order over ~0.20 s. Each blade renders via a custom GLSL `ShaderMaterial` using directional head-wipe, vertical pinch, tail-wipe, and anisotropic streak erosion. The tower stays intact until all slash visuals clear, holds for a 0.14 s silent beat, then swaps to pre-built irregular slices (`0 ms` allocation) and collapses.
- **Anti-misfire gesture pipeline**: Raising your hand into frame is filtered by a 130 ms stillness gate (`idle -> charging -> armed`). Triggering uses screen-height ratios (13% downward travel or 18% lateral/diagonal travel) plus a bottom-edge exit fallback so fast downward chops that leave the camera frame still register. Hand inference pauses for 950 ms during slash playback so 3D rendering keeps frame rate.
- **Scope and known limits**:
  - Single technique only (net-style Dismantle). Single-line arbitrary mesh slicing and domain expansion are not included in `v0.1.0`.
  - Only the center tower is destructible; surrounding buildings are static silhouettes.
  - Lighting and hand contrast affect MediaPipe accuracy; strong backlight reduces reliability.
  - Three.js (`0.160.0`) and MediaPipe Hands assets are loaded from `cdn.jsdelivr.net`, so offline use is not supported out of the box.

## License

[MIT](LICENSE)
