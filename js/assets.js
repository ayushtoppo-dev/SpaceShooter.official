// Loads your custom images/sounds (see ASSET_GUIDE.md) and plays sound effects + music.
// Anything missing falls back to built-in vector art and synthesized sounds.
export class Assets {
  constructor() { this.files = new Set(); this.images = new Map(); }
  async load() {
    try {
      const r = await fetch("assets/assets.json", { cache: "no-cache" });
      const j = await r.json();
      (j.files || []).forEach((f) => this.files.add(f));
    } catch { /* no custom assets */ }
    const imgs = [...this.files].filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
    await Promise.all(imgs.map((f) => new Promise((res) => {
      const im = new Image(); im.onload = () => { this.images.set(f, im); res(); }; im.onerror = () => res(); im.src = "assets/" + f;
    })));
  }
  find(folder, name, exts) { for (const e of exts) { const f = `${folder}/${name}.${e}`; if (this.files.has(f)) return f; } return null; }
  image(folder, name) { const f = this.find(folder, name, ["png", "webp", "jpg", "jpeg"]); return f ? this.images.get(f) || null : null; }
  sprite(name) { return this.image("sprites", name); }
  ship(hull) { return this.sprite("hull_" + hull) || this.sprite("player"); }
  enemy(tier) { for (let i = Math.min(tier, 8); i >= 1; i--) { const t = this.sprite("enemy_" + i); if (t) return t; } return this.sprite("enemy"); }
  boss(kind) { return this.sprite("boss_" + (kind + 1)) || this.sprite("boss"); }
}

export class AudioEngine {
  constructor(assets) {
    this.assets = assets; this.ctx = null; this.buffers = new Map(); this.last = new Map();
    this.sfxOn = true; this.musicOn = true; this.volume = 0.8; this.want = null; this.music = null; this.musicName = null;
    this.noise = null;
  }
  configure(settings) {
    this.sfxOn = !!settings.sound; this.musicOn = !!settings.music; this.volume = settings.volume;
    if (this.master) this.master.gain.value = this.volume;
    this.applyMusic();
  }
  /** Must be called from a touch/click (iOS and Chrome block audio until then). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0.5; this.musicGain.connect(this.master);
      const len = this.ctx.sampleRate; this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.loadBuffers();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }
  async loadBuffers() {
    const files = [...this.assets.files].filter((f) => /^sounds\/.+\.(wav|ogg|mp3)$/i.test(f));
    for (const f of files) {
      try {
        const ab = await (await fetch("assets/" + f)).arrayBuffer();
        const buf = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
        this.buffers.set(f.replace(/^sounds\//, "").replace(/\.[^.]+$/, ""), buf);
      } catch { /* skip bad file */ }
    }
    this.applyMusic();
  }
  play(name, vol = 1, gap = 0) {
    if (!this.ctx || !this.sfxOn || this.ctx.state !== "running") return;
    const now = performance.now();
    if (now - (this.last.get(name) || 0) < gap * 1000) return;
    this.last.set(name, now);
    const buf = this.buffers.get(name);
    if (buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; const g = this.ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(this.master); s.start(); return; }
    this.synth(name, vol);
  }
  tone(type, f0, f1, dur, vol, delay = 0) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  burst(dur, f0, f1, vol) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = "lowpass"; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  }
  synth(name, v) {
    switch (name) {
      case "shoot": this.tone("square", 900, 220, 0.09, 0.06 * v); break;
      case "explosion": this.burst(0.5, 1500, 80, 0.5 * v); this.tone("sine", 120, 40, 0.4, 0.3 * v); break;
      case "powerup": this.tone("triangle", 500, 700, 0.08, 0.15 * v); this.tone("triangle", 800, 1200, 0.12, 0.15 * v, 0.07); break;
      case "hurt": this.tone("sawtooth", 260, 70, 0.22, 0.2 * v); break;
      case "boss": for (let i = 0; i < 4; i++) this.tone("square", i % 2 ? 330 : 440, i % 2 ? 330 : 440, 0.28, 0.1 * v, i * 0.3); break;
      case "click": this.tone("sine", 700, 500, 0.05, 0.1 * v); break;
      case "win": [523, 659, 784, 1046].forEach((f, i) => this.tone("triangle", f, f, 0.16, 0.15 * v, i * 0.12)); break;
      case "lose": [392, 330, 262, 196].forEach((f, i) => this.tone("sawtooth", f, f * 0.98, 0.2, 0.12 * v, i * 0.16)); break;
      default: break;
    }
  }
  setMusic(which) { this.want = which; this.applyMusic(); }
  applyMusic() {
    const name = this.musicOn && this.want ? "music_" + this.want : null;
    if (name === this.musicName && (this.music || !name || !this.buffers.has(name))) return;
    if (this.music) { try { this.music.stop(); } catch { /* ignore */ } this.music = null; }
    this.musicName = name;
    if (name && this.ctx && this.buffers.has(name)) {
      const s = this.ctx.createBufferSource(); s.buffer = this.buffers.get(name); s.loop = true; s.connect(this.musicGain); s.start(); this.music = s;
    }
  }
}
