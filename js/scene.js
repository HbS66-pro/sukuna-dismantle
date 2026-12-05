import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

/**
 * 业界动漫 VFX 级 GLSL 宿傩黑刃着色器：
 * - 纯数学高锐度梭形黑刃 + 银白/猩红发光外边（无限清晰无锯齿）
 * - 支持 Head Wipe（定向划出）+ Pinch（高速收细）+ Tail Wipe（尾端抽走）+ Streak Erosion（沿刃拉丝侵蚀断灭）
 */
const SLASH_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SLASH_FRAGMENT_SHADER = `
  varying vec2 vUv;
  uniform float uHead;      // 0 -> 1 刀头划出进度
  uniform float uTail;      // 0 -> 1 刀尾追赶抽走进度
  uniform float uPinch;     // 0 -> 1 刃身纵向高速捏细
  uniform float uErode;     // 0 -> 1 沿刀刃方向的拉丝侵蚀断灭
  uniform float uFlash;     // 收锋瞬间外缘压缩高光增强
  uniform float uDir;       // 1.0 从左到右划出，-1.0 从右到左划出
  uniform float uSeed;      // 每道斩击独立随机拉丝种子
  uniform float uCoreMode;  // 0.0 = 漆黑刃心(图1/4), 1.0 = 炽白撕裂主刃(4K截图)
  uniform vec3 uEdgeColor;  // 外缘发光色
  uniform vec3 uRimColor;   // 内锋线高亮色

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // 支持正反向划出与尾端抽走
    float u = uDir > 0.0 ? vUv.x : (1.0 - vUv.x);
    float v = abs(vUv.y - 0.5) * 2.0; // 0 = 刃心中心，1 = 边缘

    // 1. 定向 Head Wipe & Tail Wipe（锐利斜切感，不软塌塌）
    float headMask = 1.0 - smoothstep(uHead - 0.10, uHead + 0.015, u);
    float tailMask = smoothstep(uTail - 0.02, uTail + 0.16, u);
    float alongMask = headMask * tailMask;
    if (alongMask <= 0.005) discard;

    // 2. 两头极其尖锐的梭形刃轮廓（随 uPinch 高速收细成剃刀弦线）
    float activeSpan = max(0.06, uHead - uTail);
    float localU = clamp((u - uTail) / activeSpan, 0.0, 1.0);
    float taper = pow(max(0.0001, sin(localU * 3.14159265)), 0.72);
    float pinchScale = mix(1.0, 0.14, uPinch);
    float bladeHalfW = max(0.008, taper * pinchScale);

    // 3. 沿刀刃方向的拉丝噪波侵蚀（Anisotropic Streak Erosion）
    float streak1 = valueNoise(vec2(u * 5.5 + uSeed * 13.7, vUv.y * 26.0 + uSeed * 4.1));
    float streak2 = valueNoise(vec2(u * 14.0 - uSeed * 7.3, vUv.y * 12.0));
    float streak = streak1 * 0.68 + streak2 * 0.32;

    // 侵蚀把刀痕拉成锐利断丝，并随 uErode 干脆切穿消失
    float erodeCut = uErode * 1.15;
    float radial = v / bladeHalfW;
    float shapeVal = (1.0 - radial) + (streak - 0.45) * (0.28 + uErode * 0.55);

    if (shapeVal < erodeCut) discard;

    // 硬朗的动漫赛璐璐切边（绝非糊糊的半透明淡出）
    float alpha = smoothstep(erodeCut, erodeCut + 0.14, shapeVal) * alongMask;

    // 核心刃心（黑刃模式：漆黑锐芯；炽白撕裂模式：纯白高曝芯+锯齿拉丝边）
    float coreThresh = mix(0.46, 0.85, uPinch);
    float coreMask = smoothstep(coreThresh, coreThresh + 0.14, (1.0 - radial) - erodeCut * 0.45);

    float erodeRim = 1.0 - smoothstep(erodeCut, erodeCut + 0.24, shapeVal);
    float rimMask = smoothstep(0.18, 0.55, 1.0 - radial);

    vec3 glowCol = mix(uEdgeColor, uRimColor, rimMask * 0.72 + erodeRim * 0.65);
    glowCol *= (1.15 + uFlash * 1.35 + erodeRim * 0.85);

    vec3 coreCol = mix(vec3(0.015, 0.015, 0.025), vec3(1.0, 1.0, 1.0), uCoreMode);
    vec3 finalColor = mix(glowCol, coreCol, coreMask);

    gl_FragColor = vec4(finalColor, clamp(alpha, 0.0, 1.0));
  }
`;

