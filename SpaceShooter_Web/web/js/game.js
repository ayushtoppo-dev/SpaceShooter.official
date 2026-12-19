import * as C from "./core.js";
import { Renderer } from "./render.js";
import { Input } from "./input.js";

const SNAP_INTERVAL = 1 / 30, INPUT_INTERVAL = 1 / 30;
const lerpAngle = (a, b, k) => a + (((b - a + 540) % 360) - 180) * k;
const slot = (arr, i, make) => arr[i] || (arr[i] = make());
const mkShip = () => ({ id: 0, x: 0, y: 0, a: 0, hp: 0, mhp: 1, sh: 0, rp: 0, sc: 0, kl: 0 });
const mkEnemy = () => ({ x: 0, y: 0, a: 0, hp: 1, mhp: 1 });
const mkBullet = () => ({ x: 0, y: 0, a: 0, o: 0 });
const mkPU = () => ({ x: 0, y: 0, kind: "rapid" });

/** Everything the renderer needs for one frame (arrays are reused, so no garbage per frame). */
class View {
  constructor() {
    this.W = 900; this.H = 600; this.mode = "coop"; this.level = 1; this.left = 0; this.score = 0;
    this.ships = []; this.nShips = 0; this.enemies = []; this.nEnemies = 0; this.bullets = []; this.nBullets = 0;
    this.powerups = []; this.nPowerups = 0; this.boss = null; this._boss = { x: 0, y: 0, hp: 0, mhp: 1, kind: 0 };
  }
  fromSim(sim, ex) {
    this.W = sim.W; this.H = sim.H; this.mode = sim.mode; this.level = sim.level; this.left = Math.max(0, sim.total - sim.defeated); this.score = sim.score;
    let n = 0;
    for (const s of sim.ships) {
      const o = slot(this.ships, n++, mkShip); o.id = s.id; o.x = C.clamp(s.x + s.vx * ex, 0, sim.W); o.y = C.clamp(s.y + s.vy * ex, 0, sim.H); o.a = s.angle;
      o.hp = Math.ceil(s.health); o.mhp = s.maxHealth; o.sh = Math.ceil(s.shield); o.rp = Math.ceil(s.rapid); o.sc = s.score; o.kl = s.kills;
    }
    this.nShips = n; n = 0;
    for (const e of sim.enemies) { const o = slot(this.enemies, n++, mkEnemy), a = C.rad(e.angle); o.x = e.x + Math.cos(a) * e.speed * ex; o.y = e.y + Math.sin(a) * e.speed * ex; o.a = e.angle; o.hp = e.health; o.mhp = e.maxHealth; }
    this.nEnemies = n; n = 0;
    for (const list of [sim.bullets, sim.enemyBullets]) for (const b of list) { const o = slot(this.bullets, n++, mkBullet); o.x = b.x + b.cx * b.speed * ex; o.y = b.y + b.sy * b.speed * ex; o.a = b.angle; o.o = b.owner; }
    this.nBullets = n; n = 0;
    for (const u of sim.powerups) { const o = slot(this.powerups, n++, mkPU); o.x = u.x; o.y = u.y - 55 * ex; o.kind = u.kind; }
    this.nPowerups = n;
    if (sim.boss) { const b = this._boss; b.x = sim.boss.x; b.y = sim.boss.y; b.hp = sim.boss.health; b.mhp = sim.boss.maxHealth; b.kind = sim.boss.kind; this.boss = b; } else this.boss = null;
  }
}

