/**
 * MediaPipe Hands 摄像头单手剑指识别模块（V5：专为「竖直剑指 → 向下劈」一气呵成定制）
 * 针对实测录屏三大痛点彻底优化：
 *   1) 手离镜头近时不再放大位移门槛（参考尺度钳制 <= 0.22）
 *   2) 专属「向下劈 / 折腕下甩」低延迟通道（抬手向上绝不走火，下劈极度跟手）
 *   3) 劈出摄像头底部边缘自动补触发，彻底消灭“劈太快冲出画面被吞刀”
 */

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * 透视不变的剑指判定（兼容竖指、斜指与近景）
 */
function detectSwordFinger(lm) {
  const wrist = lm[0];
  const palmSize = Math.max(0.035, dist2D(wrist, lm[9]));

  const idxTip = dist2D(lm[8], wrist);
  const idxPip = dist2D(lm[6], wrist);
  const midTip = dist2D(lm[12], wrist);
  const midPip = dist2D(lm[10], wrist);
  const ringTip = dist2D(lm[16], wrist);
  const ringPip = dist2D(lm[14], wrist);
  const pinkyTip = dist2D(lm[20], wrist);
  const pinkyPip = dist2D(lm[18], wrist);

  const indexStraight = idxTip > idxPip * 1.06;
  const middleStraight = midTip > midPip * 1.06;

  // 食指 & 中指明显比无名指、小指伸出
  const frontPairDominant =
    idxTip > ringTip * 1.12 &&
    midTip > ringTip * 1.12 &&
    idxTip > pinkyTip * 1.16 &&
    midTip > pinkyTip * 1.16;

  const backPairFolded = ringTip < ringPip * 1.35 && pinkyTip < pinkyPip * 1.40;
  const fingersTogether = dist2D(lm[8], lm[12]) < palmSize * 0.98;

  const isSword =
    indexStraight &&
    middleStraight &&
    frontPairDominant &&
    backPairFolded &&
    fingersTogether;

  const tipX = 1 - (lm[8].x + lm[12].x) * 0.5;
  const tipY = (lm[8].y + lm[12].y) * 0.5;
  const wristY = wrist.y;
  // 竖直剑指朝上时 uprightSpan > 0（越大表示越竖直朝上；向下一折腕会骤降）
  const uprightSpan = wristY - tipY;

  return { isSword, palmSize, tipX, tipY, wristY, uprightSpan };
}

export class SwordHandTracker {
  constructor({ videoEl, canvasEl, onStatus, onSlash, onStateChange, onPointer }) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onStatus = onStatus || (() => {});
    this.onSlash = onSlash || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.onPointer = onPointer || (() => {});

    this.hands = null;
    this.stream = null;
    this.running = false;
    this.processing = false;
    this.modelReady = false;

    // 手势状态机：'idle' | 'charging' | 'armed'
    this.gestureState = 'idle';
    this.chargeStartAt = 0;
    this.lastSwordSeenAt = 0;
    this.armHoldMs = 130;         // 稳住 130ms 再上膛，彻底排除抬手与回沉抖动
    this.chargeDropGraceMs = 150;
    this.chargeAnchor = null;

    this.trail = [];              // { x, y, t, uprightSpan }
    this.armedAt = 0;             // 上膛时间戳（给极短 50ms 防抖保护）
    this.armedGraceUntil = 0;
    this.graceMs = 360;
    this.cooldownUntil = 0;
    this.cooldownMs = 1050;
    this.flashUntil = 0;
    this.lastSpeedRatio = 0;