function createSlashShaderMaterial(variant = 'silver', dir = 1.0, seed = 0.5) {
  const isCrimson = variant === 'crimson';
  const isWhite = variant === 'white';
  return new THREE.ShaderMaterial({
    vertexShader: SLASH_VERTEX_SHADER,
    fragmentShader: SLASH_FRAGMENT_SHADER,
    uniforms: {
      uHead: { value: 0.0 },
      uTail: { value: 0.0 },
      uPinch: { value: 0.0 },
      uErode: { value: 0.0 },
      uFlash: { value: 0.0 },
      uDir: { value: dir },
      uSeed: { value: seed },
      uCoreMode: { value: isWhite ? 1.0 : 0.0 },
      uEdgeColor: {
        value: new THREE.Color(isWhite ? '#d2f0eb' : isCrimson ? '#ff2428' : '#b8d0f5'),
      },
      uRimColor: {
        value: new THREE.Color(isWhite ? '#ffffff' : isCrimson ? '#ffbb96' : '#ffffff'),
      },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
}

/**
 * 新宿高端写字楼 PBR 三贴图组（512x1024 兼顾高清细节与极速显存带宽）
 */
function createMainTowerFacadeSet() {
  const width = 512;
  const height = 1024;
  const cols = 10;
  const rows = 24;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = width;
  emCanvas.height = height;
  const ectx = emCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rctx = roughCanvas.getContext('2d');

  ctx.fillStyle = '#181e2a';
  ctx.fillRect(0, 0, width, height);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, width, height);

  const padX = 14;
  const padTop = 18;
  const lobbyH = 88;
  const usableH = height - padTop - lobbyH;
  const cellW = (width - padX * 2) / cols;
  const cellH = usableH / rows;

  const mechRows = new Set([7, 16]);

  for (let r = 0; r < rows; r++) {
    const rowY = padTop + r * cellH;

    if (mechRows.has(r)) {
      ctx.fillStyle = '#121620';
      ctx.fillRect(0, rowY, width, cellH);
      for (let ly = rowY + 3; ly < rowY + cellH - 2; ly += 4) {
        ctx.fillStyle = '#202838';
        ctx.fillRect(padX, ly, width - padX * 2, 1.5);
      }
      ctx.fillStyle = 'rgba(170, 200, 235, 0.28)';
      ctx.fillRect(padX, rowY + 1, width - padX * 2, 2);
      ectx.fillStyle = 'rgba(130, 175, 225, 0.45)';
      ectx.fillRect(padX, rowY + 1, width - padX * 2, 2);
      continue;
    }

    const floorSeed = Math.sin(r * 91.7 + 13.3) * 43758.5453;
    const floorLitBias = (floorSeed - Math.floor(floorSeed)) * 0.55;

    for (let c = 0; c < cols; c++) {
      const x = padX + c * cellW + 2.5;
      const y = rowY + 3;
      const w = cellW - 5;
      const h = cellH - 6.5;

      ctx.fillStyle = '#242d3e';
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

      rctx.fillStyle = '#222222';
      rctx.fillRect(x, y, w, h);

      const s = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
      const n = s - Math.floor(s);
      const isLit = n < (0.16 + floorLitBias);

      if (isLit) {
        const isWarm = (n * 17) % 1 < 0.42;
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        const eGrad = ectx.createLinearGradient(x, y, x, y + h);
        if (isWarm) {
          grad.addColorStop(0, '#ffe4be');
          grad.addColorStop(0.45, '#e8ae72');
          grad.addColorStop(1, '#7a5234');
          eGrad.addColorStop(0, '#ffcf96');
          eGrad.addColorStop(0.5, '#b8763e');
          eGrad.addColorStop(1, '#3d2412');
        } else {
          grad.addColorStop(0, '#dcf0ff');
          grad.addColorStop(0.45, '#89b4d8');
          grad.addColorStop(1, '#3d5874');
          eGrad.addColorStop(0, '#b8e0ff');
          eGrad.addColorStop(0.5, '#5b8cb5');
          eGrad.addColorStop(1, '#1d3044');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        ectx.fillStyle = eGrad;
        ectx.fillRect(x, y, w, h);

        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(x + 3, y + 2, w - 6, 2);
        ectx.fillStyle = 'rgba(255,255,255,0.85)';
        ectx.fillRect(x + 3, y + 2, w - 6, 2);

        if ((r + c) % 3 === 0) {
          ctx.fillStyle = 'rgba(18, 22, 32, 0.45)';
          ctx.fillRect(x, y + h * 0.62, w, h * 0.38);
          ectx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ectx.fillRect(x, y + h * 0.62, w, h * 0.38);
        }
      } else {
        const skyT = r / rows;
        const grad = ctx.createLinearGradient(x, y, x + w, y + h);
        if (skyT < 0.45) {
          grad.addColorStop(0, '#3e5370');
          grad.addColorStop(0.55, '#26354a');
          grad.addColorStop(1, '#182230');
        } else {
          grad.addColorStop(0, '#504258');
          grad.addColorStop(0.5, '#2d374c');
          grad.addColorStop(1, '#18202e');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
      }

      ctx.fillStyle = 'rgba(15, 20, 30, 0.48)';
      ctx.fillRect(x + w * 0.5 - 0.5, y, 1, h);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w * 0.65, y);
      ctx.lineTo(x, y + h * 0.55);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#131722';
    ctx.fillRect(0, rowY - 1, width, 2.5);
  }

  const lobbyY = height - lobbyH;
  ctx.fillStyle = '#12151e';
  ctx.fillRect(0, lobbyY, width, lobbyH);

  const lobGrad = ctx.createLinearGradient(0, lobbyY + 7, 0, height);
  lobGrad.addColorStop(0, '#ffdfa8');
  lobGrad.addColorStop(0.35, '#d69959');
  lobGrad.addColorStop(1, '#4c3222');
  ctx.fillStyle = lobGrad;
  ctx.fillRect(padX, lobbyY + 7, width - padX * 2, lobbyH - 9);

  const lobEm = ectx.createLinearGradient(0, lobbyY + 7, 0, height);
  lobEm.addColorStop(0, '#ffd490');
  lobEm.addColorStop(0.45, '#a86932');
  lobEm.addColorStop(1, '#26160c');
  ectx.fillStyle = lobEm;
  ectx.fillRect(padX, lobbyY + 7, width - padX * 2, lobbyH - 9);
  rctx.fillStyle = '#1a1a1a';
  rctx.fillRect(padX, lobbyY + 7, width - padX * 2, lobbyH - 9);

  for (let i = 0; i <= 5; i++) {
    const px = padX + ((width - padX * 2) / 5) * i;
    ctx.fillStyle = '#1a1f2b';
    ctx.fillRect(px - 6, lobbyY, 12, lobbyH);
    ectx.fillStyle = '#000000';
    ectx.fillRect(px - 6, lobbyY, 12, lobbyH);
    rctx.fillStyle = '#b0b0b0';
    rctx.fillRect(px - 6, lobbyY, 12, lobbyH);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  return { map, emissiveMap, roughnessMap };
}

function createVerticalSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#0e1d36');
  grad.addColorStop(0.5, '#132a4f');
  grad.addColorStop(1, '#0c182e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 512);

  ctx.strokeStyle = '#6ec6ff';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 112, 496);

  ctx.fillStyle = '#eef7ff';
  ctx.shadowColor = '#4db8ff';
  ctx.shadowBlur = 16;
  ctx.font = 'bold 62px "Microsoft YaHei", "Yu Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ['新', '宿', 'ビ', 'ル'].forEach((ch, idx) => {
    ctx.fillText(ch, 64, 96 + idx * 105);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLobbySignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111622';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = 'rgba(255, 212, 148, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 504, 88);

  ctx.fillStyle = '#ffe9c4';
  ctx.font = '600 32px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SHINJUKU CENTRAL TOWER', 256, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFacadeTexture({
  width = 256,
  height = 512,
  cols = 6,
  rows = 16,
  bgColor = '#0e1118',
  frameColor = '#151924',
  glassBase = '#18202e',
  litRatio = 0.18,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  const padX = width * 0.03;
  const padY = height * 0.02;
  const cellW = (width - padX * 2) / cols;
  const cellH = (height - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * cellW + 3;
      const y = padY + r * cellH + 4;
      const w = cellW - 6;
      const h = cellH - 8;
      ctx.fillStyle = frameColor;
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

      const rand = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
      const n = rand - Math.floor(rand);
      ctx.fillStyle = n < litRatio ? (n < litRatio * 0.45 ? '#caa074' : '#7ea2c2') : glassBase;
      ctx.fillRect(x, y, w, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCutFaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#24262d';
  ctx.fillRect(0, 0, 128, 128);

  for (let i = 0; i < 800; i++) {
    const v = 24 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  ctx.strokeStyle = 'rgba(10, 10, 14, 0.75)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 120, 120);

  const edge = ctx.createLinearGradient(0, 0, 128, 128);
  edge.addColorStop(0, 'rgba(255, 55, 35, 0.22)');
  edge.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  edge.addColorStop(1, 'rgba(255, 55, 35, 0.22)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#181a20';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1200; i++) {
    const v = 18 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  ctx.fillStyle = 'rgba(220, 175, 80, 0.65)';
  ctx.fillRect(125, 0, 2, 256);
  ctx.fillRect(129, 0, 2, 256);

  ctx.fillStyle = 'rgba(210, 215, 225, 0.45)';
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(70, y, 3, 17);
    ctx.fillRect(183, y, 3, 17);
  }
  ctx.fillStyle = 'rgba(225, 228, 235, 0.55)';
  for (let x = 40; x < 216; x += 13) {
    ctx.fillRect(x, 210, 7, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrossSparkTexture() {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  const c = s / 2;

  const rad = ctx.createRadialGradient(c, c, 2, c, c, s * 0.44);
  rad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  rad.addColorStop(0.22, 'rgba(255, 130, 50, 0.85)');
  rad.addColorStop(0.55, 'rgba(230, 28, 30, 0.35)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, s, s);

  const drawRay = (angle, len, thick, color) => {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -thick, len, 0);
    ctx.quadraticCurveTo(0, thick, -len, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  };

  drawRay(0, 60, 7, 'rgba(255, 110, 40, 0.88)');
  drawRay(Math.PI / 2, 60, 7, 'rgba(255, 110, 40, 0.88)');
  drawRay(0, 55, 3, '#ffffff');
  drawRay(Math.PI / 2, 55, 3, '#ffffff');
  drawRay(Math.PI / 4, 28, 2.5, 'rgba(255, 220, 170, 0.75)');
  drawRay(-Math.PI / 4, 28, 2.5, 'rgba(255, 220, 170, 0.75)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCloudTexture(crimson = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  if (crimson) {
    grad.addColorStop(0, 'rgba(255, 125, 45, 0.88)');
    grad.addColorStop(0.4, 'rgba(220, 35, 22, 0.62)');
    grad.addColorStop(0.75, 'rgba(90, 12, 16, 0.25)');
    grad.addColorStop(1, 'rgba(20, 5, 8, 0)');
  } else {
    grad.addColorStop(0, 'rgba(200, 195, 196, 0.72)');
    grad.addColorStop(0.5, 'rgba(115, 110, 118, 0.36)');
    grad.addColorStop(1, 'rgba(45, 42, 50, 0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createIrregularCuts(count, jitter = 0.34) {
  const pts = [0];
  for (let i = 1; i < count; i++) {
    const base = i / count;
    const step = 1 / count;
    const offset = (Math.random() - 0.5) * 2 * step * jitter;
    pts.push(Math.max(pts[i - 1] + step * 0.42, Math.min(0.95, base + offset)));
  }
  pts.push(1);
  return pts;
}

function setSlicedBoxUV(geometry, u0, u1, v0, v1) {
  const uv = geometry.attributes.uv;
  const applyFace = (faceIndex, a0, a1, b0, b1) => {
    const base = faceIndex * 4;
    uv.setXY(base + 0, a0, b1);
    uv.setXY(base + 1, a1, b1);
    uv.setXY(base + 2, a0, b0);
    uv.setXY(base + 3, a1, b0);
  };
  applyFace(4, u0, u1, v0, v1);
  applyFace(5, 1 - u1, 1 - u0, v0, v1);
  applyFace(0, u0, u1, v0, v1);
  applyFace(1, u0, u1, v0, v1);
  uv.needsUpdate = true;
}

export class ShinjukuScene {
  constructor(container) {
    this.container = container;

    this.towerConfig = {
      width: 14,
      height: 36,
      depth: 12,
      posX: 0,
      posZ: -26,
      nx: 3,
      ny: 7,
      nz: 2,
    };

    // 状态: 'intact' | 'slashing' | 'collapsing'
    // 严格遵守：斩击特效全部收锋消失 -> 0.14s 完好真空静默 -> 瞬间从完好状态崩开！
    this.towerState = 'intact';
    this.stateTimer = 0;
    this.silentBeatDuration = 0.14; // 斩击全消后的致命静默留白

    this.baseCamPos = new THREE.Vector3(0, 7.5, 16.5);
    this.baseLookAt = new THREE.Vector3(0, 15.5, -26);
    this.pointerTarget = { x: 0, y: 0 };
    this.shakeIntensity = 0;

    this.slices = [];
    this.attachmentData = [];
    this.beaconMesh = null;

    this.pendingSlashes = [];
    this.shaderSlashes = [];   // 正在执行 GLSL HeadWipe -> Pinch -> TailWipe+Erosion 的黑刃
    this.crossFlashes = [];
    this.dustPuffs = [];
    this.currentTiltAngle = 0;
    this.collapseScheduledAt = null;
    this.sequenceClock = 0;

    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this._unitPlaneGeo = new THREE.PlaneGeometry(1, 1);

    this._initRenderer();
    this._initSceneAndLights();
    this._initEnvironment();
    this._initParticlePools();
    this._initMainTower();

    this.clock = new THREE.Clock();
    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);

    // 预热编译：包括切块与自定义 GLSL 斩击着色器，确保首刀零卡顿
    const warmMat = createSlashShaderMaterial('silver', 1.0, 0.5);
    const warmMesh = new THREE.Mesh(this._unitPlaneGeo, warmMat);
    warmMesh.position.set(0, -999, 0);
    this.scene.add(warmMesh);
    this.fracturedGroup.visible = true;
    this.renderer.compile(this.scene, this.camera);
    this.fracturedGroup.visible = false;
    this.scene.remove(warmMesh);
    warmMat.dispose();

    this._animate = this._animate.bind(this);
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);
  }

  _initSceneAndLights() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#12131b');
    this.scene.fog = new THREE.FogExp2('#181620', 0.0115);

    this.camera = new THREE.PerspectiveCamera(
      52,
      this.container.clientWidth / this.container.clientHeight,
      0.2,
      260
    );
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(this.baseLookAt);

    const hemi = new THREE.HemisphereLight('#7887a8', '#221b22', 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#ffbe99', 1.85);
    sun.position.set(28, 44, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(512, 512);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 120;
    const d = 34;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d + 12;
    sun.shadow.camera.bottom = -10;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#5a7db8', 0.95);
    rim.position.set(-24, 26, -42);
    this.scene.add(rim);

    this.crimsonLight = new THREE.PointLight('#ff2e1f', 0, 75, 1.3);
    this.crimsonLight.position.set(0, 18, -17);
    this.scene.add(this.crimsonLight);
  }

  _initEnvironment() {
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 128;
    const sctx = skyCanvas.getContext('2d');
    const skyGrad = sctx.createLinearGradient(0, 0, 0, 128);
    skyGrad.addColorStop(0.0, '#090a12');
    skyGrad.addColorStop(0.45, '#171826');
    skyGrad.addColorStop(0.76, '#36222e');
    skyGrad.addColorStop(0.92, '#5a282e');
    skyGrad.addColorStop(1.0, '#181620');
    sctx.fillStyle = skyGrad;
    sctx.fillRect(0, 0, 32, 128);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(180, 18, 12),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(skyDome);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ color: '#14151c', roughness: 0.95, metalness: 0.05 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const roadTex = createRoadTexture();
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 120),
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.85, metalness: 0.1 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.03, -24);
    road.receiveShadow = true;
    this.scene.add(road);

    const sidewalkMat = new THREE.MeshStandardMaterial({ color: '#21232b', roughness: 0.92 });
    [-14.5, 14.5].forEach((x) => {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(7, 0.28, 120), sidewalkMat);
      sw.position.set(x, 0.14, -24);
      sw.receiveShadow = true;
      this.scene.add(sw);
    });

    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2f3a', metalness: 0.6, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
    [-11.8, 11.8].forEach((x) => {
      for (let z = 6; z >= -36; z -= 14) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 6.2, 6), poleMat);
        pole.position.set(x, 3.1, z);
        this.scene.add(pole);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), poleMat);
        arm.position.set(x + (x < 0 ? 0.65 : -0.65), 6.1, z);
        this.scene.add(arm);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.25), bulbMat);
        bulb.position.set(x + (x < 0 ? 1.2 : -1.2), 6.02, z);
        this.scene.add(bulb);
      }
    });

    const bgFacadeTex = createFacadeTexture();
    const bgMat = new THREE.MeshStandardMaterial({
      map: bgFacadeTex,
      roughness: 0.78,
      metalness: 0.22,
    });
    const bgSpecs = [
      { x: -24, z: -22, w: 12, h: 32, d: 12 },
      { x: 25, z: -20, w: 13, h: 28, d: 13 },
      { x: -34, z: -38, w: 16, h: 48, d: 14 },
      { x: 35, z: -36, w: 15, h: 44, d: 15 },
      { x: -18, z: -56, w: 15, h: 58, d: 14 },
      { x: 19, z: -58, w: 16, h: 52, d: 15 },
      { x: 0, z: -68, w: 20, h: 64, d: 16 },
      { x: -46, z: -60, w: 18, h: 40, d: 16 },
      { x: 48, z: -56, w: 17, h: 46, d: 16 },
      { x: -25, z: -2, w: 11, h: 24, d: 12 },
      { x: 26, z: -1, w: 11, h: 26, d: 12 },
    ];
    bgSpecs.forEach((b) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), bgMat);
      m.position.set(b.x, b.h / 2, b.z);
      this.scene.add(m);
    });

    this.crossSparkTex = createCrossSparkTexture();
    this.dustTex = createCloudTexture(false);
    this.crimsonCloudTex = createCloudTexture(true);
  }

  _initParticlePools() {
    this.maxSparks = 140;
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.68);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInstanced.frustumCulled = false;
    this.scene.add(this.sparkInstanced);

    this.sparkPool = [];
    this.sparkCursor = 0;
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.6,
      });
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(i, this._dummy.matrix);
      this.sparkInstanced.setColorAt(i, this._tmpColor.set('#ffd880'));
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;

    this.maxShards = 85;
    const shardGeo = new THREE.PlaneGeometry(0.48, 0.48);
    const shardMat = new THREE.MeshBasicMaterial({
      color: '#b8dbf5',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    this.shardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, this.maxShards);
    this.shardInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardInstanced.frustumCulled = false;
    this.scene.add(this.shardInstanced);

    this.shardPool = [];
    this.shardCursor = 0;
    for (let i = 0; i < this.maxShards; i++) {
      this.shardPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 2.0,
      });
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.shardInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.shardInstanced.instanceMatrix.needsUpdate = true;
  }

  _initMainTower() {
    const facadeSet = createMainTowerFacadeSet();
    this.cutTex = createCutFaceTexture();
    this.verticalSignTex = createVerticalSignTexture();
    this.lobbySignTex = createLobbySignTexture();

    this.facadeMat = new THREE.MeshStandardMaterial({
      map: facadeSet.map,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: facadeSet.emissiveMap,
      emissiveIntensity: 0.92,
      roughnessMap: facadeSet.roughnessMap,
      roughness: 0.75,
      metalness: 0.52,
    });
    this.roofMat = new THREE.MeshStandardMaterial({
      color: '#202530',
      roughness: 0.85,
      metalness: 0.2,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      color: '#242c3b',
      roughness: 0.42,
      metalness: 0.72,
    });
    this.cutMat = new THREE.MeshStandardMaterial({
      map: this.cutTex,
      roughness: 0.9,
      metalness: 0.1,
      emissive: new THREE.Color('#aa1812'),
      emissiveIntensity: 0.0,
    });

    this.towerRoot = new THREE.Group();
    this.scene.add(this.towerRoot);

    this.fracturedGroup = new THREE.Group();
    this.fracturedGroup.visible = false;
    this.towerRoot.add(this.fracturedGroup);

    const { width, height, depth, posX, posZ } = this.towerConfig;
    const intactMats = [
      this.facadeMat,
      this.facadeMat,
      this.roofMat,
      this.roofMat,
      this.facadeMat,
      this.facadeMat,
    ];
    this.intactMesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      intactMats
    );
    this.intactMesh.position.set(posX, height / 2, posZ);
    this.intactMesh.castShadow = true;
    this.intactMesh.receiveShadow = true;
    this.towerRoot.add(this.intactMesh);

    this._buildAttachments();
    this._prebuildFractureSlices();
  }

  _buildAttachments() {
    const { width, height, depth, posX, posZ } = this.towerConfig;
    const frontZ = posZ + depth / 2;

    const addAttach = (mesh) => {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      const halfH = box ? Math.min(2.5, (box.max.y - box.min.y) * 0.5) : 1.0;
      this.towerRoot.add(mesh);
      this.attachmentData.push({
        mesh,
        originPos: mesh.position.clone(),
        halfH,
      });
      return mesh;
    };

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.45, 3.2), this.trimMat);
    canopy.position.set(posX, 4.4, frontZ + 1.5);
    addAttach(canopy);

    const lobbySign = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.05, 0.25),
      new THREE.MeshStandardMaterial({
        map: this.lobbySignTex,
        emissive: new THREE.Color('#ffe0b2'),
        emissiveMap: this.lobbySignTex,
        emissiveIntensity: 0.85,
        roughness: 0.35,
      })
    );
    lobbySign.position.set(posX, 5.15, frontZ + 2.95);
    addAttach(lobbySign);

    [
      [-width / 2 - 0.12, frontZ + 0.08],
      [width / 2 + 0.12, frontZ + 0.08],
      [-width / 2 - 0.12, posZ - depth / 2 - 0.08],
      [width / 2 + 0.12, posZ - depth / 2 - 0.08],
    ].forEach(([cx, cz]) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, height + 0.5, 0.65), this.trimMat);
      col.position.set(posX + cx, height / 2 + 0.25, cz);
      addAttach(col);
    });

    [height * 0.34, height * 0.68].forEach((bandY) => {
      const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.55, 0.55, depth + 0.55), this.trimMat);
      band.position.set(posX, bandY, posZ);
      addAttach(band);
    });

    const vSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 9.6, 2.2),
      new THREE.MeshStandardMaterial({
        map: this.verticalSignTex,
        emissive: new THREE.Color('#66ccff'),
        emissiveMap: this.verticalSignTex,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      })
    );
    vSign.position.set(posX + width / 2 + 0.55, height * 0.54, frontZ - 1.1);
    addAttach(vSign);

    const crown1 = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 2.4, depth * 0.86), this.trimMat);
    crown1.position.set(posX, height + 1.2, posZ);
    addAttach(crown1);

    const crownGlow = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.90, 0.26, depth * 0.88),
      new THREE.MeshBasicMaterial({ color: '#9ed4ff' })
    );
    crownGlow.position.set(posX, height + 2.38, posZ);
    addAttach(crownGlow);

    const crown2 = new THREE.Mesh(new THREE.BoxGeometry(width * 0.56, 2.1, depth * 0.54), this.roofMat);
    crown2.position.set(posX - 1.2, height + 3.45, posZ - 0.4);
    addAttach(crown2);

    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.22, 7.6, 6),
      new THREE.MeshStandardMaterial({ color: '#6b7485', metalness: 0.8, roughness: 0.3 })
    );
    antenna.position.set(posX + 2.8, height + 6.1, posZ - 1.2);
    addAttach(antenna);

    this.beaconMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ff2b2b' })
    );
    this.beaconMesh.position.set(posX + 2.8, height + 10.0, posZ - 1.2);
    addAttach(this.beaconMesh);
  }

  _prebuildFractureSlices() {
    while (this.fracturedGroup.children.length > 0) {
      const c = this.fracturedGroup.children[0];
      this.fracturedGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
    }
    this.coreSliceMeta = [];

    const { width, height, depth, posX, posZ, nx, ny, nz } = this.towerConfig;
    const xCuts = createIrregularCuts(nx, 0.36);
    const yCuts = createIrregularCuts(ny, 0.38);
    const zCuts = createIrregularCuts(nz, 0.28);

    for (let ix = 0; ix < nx; ix++) {
      const u0 = xCuts[ix];
      const u1 = xCuts[ix + 1];
      const sw = (u1 - u0) * width;
      const px = posX - width / 2 + ((u0 + u1) * 0.5) * width;

      for (let iy = 0; iy < ny; iy++) {
        const v0 = yCuts[iy];
        const v1 = yCuts[iy + 1];
        const sh = (v1 - v0) * height;
        const py = ((v0 + v1) * 0.5) * height;

        for (let iz = 0; iz < nz; iz++) {
          const w0 = zCuts[iz];
          const w1 = zCuts[iz + 1];
          const sd = (w1 - w0) * depth;
          const pz = posZ - depth / 2 + ((w0 + w1) * 0.5) * depth;

          const geo = new THREE.BoxGeometry(sw * 0.988, sh * 0.988, sd * 0.988);
          setSlicedBoxUV(geo, u0, u1, v0, v1);

          const mats = [
            ix === nx - 1 ? this.facadeMat : this.cutMat,
            ix === 0 ? this.facadeMat : this.cutMat,
            iy === ny - 1 ? this.roofMat : this.cutMat,
            this.cutMat,
            iz === nz - 1 ? this.facadeMat : this.cutMat,
            iz === 0 ? this.facadeMat : this.cutMat,
          ];

          const mesh = new THREE.Mesh(geo, mats);
          mesh.position.set(px, py, pz);
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          this.fracturedGroup.add(mesh);

          this.coreSliceMeta.push({
            mesh,
            originPos: new THREE.Vector3(px, py, pz),
            halfH: sh * 0.5,
            nxNorm: (u0 + u1) * 0.5 - 0.5,
            nyNorm: (v0 + v1) * 0.5,
            nzNorm: (w0 + w1) * 0.5 - 0.5,
            sizeFactor: Math.min(1.5, 2.2 / Math.max(1.2, sw * sh * 0.14)),
          });
        }
      }
    }
  }

  _clearShaderSlashes() {
    this.shaderSlashes.forEach((s) => {
      this.scene.remove(s.mesh);
      s.material.dispose();
    });
    this.shaderSlashes = [];
  }

  resetTower() {
    this._clearShaderSlashes();
    this.pendingSlashes = [];
    this.collapseScheduledAt = null;
    this.slices = [];

    this.intactMesh.visible = true;
    this.fracturedGroup.visible = false;

    for (let i = 0; i < this.coreSliceMeta.length; i++) {
      const m = this.coreSliceMeta[i];
      m.mesh.position.copy(m.originPos);
      m.mesh.rotation.set(0, 0, 0);
    }
    for (let i = 0; i < this.attachmentData.length; i++) {
      const a = this.attachmentData[i];
      a.mesh.position.copy(a.originPos);
      a.mesh.rotation.set(0, 0, 0);
    }

    this.dustPuffs.forEach((d) => {
      this.scene.remove(d.sprite);
      d.sprite.material.dispose();
    });
    this.dustPuffs = [];

    this.towerState = 'intact';
    this.stateTimer = 0;
    this.cutMat.emissiveIntensity = 0;
  }

  /**
   * 对标 4K 原画截图：整体歪斜 ±14°~22° 的双正交疏密贯穿斩网
   * - 两组斩线各自近乎平行、互相垂直（±1.8° 微扰保持凌厉平行网格压迫感）
   * - 间距疏密错落 + 70% 极细锐利钢丝刃 + 30% 粗犷炽白/漆黑主重刃强烈对比
   * - 出场顺序彻底打乱交错（横竖交替、粗细交替、流向交替），绝不机械
   */
  triggerNetDismantle(tiltAngle = 0) {
    this.currentTiltAngle = tiltAngle;
    const { width, height, depth, posX, posZ } = this.towerConfig;
    const frontZ = posZ + depth / 2;
    const centerY = height * 0.52;

    // 整体斜角：默认约 +16°~+22°（完美对标截图里向左微倾的斜竖线+斜横线），随挥指方向微调正负斜度
    const tiltSign = Math.abs(tiltAngle) > 0.15 ? (Math.sin(tiltAngle) >= 0 ? 1 : -1) : (Math.random() < 0.7 ? 1 : -1);
    const gridTilt = tiltSign * (0.24 + Math.random() * 0.14); // 约 14° ~ 22°

    const horizAngle = gridTilt;                  // 斜横切线群
    const vertAngle = gridTilt + Math.PI * 0.5;   // 与之严格正交的斜竖切线群

    // 沿两正交轴生成“疏密有致、带双刃贴靠感”的不等距偏移
    const makeClusteredOffsets = (count, span) => {
      const vals = [];
      for (let i = 0; i < count; i++) {
        const base = ((i + 0.5) / count - 0.5) * span;
        const jitter = (Math.random() - 0.5) * (span / count) * 0.85;
        vals.push(base + jitter);
      }
      // 随机选一对制造“紧贴双刃”疏密对比（4K截图标志细节）
      if (vals.length >= 4) {
        const k = 1 + Math.floor(Math.random() * (vals.length - 2));
        vals[k] = vals[k - 1] + (0.65 + Math.random() * 0.55);
      }
      return vals;
    };

    const pool = [];
    const cosT = Math.cos(gridTilt);
    const sinT = Math.sin(gridTilt);

    // 9 道斜竖贯穿斩（沿网格 X 轴排布，贯穿整栋摩天楼上下）
    const vertOffsets = makeClusteredOffsets(9, width * 1.45);
    const heavyVertIdx = new Set([2, 5, 7]); // 穿插 3 道撕裂级主重竖斩
    vertOffsets.forEach((off, i) => {
      const isHeavy = heavyVertIdx.has(i);
      const px = posX + off * cosT;
      const py = centerY + off * sinT + (Math.random() - 0.5) * 4.0;
      pool.push({
        axis: 0,
        isHeavy,
        x: px,
        y: py,
        angle: vertAngle + (Math.random() - 0.5) * 0.032, // 严格近平行（±0.9°）
        length: isHeavy ? (44 + Math.random() * 10) : (36 + Math.random() * 14),
        thickness: isHeavy ? (1.45 + Math.random() * 0.75) : (0.30 + Math.random() * 0.28),
        dir: Math.random() < 0.5 ? 1.0 : -1.0,
        variant: isHeavy ? (Math.random() < 0.65 ? 'white' : 'silver') : (Math.random() < 0.35 ? 'white' : 'silver'),
      });
    });

    // 9 道斜横贯穿斩（沿网格 Y 轴排布，横穿整栋摩天楼与两侧街道）
    const horizOffsets = makeClusteredOffsets(9, height * 0.96);
    const heavyHorizIdx = new Set([3, 6]); // 穿插 2 道主重横斩
    horizOffsets.forEach((off, i) => {
      const isHeavy = heavyHorizIdx.has(i);
      const px = posX - off * sinT + (Math.random() - 0.5) * 3.5;
      const py = centerY + off * cosT;
      pool.push({
        axis: 1,
        isHeavy,
        x: px,
        y: py,
        angle: horizAngle + (Math.random() - 0.5) * 0.032,
        length: isHeavy ? (38 + Math.random() * 12) : (30 + Math.random() * 14),
        thickness: isHeavy ? (1.30 + Math.random() * 0.65) : (0.28 + Math.random() * 0.26),
        dir: Math.random() < 0.5 ? 1.0 : -1.0,
        variant: isHeavy ? (Math.random() < 0.55 ? 'crimson' : 'silver') : (Math.random() < 0.3 ? 'crimson' : 'silver'),
      });
    });

    // 洗牌 + 避免连续 3 刀同一轴向（保持横竖交错的随机感，而非一排砍完换一排）
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (let i = 2; i < pool.length; i++) {
      if (pool[i].axis === pool[i - 1].axis && pool[i].axis === pool[i - 2].axis) {
        const swapIdx = pool.findIndex((s, idx) => idx > i && s.axis !== pool[i].axis);
        if (swapIdx !== -1) [pool[i], pool[swapIdx]] = [pool[swapIdx], pool[i]];
      }
    }

    // 18 道斩击在 ~0.20s 内疾风骤雨交错织成斜正交大网，随后极速收锋净空
    const slashes = [];
    let t = 0;
    const totalCount = pool.length;
    let maxEndOffset = 0;

    pool.forEach((spec, idx) => {
      const progress = idx / (totalCount - 1);
      // 细丝稍快收锋，粗重主刃多留 ~25ms 强化视觉锚点
      const baseLife = THREE.MathUtils.lerp(0.215, 0.165, progress) + (spec.isHeavy ? 0.025 : 0);
      const lifeDuration = baseLife + (Math.random() - 0.5) * 0.02;

      slashes.push({
        fireAt: this.sequenceClock + t,
        relOffset: t,
        lifeDuration,
        x: spec.x,
        y: spec.y,
        z: frontZ + 0.22 + idx * 0.03 + (spec.isHeavy ? 0.35 : 0),
        angle: spec.angle,
        length: spec.length,
        thickness: spec.thickness,
        dir: spec.dir,
        variant: spec.variant,
        spawnCrossFlash: idx >= 1 && (spec.isHeavy || idx === totalCount - 1 || Math.random() < 0.45),
        isFinale: idx === totalCount - 1,
      });

      maxEndOffset = Math.max(maxEndOffset, t + lifeDuration);

      const microPause = (idx === 5 || idx === 12) ? (0.018 + Math.random() * 0.008) : (0.007 + Math.random() * 0.009);
      t += microPause;
    });

    this.pendingSlashes.push(...slashes);

    const allVanishedAt = maxEndOffset;
    const collapseOffset = allVanishedAt + this.silentBeatDuration;

    if (this.towerState === 'intact') {
      this.towerState = 'slashing';
      this.collapseScheduledAt = this.sequenceClock + collapseOffset;
    } else if (this.towerState === 'collapsing') {
      this.collapseScheduledAt = this.sequenceClock + allVanishedAt + 0.04;
    }

    const audioOffsets = slashes
      .filter((_, idx) => idx % 2 === 0 || idx === slashes.length - 1)
      .map((s) => s.relOffset);

    return {
      audioOffsets,
      vanishDelay: allVanishedAt,
      collapseDelay: collapseOffset,
    };
  }

  /**
   * 生成一道 GLSL 动漫黑刃（自带定向划出 -> 收细 -> 尾端拉丝侵蚀断灭）
   */
  _spawnShaderSlash(spec) {
    const material = createSlashShaderMaterial(spec.variant, spec.dir, Math.random() * 10.0);
    const mesh = new THREE.Mesh(this._unitPlaneGeo, material);
    mesh.position.set(spec.x, spec.y, spec.z);
    mesh.rotation.z = spec.angle;
    mesh.scale.set(spec.length, spec.thickness, 1);
    this.scene.add(mesh);

    this.shaderSlashes.push({
      mesh,
      material,
      age: 0,
      duration: spec.lifeDuration,
      startZ: spec.z + 1.8, // 劈出瞬间有轻微纵深疾冲感
      targetZ: spec.z,
      baseThick: spec.thickness,
      baseLen: spec.length,
    });

    // 交叉点爆出图7/图8同款锐利十字星芒（极短寿命 120ms，确保和刀痕一起净空！）
    if (spec.spawnCrossFlash) {
      const flashMat = new THREE.SpriteMaterial({
        map: this.crossSparkTex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const sp = new THREE.Sprite(flashMat);
      sp.position.set(
        spec.x + (Math.random() - 0.5) * 4.2,
        spec.y + (Math.random() - 0.5) * 4.2,
        spec.z + 0.45
      );
      const s = spec.isFinale ? 9.5 : 4.0 + Math.random() * 3.5;
      sp.scale.set(s, s, 1);
      this.scene.add(sp);
      this.crossFlashes.push({ sprite: sp, age: 0, maxAge: 0.12, baseScale: s });
    }

    // 斩击掠过瞬间少量极速火星（寿命压短在 0.15s 内，保证静默期画面极其干净！）
    this._emitLineSparks(spec, 0.14);

    // 斩击期轻微锐利震动与瞬闪点光
    this.shakeIntensity = Math.min(0.75, this.shakeIntensity + (spec.isFinale ? 0.38 : 0.11));
    this.crimsonLight.intensity = Math.max(this.crimsonLight.intensity, spec.variant === 'crimson' ? 9 : 5);
  }

  _emitLineSparks(spec, maxSparkLife = 0.16) {
    const cos = Math.cos(spec.angle);
    const sin = Math.sin(spec.angle);
    for (let i = 0; i < 5; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      const p = this.sparkPool[idx];

      const along = (Math.random() - 0.5) * Math.min(spec.length * 0.55, 12);
      p.active = true;
      p.pos.set(spec.x + cos * along, spec.y + sin * along, spec.z + 0.25);
      p.vel.set(
        (Math.random() - 0.5) * 18 + cos * 8 * spec.dir,
        (Math.random() - 0.2) * 12 + sin * 8 * spec.dir,
        6 + Math.random() * 14
      );
      p.maxLife = maxSparkLife * (0.7 + Math.random() * 0.45);
      p.life = p.maxLife;
      this.sparkInstanced.setColorAt(idx, this._tmpColor.set(Math.random() < 0.45 ? '#ff5533' : '#ffe299'));
    }
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;
  }

  _emitCollapseSparksAndGlass() {
    const { width, height, depth, posX, posZ } = this.towerConfig;
    const frontZ = posZ + depth / 2;

    // 崩开瞬间的满屏碎玻璃雨
    for (let i = 0; i < 82; i++) {
      const idx = this.shardCursor;
      this.shardCursor = (this.shardCursor + 1) % this.maxShards;
      const s = this.shardPool[idx];
      s.active = true;
      s.pos.set(
        posX + (Math.random() - 0.5) * width,
        2 + Math.random() * (height - 2),
        frontZ + 0.2 + Math.random() * 0.9
      );
      s.vel.set(
        (Math.random() - 0.5) * 21,
        (Math.random() - 0.15) * 13,
        5 + Math.random() * 16
      );
      s.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      s.rotVel.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      s.maxLife = 1.4 + Math.random() * 1.0;
      s.life = s.maxLife;
    }

    // 崩开瞬间的切缝灼热爆裂火星
    for (let i = 0; i < 48; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      const p = this.sparkPool[idx];
      p.active = true;
      p.pos.set(
        posX + (Math.random() - 0.5) * width,
        3 + Math.random() * (height - 4),
        frontZ + 0.3
      );
      p.vel.set(
        (Math.random() - 0.5) * 26,
        (Math.random() - 0.1) * 18,
        6 + Math.random() * 18
      );
      p.maxLife = 0.42 + Math.random() * 0.38;
      p.life = p.maxLife;
      this.sparkInstanced.setColorAt(idx, this._tmpColor.set(Math.random() < 0.5 ? '#ff4422' : '#ffdf88'));
    }
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;
  }

  /**
   * 静默期结束：完好大楼在 0ms 内突然从完整态轰然崩解坍塌！
   */
  _triggerSuddenCollapse(tiltAngle = 0) {
    const { width, height, posX } = this.towerConfig;
    this.intactMesh.visible = false;
    this.fracturedGroup.visible = true;

    const tiltCos = Math.cos(tiltAngle);
    const tiltSin = Math.sin(tiltAngle);
    this.slices = [];

    for (let i = 0; i < this.coreSliceMeta.length; i++) {
      const m = this.coreSliceMeta[i];
      m.mesh.position.copy(m.originPos);
      m.mesh.rotation.set(0, 0, 0);

      const sf = m.sizeFactor;
      this.slices.push({
        mesh: m.mesh,
        halfH: m.halfH,
        vel: new THREE.Vector3(
          (m.nxNorm * 10.5 + tiltCos * (m.nyNorm - 0.35) * 5.2 + (Math.random() - 0.5) * 4.0) * sf,
          (m.nyNorm * 3.5 + Math.abs(tiltSin) * 1.8 + Math.random() * 2.4) * sf,
          (-6.0 - m.nyNorm * 11.2 + m.nzNorm * 4.8 + (Math.random() - 0.5) * 3.6) * sf
        ),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.2 * sf,
          (Math.random() - 0.5) * 2.0 * sf,
          ((Math.random() - 0.5) * 2.3 - m.nxNorm * 1.5) * sf
        ),
        settled: false,
        dustSpawned: false,
      });
    }

    for (let i = 0; i < this.attachmentData.length; i++) {
      const a = this.attachmentData[i];
      const nyNorm = Math.min(1.2, Math.max(0.05, a.originPos.y / height));
      const nxNorm = (a.originPos.x - posX) / width;

      this.slices.push({
        mesh: a.mesh,
        halfH: a.halfH,
        vel: new THREE.Vector3(
          nxNorm * 12 + (Math.random() - 0.5) * 6.5,
          nyNorm * 4.0 + Math.random() * 2.8,
          -4.5 - nyNorm * 9.5 + (Math.random() - 0.5) * 4.5
        ),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.8,
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 3.0
        ),
        settled: false,
        dustSpawned: false,
      });
    }

    this._emitCollapseSparksAndGlass();
    this._spawnCrimsonCollapseBurst();
    this.cutMat.emissiveIntensity = 2.2;
    this.crimsonLight.intensity = 30;
    this.shakeIntensity = 1.25;
    this.towerState = 'collapsing';
    this.stateTimer = 0;
  }

  _spawnCrimsonCollapseBurst() {
    const { width, height, depth, posX, posZ } = this.towerConfig;
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.crimsonCloudTex,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(
        posX + (Math.random() - 0.5) * width * 0.9,
        4 + Math.random() * (height - 6),
        posZ + (Math.random() - 0.3) * depth * 0.8
      );
      const sc = 7.5 + Math.random() * 7;
      sp.scale.set(sc, sc, 1);
      this.scene.add(sp);
      this.dustPuffs.push({
        sprite: sp,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9.5,
          2.8 + Math.random() * 5.2,
          (Math.random() - 0.5) * 8 + 2.5
        ),
        grow: 7.0 + Math.random() * 4,
        life: 0.78 + Math.random() * 0.55,
        maxLife: 1.33,
        maxOpacity: 0.82,
      });
    }
  }

  _spawnDustPuff(x, y, z, scale = 5.5) {
    if (this.dustPuffs.length > 48) return;
    const mat = new THREE.SpriteMaterial({
      map: this.dustTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, Math.max(1.2, y), z);
    sp.scale.set(scale, scale, 1);
    this.scene.add(sp);
    this.dustPuffs.push({
      sprite: sp,
      vel: new THREE.Vector3((Math.random() - 0.5) * 3.8, 2.2 + Math.random() * 3.5, (Math.random() - 0.5) * 3.8),
      grow: 3.8 + Math.random() * 3.2,
      life: 1.5 + Math.random() * 1.1,
      maxLife: 2.6,
      maxOpacity: 0.52,
    });
  }

  setPointerParallax(nx, ny) {
    this.pointerTarget.x = nx;
    this.pointerTarget.y = ny;
  }

  _update(dt) {
    this.sequenceClock += dt;

    if (this.beaconMesh) {
      const pulse = 0.5 + 0.5 * Math.sin(this.sequenceClock * 4.5);
      this.beaconMesh.material.color.setRGB(0.35 + pulse * 0.65, 0.05, 0.05);
    }

    const targetX = this.baseCamPos.x + this.pointerTarget.x * 1.6;
    const targetY = this.baseCamPos.y + this.pointerTarget.y * 0.9;
    this.camera.position.x += (targetX - this.camera.position.x) * Math.min(1, dt * 4);
    this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1, dt * 4);

    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 1.15;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.95;
      this.shakeIntensity *= Math.pow(0.02, dt);
    } else {
      this.shakeIntensity = 0;
    }
    this.camera.lookAt(this.baseLookAt);

    if (this.crimsonLight.intensity > 0.05) {
      this.crimsonLight.intensity *= Math.pow(0.015, dt);
    } else {
      this.crimsonLight.intensity = 0;
    }

    // 1. 按极速打乱顺序逐道发射 GLSL 黑刃
    for (let i = this.pendingSlashes.length - 1; i >= 0; i--) {
      const item = this.pendingSlashes[i];
      if (this.sequenceClock >= item.fireAt) {
        this._spawnShaderSlash(item);
        this.pendingSlashes.splice(i, 1);
      }
    }

    // 2. 更新每道 GLSL 黑刃的 4 段专业曲线：
    //    0.00~0.24: Head Wipe 极速劈穿
    //    0.24~0.42: 满锋定格闪耀（保持最大视觉锐度）
    //    0.42~1.00: Pinch 捏细成剃刀线 + Tail Wipe 尾端抽走 + Streak Erosion 拉丝断灭 + 边缘压缩爆亮！
    for (let i = this.shaderSlashes.length - 1; i >= 0; i--) {
      const s = this.shaderSlashes[i];
      s.age += dt;
      const p = Math.min(1, s.age / s.duration);
      const u = s.material.uniforms;

      // Head Wipe: 前 24% 极速劈穿 (easeOutQuart)
      const headT = Math.min(1, p / 0.24);
      u.uHead.value = 1.0 - Math.pow(1.0 - headT, 4);

      // 纵深疾冲贴近大楼正面
      s.mesh.position.z = THREE.MathUtils.lerp(s.startZ, s.targetZ, Math.min(1, headT));

      if (p < 0.36) {
        u.uTail.value = 0.0;
        u.uPinch.value = 0.0;
        u.uErode.value = 0.0;
        u.uFlash.value = Math.sin(headT * Math.PI) * 0.55;
      } else {
        const outT = (p - 0.36) / 0.64; // 0 -> 1 收锋阶段
        // 加速曲线（easeInCubic）：先蓄势紧绷，瞬间啪地抽细断灭！
        const snapCurve = outT * outT * (0.4 + 0.6 * outT);
        u.uPinch.value = Math.pow(outT, 1.35);
        u.uTail.value = Math.min(1.0, snapCurve * 1.08);
        u.uErode.value = Math.pow(outT, 1.65);
        // 收锋中后段压缩能量爆亮一瞬（绝非暗淡消失！）
        u.uFlash.value = Math.sin(outT * Math.PI) * 1.15;
      }

      if (p >= 1.0) {
        this.scene.remove(s.mesh);
        s.material.dispose();
        this.shaderSlashes.splice(i, 1);
      }
    }

    // 3. 严格在全部斩击特效净空 + 0.14s 真空留白之后，大楼突然从完好状态轰然崩塌！
    if (this.collapseScheduledAt !== null && this.sequenceClock >= this.collapseScheduledAt) {
      this.collapseScheduledAt = null;
      if (this.towerState === 'slashing' || this.towerState === 'intact') {
        this._triggerSuddenCollapse(this.currentTiltAngle);
      } else if (this.towerState === 'collapsing') {
        for (let i = 0; i < this.slices.length; i++) {
          const s = this.slices[i];
          s.settled = false;
          s.vel.x += (Math.random() - 0.5) * 12;
          s.vel.y += 4.5 + Math.random() * 6;
          s.vel.z -= 6 + Math.random() * 9;
        }
        this._spawnCrimsonCollapseBurst();
        this._emitCollapseSparksAndGlass();
        this.shakeIntensity = 1.1;
      }
    }

    // 4. 更新交点十字星芒
    for (let i = this.crossFlashes.length - 1; i >= 0; i--) {
      const f = this.crossFlashes[i];
      f.age += dt;
      const p = f.age / f.maxAge;
      const sc = f.baseScale * (0.45 + p * 1.1);
      f.sprite.scale.set(sc, sc, 1);
      f.sprite.material.opacity = Math.max(0, 1 - p * p);
      if (f.age >= f.maxAge) {
        this.scene.remove(f.sprite);
        f.sprite.material.dispose();
        this.crossFlashes.splice(i, 1);
      }
    }

    // 5. 大楼崩解坍塌物理
    if (this.towerState === 'collapsing') {
      this.stateTimer += dt;
      this.cutMat.emissiveIntensity = Math.max(0, 2.2 - this.stateTimer * 1.3);

      const gravity = -26;
      for (let i = 0; i < this.slices.length; i++) {
        const s = this.slices[i];
        if (s.settled) continue;

        s.vel.y += gravity * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.angVel.x * dt;
        s.mesh.rotation.y += s.angVel.y * dt;
        s.mesh.rotation.z += s.angVel.z * dt;

        const floorY = s.halfH * 0.78;
        if (s.mesh.position.y <= floorY) {
          s.mesh.position.y = floorY;
          if (!s.dustSpawned && Math.abs(s.vel.y) > 4.2) {
            s.dustSpawned = true;
            this._spawnDustPuff(s.mesh.position.x, 1.5, s.mesh.position.z, 6 + Math.random() * 4.5);
          }
          s.vel.y = -s.vel.y * 0.22;
          s.vel.x *= 0.68;
          s.vel.z *= 0.68;
          s.angVel.multiplyScalar(0.65);

          if (Math.abs(s.vel.y) < 0.75 && s.vel.lengthSq() < 1.2) {
            s.vel.set(0, 0, 0);
            s.angVel.set(0, 0, 0);
            s.settled = true;
          }
        }
      }
    }

    // 6. 火星对象池
    let sparkDirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      sparkDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.sparkInstanced.setMatrixAt(i, this._dummy.matrix);
      } else {
        p.vel.y -= 20 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const s = p.life / p.maxLife;
        this._dummy.position.copy(p.pos);
        this._dummy.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        this._dummy.scale.set(s, s, Math.max(0.3, s));
        this._dummy.updateMatrix();
        this.sparkInstanced.setMatrixAt(i, this._dummy.matrix);
      }
    }
    if (sparkDirty) this.sparkInstanced.instanceMatrix.needsUpdate = true;

    // 7. 碎玻璃对象池
    let shardDirty = false;
    for (let i = 0; i < this.maxShards; i++) {
      const s = this.shardPool[i];
      if (!s.active) continue;
      shardDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.shardInstanced.setMatrixAt(i, this._dummy.matrix);
      } else {
        s.vel.y -= 18 * dt;
        s.pos.addScaledVector(s.vel, dt);
        if (s.pos.y < 0.2) {
          s.pos.y = 0.2;
          s.vel.multiplyScalar(0.4);
        }
        s.rot.x += s.rotVel.x * dt;
        s.rot.y += s.rotVel.y * dt;
        s.rot.z += s.rotVel.z * dt;
        const sc = Math.min(1, s.life * 1.4);
        this._dummy.position.copy(s.pos);
        this._dummy.rotation.copy(s.rot);
        this._dummy.scale.set(sc, sc, sc);
        this._dummy.updateMatrix();
        this.shardInstanced.setMatrixAt(i, this._dummy.matrix);
      }
    }
    if (shardDirty) this.shardInstanced.instanceMatrix.needsUpdate = true;

    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const d = this.dustPuffs[i];
      d.life -= dt;
      d.sprite.position.addScaledVector(d.vel, dt);
      d.vel.multiplyScalar(Math.pow(0.45, dt));
      const sc = d.sprite.scale.x + d.grow * dt;
      d.sprite.scale.set(sc, sc, 1);
      d.sprite.material.opacity = Math.max(0, (d.life / d.maxLife) * (d.maxOpacity || 0.55));
      if (d.life <= 0) {
        this.scene.remove(d.sprite);
        d.sprite.material.dispose();
        this.dustPuffs.splice(i, 1);
      }
    }
  }

  _animate() {
    requestAnimationFrame(this._animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this._update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