export class Session {
  constructor(engine, o) {
    this.engine = engine; this.source = o.source; this.mode = o.mode; this.level = o.level; this.kind = o.kind || "multi";
    this.W = o.W; this.H = o.H; this.roster = o.roster; this.localId = o.localId; this.localIds = [o.localId];
    this.cfgs = o.cfgs || null; this.net = o.net || null; this.mySpeed = o.mySpeed || C.BASE_SPEED;
    this.sim = null; this.view = new View(); this.acc = 0; this.sendT = 0; this.inbox = []; this.remote = {};
    this.events = []; this.netEvents = []; this.snap = null; this.snapAt = 0; this.prevState = "playing";
    this.rewarded = false; this.rewardText = ""; this.t = 0; this.smooth = new Map(); this.lastInput = null; this.startT = 0;
    if (this.source !== "client") this.makeSim();
    if (this.net) { this.net.onmessage = (m) => this.inbox.push(m); this.net.onclose = () => this.inbox.push({ t: "_closed" }); }
  }
  get isController() { return this.source !== "client"; }
  makeSim() {
    this.sim = new C.Sim(this.mode, this.level, [...this.cfgs.values()], this.W, this.H);
    this.acc = 0; this.rewarded = false; this.rewardText = ""; this.prevState = "playing";
  }
  startMsg() {
    const roster = {}; for (const [id, r] of this.roster) roster[id] = r;
    return { t: "start", mode: this.mode, level: this.level, kind: this.kind, W: this.W, H: this.H, roster };
  }
  restart(level) {
    this.level = level; this.makeSim(); this.events = []; this.netEvents = []; this.startT = this.t;
    if (this.source === "host") this.net.send(this.startMsg());
    this.engine.onSessionRestart();
  }
  nextLevel() { this.restart(Math.min(C.MAX_LEVEL, this.level + 1)); }
  retry() { this.restart(this.level); }
  rematch() { this.restart(this.mode === "coop" ? this.level : 1); }
  leave() { this.net?.close(); }

  localRow() {
    if (this.sim) { const s = this.sim.shipMap.get(this.localId); return s ? { x: s.x, y: s.y, a: s.angle } : null; }
    const st = this.smooth.get(this.localId); return st ? { x: st.x, y: st.y, a: st.a } : null;
  }

  update(dt) {
    this.t += dt;
    if (this.source === "client") return this.updateClient(dt);
    if (this.source === "host") this.processHostInbox();
    const frozen = this.engine.paused && this.source === "local";
    if (!frozen) {
      const inp = this.engine.input.read(this.localRow()); this.lastInput = inp;
      const inputs = { ...this.remote }; inputs[this.localId] = inp;
      this.acc += dt; let steps = 0;
      while (this.acc >= C.STEP && steps < 5) { this.sim.update(C.STEP, inputs); this.acc -= C.STEP; steps++; }
      if (steps === 5) this.acc = 0;
      const evs = this.sim.popEvents();
      if (evs.length) {
        for (const e of evs) this.events.push(e);
        if (this.source === "host") { for (const e of evs) this.netEvents.push(e); if (this.netEvents.length > 80) this.netEvents = this.netEvents.slice(-80); }
      }
    }
    if (this.source === "host") {
      this.sendT += dt;
      if (this.sendT >= SNAP_INTERVAL) { this.sendT = 0; const s = this.sim.snapshot(); s.ev = this.netEvents; this.netEvents = []; this.net.send({ t: "snap", s }); }
    }
    this.checkState(this.sim.state);
  }
  processHostInbox() {
    for (const m of this.inbox.splice(0)) {
      if (m.t === "in") this.remote[m.from] = { mx: m.mx, my: m.my, aim: m.aim, fire: m.fire, auto: m.auto };
      else if (m.t === "peer" && m.op === "leave" || m.t === "bye") { const id = m.id ?? m.from; this.sim.removePlayer(id); this.cfgs.delete(id); delete this.remote[id]; }
      else if (m.t === "peer" && m.op === "join") this.net.send({ t: "full", why: "That game has already started", to: m.id });
      else if (m.t === "_closed") this.engine.onNetLost("Lost connection to the server");
    }
  }
  updateClient(dt) {
    for (const m of this.inbox.splice(0)) {
      switch (m.t) {
        case "snap":
          if (m.s && typeof m.s === "object") {
            this.snap = m.s; this.snapAt = performance.now();
            if (Array.isArray(m.s.ev)) for (const e of m.s.ev.slice(-60)) this.events.push(e);
            this.checkState(m.s.st);
          }
          break;
        case "start": this.applyStart(m); break;
        case "closed": this.engine.onNetLost("The host ended the game"); return;
        case "_closed": this.engine.onNetLost("Disconnected from the server"); return;
        default: break;
      }
    }
    this.sendT += dt;
    if (this.sendT >= INPUT_INTERVAL) {
      this.sendT = 0; const inp = this.engine.input.read(this.localRow()); this.lastInput = inp;
      this.net.send({ t: "in", mx: inp.mx, my: inp.my, aim: inp.aim, fire: inp.fire, auto: inp.auto });
    }
  }
  applyStart(m) {
    this.mode = m.mode === "ffa" ? "ffa" : "coop"; this.level = m.level | 0 || 1; this.W = m.W || this.W; this.H = m.H || this.H;
    const roster = new Map();
    for (const [k, v] of Object.entries(m.roster || {})) roster.set(+k, { name: String(v.name || "Pilot").slice(0, 16), design: C.sanitizeDesign(v.design) });
    if (roster.size) this.roster = roster;
    this.snap = null; this.smooth.clear(); this.rewarded = false; this.rewardText = ""; this.prevState = "playing"; this.events = []; this.startT = this.t;
    this.engine.onSessionRestart();
  }
  checkState(st) { if (st !== this.prevState) { this.prevState = st; this.engine.onSessionState(this, st); } }

