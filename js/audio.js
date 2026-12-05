/**
 * 纯 Web Audio API 程序化合成宿傩「网状解」四段式音效：
 * 1) 0.00s ~ 0.19s：极速交错多道锋刃破空（唰唰唰唰！）
 * 2) ~0.22s：极短锋芒收束吸气切音
 * 3) ~0.36s ~ 0.50s：刻意留出 0.14s 真空死寂（放大完好大楼即将崩解的压迫感！）
 * 4) 0.50s 瞬间：空间重低音炸裂 + 玻璃爆碎 + 摩天楼坍塌轰鸣！
 */
export class SukunaAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  _createNoiseBuffer(ctx, duration) {
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  playReadyTick() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(82, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /**
   * 同步四段式音效：极速连斩 -> 干脆收锋 -> 真空静默 -> 轰然崩开
   */
  playSequentialNetDismantle(
    slashOffsetsSec = [0, 0.025, 0.05, 0.08, 0.11, 0.14, 0.17],
    vanishDelaySec = 0.36,
    collapseDelaySec = 0.50
  ) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 极速交错利刃破空（每道短促干脆，确保在 vanishDelaySec 前收干净，留出真空死寂！）
    const sharedNoise = this._createNoiseBuffer(ctx, 0.16);
    slashOffsetsSec.forEach((offset, idx) => {
      const t0 = now + offset;
      const isAccent = idx === 0 || idx === slashOffsetsSec.length - 1 || idx % 3 === 0;

      const src = ctx.createBufferSource();
      src.buffer = sharedNoise;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const startFreq = 3600 + (idx % 4) * 780 + Math.random() * 360;
      bp.frequency.setValueAtTime(startFreq, t0);
      bp.frequency.exponentialRampToValueAtTime(860 + (idx % 3) * 180, t0 + 0.11);
      bp.Q.value = isAccent ? 3.0 : 2.2;

      const gain = ctx.createGain();
      const peak = isAccent ? 0.32 : 0.19;
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.12);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + 0.13);

      // 高频刀锋啸叫
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sawtooth';
      const f = 1900 + (idx % 5) * 440;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.28, t0 + 0.085);

      og.gain.setValueAtTime(0.001, t0);
      og.gain.linearRampToValueAtTime(isAccent ? 0.068 : 0.035, t0 + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);

      osc.connect(og);
      og.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.105);
    });

    // 2. 特效全消前极短的一声高频“收锋断弦”清脆尾音（随后进入 0.14s 绝对静默！）
    const snapT = now + Math.max(0.18, vanishDelaySec - 0.06);
    const snapOsc = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snapOsc.type = 'sine';
    snapOsc.frequency.setValueAtTime(2400, snapT);
    snapOsc.frequency.exponentialRampToValueAtTime(480, snapT + 0.055);
    snapGain.gain.setValueAtTime(0.001, snapT);
    snapGain.gain.linearRampToValueAtTime(0.05, snapT + 0.008);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, snapT + 0.06);
    snapOsc.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapOsc.start(snapT);
    snapOsc.stop(snapT + 0.065);

    // 3. 静默结束、大楼瞬间崩开那一刹那：空间重低音爆鸣 + 碎玻璃雨 + 混凝土坍塌！
    const collapseTime = now + collapseDelaySec;

    // 重低音空间炸裂
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(130, collapseTime);
    subOsc.frequency.exponentialRampToValueAtTime(26, collapseTime + 0.48);

    subGain.gain.setValueAtTime(0.001, collapseTime);
    subGain.gain.linearRampToValueAtTime(0.55, collapseTime + 0.025);
    subGain.gain.exponentialRampToValueAtTime(0.0001, collapseTime + 0.54);

    subOsc.connect(subGain);
    subGain.connect(ctx.destination);
    subOsc.start(collapseTime);
    subOsc.stop(collapseTime + 0.56);

    // 碎玻璃爆裂
    const glassSrc = ctx.createBufferSource();
    glassSrc.buffer = this._createNoiseBuffer(ctx, 0.58);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3400, collapseTime);

    const glassGain = ctx.createGain();
    glassGain.gain.setValueAtTime(0.001, collapseTime);
    glassGain.gain.linearRampToValueAtTime(0.28, collapseTime + 0.022);
    glassGain.gain.exponentialRampToValueAtTime(0.001, collapseTime + 0.55);

    glassSrc.connect(hp);
    hp.connect(glassGain);
    glassGain.connect(ctx.destination);
    glassSrc.start(collapseTime);
    glassSrc.stop(collapseTime + 0.58);

    // 摩天楼坍塌轰鸣
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this._createNoiseBuffer(ctx, 2.05);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(290, collapseTime);
    lp.frequency.exponentialRampToValueAtTime(65, collapseTime + 1.85);

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, collapseTime);
    rumbleGain.gain.linearRampToValueAtTime(0.48, collapseTime + 0.14);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, collapseTime + 1.95);

    rumbleSrc.connect(lp);
    lp.connect(rumbleGain);
    rumbleGain.connect(ctx.destination);
    rumbleSrc.start(collapseTime);
    rumbleSrc.stop(collapseTime + 2.0);
  }
}