    this.lastInferAt = 0;
    this.inferIntervalMs = 24;
    this.pauseInferUntil = 0;
  }

  pauseInference(durationMs = 950) {
    this.pauseInferUntil = Math.max(this.pauseInferUntil, performance.now() + durationMs);
  }

  async start() {
    if (this.running) return;

    if (!window.Hands) {
      this.onStatus('error', 'MediaPipe Hands 脚本未加载，请检查网络或刷新页面');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.onStatus('error', '当前环境不支持摄像头（请通过 http://127.0.0.1 访问）');
      return;
    }

    try {
      this.onStatus('loading', '正在请求摄像头权限并加载手部模型...');

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false,
      });
      this.videoEl.srcObject = this.stream;
      await this.videoEl.play();

      this.hands = new window.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });
      this.hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.52,
        minTrackingConfidence: 0.48,
      });
      this.hands.onResults((res) => this._onResults(res));

      this.running = true;
      this.modelReady = false;
      this.onStatus('active', '摄像头已开启，正在加载手部识别模型（首次约 2~4 秒）...');
      this._loop();
    } catch (err) {
      const msg = err && err.name === 'NotAllowedError'
        ? '摄像头权限被拒绝，请在浏览器地址栏允许访问摄像头'
        : `摄像头启动失败：${err?.message || err}`;
      this.onStatus('error', msg);
    }
  }

  stop() {
    this.running = false;
    this.modelReady = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this._resetGesture();
    this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    this.onStatus('idle', '摄像头已关闭（可用空格键或点击画面触发）');
  }

  _resetGesture() {
    this.trail = [];
    this.chargeStartAt = 0;
    this.lastSwordSeenAt = 0;
    this.chargeAnchor = null;
    this.armedGraceUntil = 0;
    this.lastSpeedRatio = 0;
    this._setGestureState('idle');
  }

  _setGestureState(next) {
    if (this.gestureState !== next) {
      this.gestureState = next;
      this.onStateChange(next);
    }
  }

  async _loop() {
    if (!this.running) return;
    if (this.videoEl.readyState >= 2) {
      const now = performance.now();
      const pausedForVfx = now < this.pauseInferUntil;

      if (!this.modelReady || pausedForVfx) {
        const w = this.canvasEl.width;
        const h = this.canvasEl.height;
        this.ctx.save();
        this.ctx.clearRect(0, 0, w, h);
        this.ctx.translate(w, 0);
        this.ctx.scale(-1, 1);
        this.ctx.drawImage(this.videoEl, 0, 0, w, h);
        this.ctx.restore();
        if (pausedForVfx) {
          this.ctx.fillStyle = 'rgba(10, 10, 16, 0.28)';
          this.ctx.fillRect(0, 0, w, h);
          this._drawStatusMeters(this.ctx, w, h, now);
        }
      }

      if (!pausedForVfx && !this.processing && now - this.lastInferAt >= this.inferIntervalMs) {
        this.lastInferAt = now;
        this.processing = true;
        try {
          await this.hands.send({ image: this.videoEl });
        } catch (_) {
          // 忽略单帧偶发异常
        } finally {
          this.processing = false;
        }
      }
    }
    requestAnimationFrame(() => this._loop());
  }

  _fireSlash(now, angle, speed) {
    this.cooldownUntil = now + this.cooldownMs;
    this.armedGraceUntil = 0;
    this.chargeStartAt = 0;
    this.chargeAnchor = null;
    this.flashUntil = now + 260;
    this.trail = [];
    this.lastSpeedRatio = 1;
    this._setGestureState('idle');
    this.onSlash({ angle, speed });
  }

  _onResults(results) {
    if (!this.modelReady) {
      this.modelReady = true;
      this.onStatus('active', '识别已就绪：竖起剑指略顿一下（亮红光），干脆向下一劈即可斩出');
    }

    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    const ctx = this.ctx;
    const now = performance.now();

    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(results.image, 0, 0, w, h);
    ctx.restore();

    ctx.fillStyle = 'rgba(10, 10, 16, 0.26)';
    ctx.fillRect(0, 0, w, h);

    const landmarks = results.multiHandLandmarks && results.multiHandLandmarks[0];
    const inCooldown = now < this.cooldownUntil;

    if (!landmarks) {
      // 上膛后真正向下劈出摄像头底边时补触发（要求已有明确下劈位移 dy >= 0.075，绝不因普通丢帧走火）
      if (!inCooldown && this.gestureState === 'armed' && now < this.armedGraceUntil && this.trail.length >= 2) {
        if (this._tryTriggerFromTrail(now, true)) {
          this._drawStatusMeters(ctx, w, h, now);
          return;
        }
        const first = this.trail[0];
        const last = this.trail[this.trail.length - 1];
        const dy = last.y - first.y;
        const dtSec = Math.max(0.03, (last.t - first.t) / 1000);
        if (last.y > 0.55 && dy >= 0.075 && dy / dtSec >= 0.50) {
          this._fireSlash(now, Math.atan2(dy, last.x - first.x), dy / dtSec);
          this._drawStatusMeters(ctx, w, h, now);
          return;
        }
      }
      if (now - this.lastSwordSeenAt > this.chargeDropGraceMs) {
        this._resetGesture();
      }
      this._drawStatusMeters(ctx, w, h, now);
      return;
    }

    const { isSword, tipX, tipY, uprightSpan } = detectSwordFinger(landmarks);
    this.onPointer((tipX - 0.5) * 2, (0.5 - tipY) * 2);

    if (isSword) {
      this.lastSwordSeenAt = now;
    }

    if (inCooldown) {
      this.trail = [];
      this.chargeStartAt = 0;
      this.chargeAnchor = null;
      this.armedGraceUntil = 0;
      this.lastSpeedRatio = 0;
      this._setGestureState('idle');
    } else if (this.gestureState === 'armed') {
      if (isSword) {
        this.armedGraceUntil = now + this.graceMs;
      }

      if (isSword || now < this.armedGraceUntil) {
        this.trail.push({ x: tipX, y: tipY, t: now, uprightSpan });
        while (this.trail.length > 0 && now - this.trail[0].t > 260) {
          this.trail.shift();
        }
        // 上膛后经过 50ms 冷静帧才允许触发，杜绝上膛瞬间走火
        if (now - this.armedAt >= 50) {
          this._tryTriggerFromTrail(now, false);
        }
      } else {
        this.trail = [];
        this.lastSpeedRatio = 0;
        this.chargeStartAt = 0;
        this.chargeAnchor = null;
        this._setGestureState('idle');
      }
    } else {
      const swordRecently = isSword || (now - this.lastSwordSeenAt <= this.chargeDropGraceMs);

      if (swordRecently) {
        this._setGestureState('charging');
        if (this.chargeStartAt === 0 || !this.chargeAnchor) {
          this.chargeStartAt = now;
          this.chargeAnchor = { x: tipX, y: tipY };
        } else {
          // 蓄力期内指尖移动超过 6% 画面（说明还在抬手或调整位置）-> 重设稳手锚点
          const shift = Math.hypot(tipX - this.chargeAnchor.x, tipY - this.chargeAnchor.y);
          if (shift > 0.065) {
            this.chargeStartAt = now;
            this.chargeAnchor = { x: tipX, y: tipY };
          } else if (now - this.chargeStartAt >= this.armHoldMs) {
            // 稳手 130ms 达标！正式上膛，仅以当前静止点为新轨迹起点，绝不立即触发
            this._setGestureState('armed');
            this.armedAt = now;
            this.armedGraceUntil = now + this.graceMs;
            this.trail = [{ x: tipX, y: tipY, t: now, uprightSpan }];
            this.lastSpeedRatio = 0;
          }
        }
      } else {
        this.chargeStartAt = 0;
        this.chargeAnchor = null;
        this.trail = [];
        this.lastSpeedRatio = 0;
        this._setGestureState('idle');
      }
    }

    const flashing = now < this.flashUntil;
    this._drawSkeleton(ctx, landmarks, w, h, flashing, inCooldown);
    if (this.gestureState === 'armed') {
      this._drawTrail(ctx, w, h);
    }
    this._drawStatusMeters(ctx, w, h, now);
  }

  _tryTriggerFromTrail(now, exitedFrame) {
    if (this.trail.length < 2) return false;

    const latest = this.trail[this.trail.length - 1];
    let bestRatio = 0;

    for (let i = 0; i < this.trail.length - 1; i++) {
      const p = this.trail[i];
      const dx = latest.x - p.x;
      const dy = latest.y - p.y; // 画面比例：dy > 0 为向下劈
      const dist = Math.hypot(dx, dy);
      const dtSec = Math.max(0.03, (latest.t - p.t) / 1000);

      const downSpeed = dy / dtSec;
      const anySpeed = dist / dtSec;

      // 通道 1：竖直剑指向下劈（绝对画面比例：静止微晃 <= 0.05，真劈 >= 0.13）
      const downMoveTh = exitedFrame ? 0.095 : 0.13;
      const downSpeedTh = exitedFrame ? 0.50 : 0.65;
      bestRatio = Math.max(bestRatio, Math.min(dy / downMoveTh, downSpeed / downSpeedTh));

      if (dy >= downMoveTh && downSpeed >= downSpeedTh) {
        this._fireSlash(now, Math.atan2(dy, dx), downSpeed);
        return true;
      }

      // 通道 2：原地干脆折腕下甩（竖指高度差骤降 >= 14% 画面 且 指尖同步下移 >= 8%）
      const spanDrop = p.uprightSpan - latest.uprightSpan;
      if (p.uprightSpan > 0.10 && spanDrop >= 0.14 && dy >= 0.08 && downSpeed >= 0.45) {
        this._fireSlash(now, Math.atan2(dy, dx), spanDrop / dtSec);
        return true;
      }

      // 通道 3：横向 / 斜向干脆挥斩（18% 画面位移且排除纯向上抬手）
      const anyMoveTh = exitedFrame ? 0.14 : 0.18;
      const anySpeedTh = exitedFrame ? 0.68 : 0.85;
      bestRatio = Math.max(bestRatio, Math.min(dist / anyMoveTh, anySpeed / anySpeedTh));

      const isPureLift = dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.3;
      if (!isPureLift && dist >= anyMoveTh && anySpeed >= anySpeedTh) {
        this._fireSlash(now, Math.atan2(dy, dx), anySpeed);
        return true;
      }
    }

    this.lastSpeedRatio = Math.min(1, bestRatio);
    return false;
  }

  _drawSkeleton(ctx, lm, w, h, flashing, inCooldown) {
    let strokeColor = 'rgba(200, 210, 225, 0.48)';
    let glowColor = null;
    let lineW = 1.5;

    if (flashing) {
      strokeColor = '#ffffff';
      glowColor = '#ffffff';
      lineW = 2.8;
    } else if (!inCooldown && this.gestureState === 'armed') {
      strokeColor = '#ff263d';
      glowColor = '#ff1a34';
      lineW = 2.5;
    } else if (!inCooldown && this.gestureState === 'charging') {
      strokeColor = '#ffae42';
      glowColor = '#ff9820';
      lineW = 2.0;
    }

    ctx.save();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = strokeColor;
    if (glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = flashing ? 16 : 10;
    }

    ctx.beginPath();
    for (const [i, j] of HAND_CONNECTIONS) {
      ctx.moveTo((1 - lm[i].x) * w, lm[i].y * h);
      ctx.lineTo((1 - lm[j].x) * w, lm[j].y * h);
    }
    ctx.stroke();

    for (let i = 0; i < lm.length; i++) {
      const px = (1 - lm[i].x) * w;
      const py = lm[i].y * h;
      const isSwordTip = i === 8 || i === 12;
      ctx.beginPath();
      ctx.arc(px, py, (this.gestureState !== 'idle' && isSwordTip) ? 4.8 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = (this.gestureState === 'armed' && isSwordTip) ? '#ffffff' : strokeColor;
      ctx.fill();
    }

    if (!inCooldown && this.gestureState === 'armed') {
      const tx = (1 - (lm[8].x + lm[12].x) * 0.5) * w;
      const ty = ((lm[8].y + lm[12].y) * 0.5) * h;
      ctx.beginPath();
      ctx.arc(tx, ty, 13, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 70, 90, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTrail(ctx, w, h) {
    if (this.trail.length < 2) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(this.trail[0].x * w, this.trail[0].y * h);
    for (let i = 1; i < this.trail.length; i++) {
      ctx.lineTo(this.trail[i].x * w, this.trail[i].y * h);
    }
    ctx.strokeStyle = 'rgba(255, 55, 75, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ff2038';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }

  _drawStatusMeters(ctx, w, h, now) {
    if (now < this.cooldownUntil) {
      const remain = (this.cooldownUntil - now) / this.cooldownMs;
      ctx.fillStyle = 'rgba(255, 45, 70, 0.9)';
      ctx.fillRect(0, h - 4, w * remain, 4);
    } else if (this.gestureState === 'charging' && this.chargeStartAt > 0) {
      const p = Math.min(1, (now - this.chargeStartAt) / this.armHoldMs);
      ctx.fillStyle = 'rgba(255, 174, 66, 0.9)';
      ctx.fillRect(0, h - 4, w * p, 4);
    } else if (this.gestureState === 'armed' && this.lastSpeedRatio > 0.05) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(0, h - 4, w * this.lastSpeedRatio, 4);
    }
  }
}