  /** What the end-of-round screen should show. */
  outcome() {
    if (this.sim) return { st: this.sim.state, lv: this.level, rew: this.sim.reward, win: this.sim.winner === null ? -1 : this.sim.winner, score: this.sim.score };
    const s = this.snap || {}; return { st: s.st, lv: s.lv, rew: s.rew, win: s.win, score: s.sc };
  }
  applyRewards(profiles) {
    if (this.rewarded) return; this.rewarded = true;
    const o = this.outcome(), user = profiles.user; if (!user) return;
    if (o.st === "level_complete") {
      user.coins += o.rew; user.maxLevel = Math.max(user.maxLevel, Math.min(C.MAX_LEVEL, o.lv + 1)); this.rewardText = `+${o.rew} coins`;
    } else if (o.st === "over") {
      const amt = this.localIds.includes(o.win) ? 25 : 5; user.coins += amt; this.rewardText = `+${amt} coins`;
    }
    profiles.save();
  }

  /** Fill this.view for drawing. Returns false when there is nothing to draw yet. */
  buildView(dt) {
    const v = this.view;
    if (this.sim) { v.fromSim(this.sim, this.engine.paused && this.source === "local" ? 0 : Math.min(this.acc, 0.05)); return true; }
    const s = this.snap; if (!s) return false;
    const ex = Math.min((performance.now() - this.snapAt) / 1000, 0.15);
    v.W = s.W || 900; v.H = s.H || 600; v.mode = s.md; v.level = s.lv; v.left = s.left; v.score = s.sc;
    let n = 0; const alive = s.st === "playing";
    for (const p of s.p) {
      const o = slot(v.ships, n++, mkShip), id = p[0], tx = C.clamp(p[1] + p[10] * ex, 0, v.W), ty = C.clamp(p[2] + p[11] * ex, 0, v.H);
      let st = this.smooth.get(id); if (!st) { st = { x: tx, y: ty, a: p[3] }; this.smooth.set(id, st); }
      if (id === this.localId && p[4] > 0 && alive && this.lastInput) {          // predict our own ship so it never feels laggy
        const inp = this.lastInput; let mx = inp.mx || 0, my = inp.my || 0; const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
        st.x = C.clamp(st.x + mx * this.mySpeed * dt, 18, v.W - 18); st.y = C.clamp(st.y + my * this.mySpeed * dt, 18, v.H - 18);
        const ex2 = tx - st.x, ey2 = ty - st.y;
        if (Math.hypot(ex2, ey2) > 90) { st.x = tx; st.y = ty; } else { const k = 1 - Math.exp(-dt * 7); st.x += ex2 * k; st.y += ey2 * k; }
        st.a = inp.aim !== undefined && !inp.auto ? inp.aim : lerpAngle(st.a, p[3], 1 - Math.exp(-dt * 20));
      } else { const k = 1 - Math.exp(-dt * 28); st.x += (tx - st.x) * k; st.y += (ty - st.y) * k; st.a = lerpAngle(st.a, p[3], k); }
      o.id = id; o.x = st.x; o.y = st.y; o.a = st.a; o.hp = p[4]; o.mhp = p[5]; o.sh = p[6]; o.rp = p[7]; o.sc = p[8]; o.kl = p[9];
    }
    v.nShips = n; n = 0;
    for (const e of s.e) { const o = slot(v.enemies, n++, mkEnemy), a = C.rad(e[2]); o.x = e[0] + Math.cos(a) * e[5] * ex; o.y = e[1] + Math.sin(a) * e[5] * ex; o.a = e[2]; o.hp = e[3]; o.mhp = e[4]; }
    v.nEnemies = n; n = 0;
    for (const b of s.b) { const o = slot(v.bullets, n++, mkBullet), a = C.rad(b[2]); o.x = b[0] + Math.cos(a) * b[4] * ex; o.y = b[1] + Math.sin(a) * b[4] * ex; o.a = b[2]; o.o = b[3]; }
    v.nBullets = n; n = 0;
    for (const u of s.u) { const o = slot(v.powerups, n++, mkPU); o.x = u[0]; o.y = u[1] - 55 * ex; o.kind = C.POWERUPS[u[2]] || "rapid"; }
    v.nPowerups = n;
    if (s.bs) { const b = v._boss; b.x = s.bs[0]; b.y = s.bs[1]; b.hp = s.bs[2]; b.mhp = s.bs[3]; b.kind = s.bs[4]; v.boss = b; } else v.boss = null;
    return true;
  }
}

