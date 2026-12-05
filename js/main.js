import { ShinjukuScene } from './scene.js';
import { SwordHandTracker } from './hand.js';
import { SukunaAudio } from './audio.js';

const sceneContainer = document.getElementById('scene-container');
const impactOverlay = document.getElementById('impact-overlay');
const statusBanner = document.getElementById('status-banner');
const camPanel = document.getElementById('cam-panel');
const gestureLabel = document.getElementById('gesture-label');
const camPlaceholder = document.getElementById('cam-placeholder');
const videoEl = document.getElementById('webcam');
const handCanvas = document.getElementById('hand-canvas');

const btnCamera = document.getElementById('btn-camera');
const btnCast = document.getElementById('btn-cast');
const btnReset = document.getElementById('btn-reset');
const btnMute = document.getElementById('btn-mute');

const scene = new ShinjukuScene(sceneContainer);
const audio = new SukunaAudio();

let cameraRunning = false;
let impactTimers = [];

function setStatus(type, text) {
  statusBanner.textContent = text;
  statusBanner.classList.toggle('is-error', type === 'error');
}

/**
 * 零拷贝纯 GPU 顿帧叠层（对齐四段式节奏）：
 * 1) 0ms 起手极短锐白闪光
 * 2) 斩击消散后的 0.14s 真空期画面冷静清澈（突出完好大楼的紧绷留白）
 * 3) collapseDelayMs 大楼崩开瞬间：猛烈锐白 -> 猩红冲击暗角！
 */
function playImpactFrame(collapseDelayMs = 500) {
  impactTimers.forEach((t) => clearTimeout(t));
  impactTimers = [];

  impactOverlay.classList.remove('flash-active');
  impactOverlay.classList.add('flash-white');
  camPanel.classList.add('is-fired');
  gestureLabel.textContent = '斩击发动！';

  impactTimers.push(
    setTimeout(() => {
      impactOverlay.classList.remove('flash-white');
    }, 55)
  );

  // 静默结束、大楼瞬间崩开那一刹那触发强烈冲击
  impactTimers.push(
    setTimeout(() => {
      impactOverlay.classList.add('flash-white');
    }, Math.max(120, collapseDelayMs - 15))
  );

  impactTimers.push(
    setTimeout(() => {
      impactOverlay.classList.remove('flash-white');
      impactOverlay.classList.add('flash-active');
    }, Math.max(170, collapseDelayMs + 45))
  );

  impactTimers.push(
    setTimeout(() => {
      impactOverlay.classList.remove('flash-active');
      camPanel.classList.remove('is-fired');
      gestureLabel.textContent = cameraRunning ? '手势待机' : '未开启摄像头';
    }, Math.max(460, collapseDelayMs + 340))
  );
}

/**
 * 统一发动入口：手势 / 空格 / 点击画面都走这里
 */
function fireNetDismantle(tiltAngle = 0) {
  // 爆发与崩塌黄金窗口（0.95秒）暂停手部 AI 推理，让 3D 渲染与 GLSL 斩击丝滑满帧
  if (cameraRunning) {
    tracker.pauseInference(950);
  }
  const timing = scene.triggerNetDismantle(tiltAngle);
  audio.playSequentialNetDismantle(timing.audioOffsets, timing.vanishDelay, timing.collapseDelay);
  playImpactFrame(timing.collapseDelay * 1000);
}

// 初始化摄像头剑指识别器
const tracker = new SwordHandTracker({
  videoEl,
  canvasEl: handCanvas,
  onStatus(type, msg) {
    setStatus(type, msg);
    if (type === 'active') {
      cameraRunning = true;
      camPlaceholder.classList.add('hidden');
      btnCamera.textContent = '关闭摄像头';
      btnCamera.classList.add('active');
      gestureLabel.textContent = '手势待机';
    } else if (type === 'idle' || type === 'error') {
      cameraRunning = false;
      camPlaceholder.classList.remove('hidden');
      btnCamera.textContent = '开启摄像头剑指';
      btnCamera.classList.remove('active');
      gestureLabel.textContent = type === 'error' ? '摄像头异常' : '手势待机';
    }
  },
  onStateChange(state) {
    camPanel.classList.toggle('is-charging', state === 'charging');
    camPanel.classList.toggle('is-ready', state === 'armed');
    if (state === 'charging') {
      gestureLabel.textContent = '剑指起手 · 略稳一下';
    } else if (state === 'armed') {
      gestureLabel.textContent = '剑指就绪 · 快挥斩出';
      audio.playReadyTick();
    } else if (cameraRunning) {
      gestureLabel.textContent = '手势待机';
    }
  },
  onSlash({ angle }) {
    fireNetDismantle(angle);
  },
  onPointer(nx, ny) {
    scene.setPointerParallax(nx, ny);
  },
});

// 按钮交互
btnCamera.addEventListener('click', () => {
  if (cameraRunning) {
    tracker.stop();
  } else {
    tracker.start();
  }
});

btnCast.addEventListener('click', () => {
  fireNetDismantle((Math.random() - 0.5) * 0.45);
});

btnReset.addEventListener('click', () => {
  scene.resetTower();
});

let muted = false;
btnMute.addEventListener('click', () => {
  muted = !muted;
  audio.setMuted(muted);
  btnMute.textContent = muted ? '🔇' : '🔊';
});

// 鼠标点击/滑动兜底（支持无摄像头时直接测试）
let dragStart = null;
sceneContainer.addEventListener('pointerdown', (e) => {
  dragStart = { x: e.clientX, y: e.clientY };
});
sceneContainer.addEventListener('pointerup', (e) => {
  if (!dragStart) return;
  const dx = e.clientX - dragStart.x;
  const dy = e.clientY - dragStart.y;
  const angle = Math.hypot(dx, dy) > 18 ? Math.atan2(dy, dx) : (Math.random() - 0.5) * 0.4;
  dragStart = null;
  fireNetDismantle(angle);
});

// 鼠标移动微视差（未开摄像头时生效）
window.addEventListener('pointermove', (e) => {
  if (cameraRunning) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = 1 - (e.clientY / window.innerHeight) * 2;
  scene.setPointerParallax(nx, ny);
});

// 快捷键：Space 触发网状解，R 复原大楼
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    fireNetDismantle((Math.random() - 0.5) * 0.45);
  } else if (e.key === 'r' || e.key === 'R') {
    scene.resetTower();
  }
});