const PCAP_HIGH = 420, PCAP_LOW = 140;
export class Engine {
  constructor({ canvas, assets, audio, profiles }) {
    this.canvas = canvas; this.assets = assets; this.audio = audio; this.profiles = profiles;
    this.renderer = new Renderer(canvas, assets); this.input = new Input(canvas, this.renderer);
    this.session = null; this.paused = false; this.overlay = false; this.ui = null;
    this.t = 0; this.last = 0; this.ema = 1 / 60; this.fps = 60; this.slowT = 0; this.warm = 0;
    this.pool = Array.from({ length: PCAP_HIGH }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, c: 0 }));
    this.nP = 0; this.pcap = PCAP_HIGH; this.flash = 0; this.alertUntil = 0; this.bossSeen = false; this.exhaust = 0;
    this.debug = /[?&]debug/.test(location.search); this.quality = "high"; this.settings = {};
    this.frameBound = (t) => this.frame(t);
  }
  init() {
    this.applySettings(this.profiles.user?.settings || {});
    this.renderer.resize(this.maxDpr());
    let timer = null; const onResize = () => { clearTimeout(timer); timer = setTimeout(() => this.renderer.resize(this.maxDpr()), 80); };
    window.addEventListener("resize", onResize); window.addEventListener("orientationchange", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    requestAnimationFrame(this.frameBound);
  }
  maxDpr() { return this.quality === "low" ? 1 : 2; }
  applySettings(s) {
    this.settings = s;
    this.audio.configure({ sound: s.sound ?? true, music: s.music ?? true, volume: s.volume ?? 0.8 });
    Object.assign(this.input.settings, { stickSize: s.stickSize ?? 1, leftHanded: !!s.leftHanded, autoAim: s.autoAim ?? true });
    const q = s.quality || "auto"; this.setQuality(q === "low" ? "low" : "high", q === "auto");
  }
  setQuality(q, auto = false) {
    this.auto = auto; if (q === this.quality && this.renderer.cw) return;
    this.quality = q; this.renderer.lowQuality = q === "low"; this.pcap = q === "low" ? PCAP_LOW : PCAP_HIGH; this.nP = Math.min(this.nP, this.pcap);
    if (this.renderer.cw) this.renderer.resize(this.maxDpr());
  }

  // ---------- session control ----------
  startSession(o) {
    this.stopSession(); this.session = new Session(this, o); this.session.startT = 0;
    this.nP = 0; this.flash = 0; this.alertUntil = 0; this.bossSeen = false; this.paused = false; this.overlay = false;
    this.input.setEnabled(true); document.body.classList.add("playing"); this.audio.setMusic("game");
    this.renderer.setWorld(o.W, o.H);
  }
  stopSession() {
    if (this.session) this.session.leave();
    this.session = null; this.paused = false; this.overlay = false; this.input.setEnabled(false);
    document.body.classList.remove("playing"); this.audio.setMusic("menu"); this.nP = 0;
  }
  setOverlay(open) {
    this.overlay = open; this.paused = open && this.session?.source === "local"; this.input.setEnabled(!open && !!this.session);
  }
  onSessionState(session, st) { this.ui?.onSessionState(session, st); }
  onSessionRestart() { this.nP = 0; this.bossSeen = false; this.alertUntil = 0; this.ui?.onSessionRestart(); }
  onNetLost(msg) { this.ui?.onNetLost(msg); }

  // ---------- effects ----------
  spawn(x, y, vx, vy, life, size, c) {
    if (this.nP >= this.pcap) return;
    const p = this.pool[this.nP++]; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.c = c;
  }
  boom(x, y, big) {
    const n = (big ? 38 : 14) * (this.quality === "low" ? 0.5 : 1);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * (big ? 220 : 130), life = 0.3 + Math.random() * (big ? 0.55 : 0.25);
      this.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, life, 2 + Math.random() * (big ? 3 : 1.5), (Math.random() * 4) | 0);
    }
  }
  haptic(ms) { if (this.settings.haptics !== false) try { navigator.vibrate?.(ms); } catch { /* ignore */ } }
  handleEvents(s) {
    const me = s.localIds;
    for (const ev of s.events.splice(0)) {
      switch (ev[0]) {
        case "boom": this.boom(ev[1], ev[2], ev[3]); this.audio.play("explosion", ev[3] ? 0.9 : 0.5, 0.05); if (ev[3]) this.haptic(40); break;
        case "shoot": if (me.includes(ev[1])) this.audio.play("shoot", 0.35, 0.07); break;
        case "pickup": if (me.includes(ev[1])) { this.audio.play("powerup", 0.8, 0.1); this.haptic(15); } break;
        case "hurt": if (me.includes(ev[1])) { this.flash = 0.35; this.audio.play("hurt", 0.7, 0.15); this.haptic(60); } break;
        default: break;
      }
    }
  }
  updateEffects(dt, view) {
    this.flash = Math.max(0, this.flash - dt);
    for (let i = this.nP - 1; i >= 0; i--) {
      const p = this.pool[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) { this.pool[i] = this.pool[this.nP - 1]; this.pool[this.nP - 1] = p; this.nP--; }
    }
    this.exhaust += dt;
    if (this.exhaust >= (this.quality === "low" ? 0.08 : 0.04)) {
      this.exhaust = 0;
      for (let i = 0; i < view.nShips; i++) {
        const sh = view.ships[i]; if (sh.hp <= 0) continue;
        const a = C.rad(sh.a + 180 + (Math.random() - 0.5) * 50), d = this.session.roster.get(sh.id)?.design;
        this.spawn(sh.x + Math.cos(C.rad(sh.a + 180)) * 16, sh.y + Math.sin(C.rad(sh.a + 180)) * 16, Math.cos(a) * 60, Math.sin(a) * 60, 0.15 + Math.random() * 0.15, 1.5 + Math.random() * 1.5, 4);
      }
    }
    const hasBoss = !!view.boss;
    if (hasBoss && !this.bossSeen) { this.alertUntil = this.t + 3; this.audio.play("boss", 0.9); }
    this.bossSeen = hasBoss;
  }

  // ---------- frame ----------
  adapt(dt) {
    this.warm += dt;
    if (!this.auto || this.quality === "low" || this.warm < 4) return;
    this.slowT = this.ema > 0.026 ? this.slowT + dt : Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 3) this.setQuality("low", true);
  }
  frame(now) {
    requestAnimationFrame(this.frameBound);
    if (!this.last) { this.last = now; return; }
    const raw = (now - this.last) / 1000; this.last = now;
    if (!(raw > 0)) return;
    const dt = Math.min(raw, 0.1);
    this.t += dt; this.ema += (dt - this.ema) * 0.05; this.fps = Math.round(1 / this.ema); this.adapt(dt);
    const s = this.session, r = this.renderer;
    if (!s) { r.drawBackground(this.t, true); return; }
    s.update(dt);
    if (!s.buildView(dt)) { r.drawBackground(this.t, true); return; }
    if (!this.paused) this.updateEffects(dt, s.view);
    this.handleEvents(s);
    const st = this.input.settings;
    r.drawGame({
      view: s.view, roster: s.roster, particles: this.pool, nParticles: this.nP, t: this.t, flash: this.flash, alertUntil: this.alertUntil,
      localIds: s.localIds, touch: this.input.touchMode && this.input.enabled, sticks: this.input.sticks, stickSize: st.stickSize, leftHanded: st.leftHanded,
      hint: s.t - s.startT < 9 && !this.overlay, debug: this.debug, fps: this.fps, ping: s.net?.rtt || 0,
    });
  }
}
