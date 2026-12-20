import * as C from "./core.js";

/**
 * Keyboard + mouse (desktop) and two floating touch sticks (phones/tablets).
 * Touch sticks are tracked by touch id and reconciled against the browser's list of
 * live touches on every event, so a stick can never get "stuck" after a cancelled touch.
 */
export class Input {
  constructor(canvas, renderer) {
    this.canvas = canvas; this.r = renderer;
    this.enabled = false; this.touchMode = false; this.lastTouch = 0;
    this.sticks = { move: null, aim: null };
    this.keys = new Set(); this.mouse = { x: 0, y: 0, down: false, seen: false };
    this.settings = { stickSize: 1, leftHanded: false, autoAim: true };
    this.attach();
  }
  attach() {
    const c = this.canvas, opt = { passive: false };
    c.addEventListener("touchstart", (e) => this.touchStart(e), opt);
    window.addEventListener("touchmove", (e) => this.touchMove(e), opt);
    window.addEventListener("touchend", (e) => this.touchEnd(e), opt);
    window.addEventListener("touchcancel", (e) => this.touchEnd(e), opt);
    for (const ev of ["gesturestart", "gesturechange"]) document.addEventListener(ev, (e) => e.preventDefault());
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", (e) => { if (this.enabled && ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault(); this.keys.add(e.code); });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    c.addEventListener("mousemove", (e) => this.mouseMove(e));
    c.addEventListener("mousedown", (e) => { if (e.button === 0 && this.realMouse(e)) { this.mouse.down = true; this.mouseMove(e); } });
    window.addEventListener("mouseup", (e) => { if (e.button === 0) this.mouse.down = false; });
    for (const ev of ["blur", "pagehide", "orientationchange", "resize", "contextmenu"]) window.addEventListener(ev, () => this.releaseAll());
    document.addEventListener("visibilitychange", () => this.releaseAll());
  }
  realMouse() { return performance.now() - this.lastTouch > 700; }   // ignore mouse events synthesised after a touch
  mouseMove(e) { if (!this.realMouse()) return; this.touchMode = false; this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.seen = true; }
  releaseAll() { this.sticks.move = null; this.sticks.aim = null; this.keys.clear(); this.mouse.down = false; }
  setEnabled(on) { this.enabled = on; if (!on) this.releaseAll(); }
  get R() { return 58 * this.r.u * this.settings.stickSize; }

  touchStart(e) {
    this.lastTouch = performance.now(); this.touchMode = true;
    if (!this.enabled) return;
    e.preventDefault();
    const half = window.innerWidth / 2;
    for (const t of e.changedTouches) {
      const onLeft = (t.clientX < half) !== this.settings.leftHanded, name = onLeft ? "move" : "aim";
      if (!this.sticks[name]) this.sticks[name] = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY, vx: 0, vy: 0 };
    }
    this.reconcile(e);
  }
  touchMove(e) {
    this.lastTouch = performance.now();
    if (!this.enabled) return;
    if (e.cancelable) e.preventDefault();
    for (const t of e.changedTouches) for (const name of ["move", "aim"]) {
      const st = this.sticks[name]; if (!st || st.id !== t.identifier) continue;
      st.x = t.clientX; st.y = t.clientY;
      let dx = st.x - st.ox, dy = st.y - st.oy; const len = Math.hypot(dx, dy), R = this.R;
      if (len > R) {                                   // the stick follows the thumb instead of stopping at the edge
        const over = len - R; st.ox += (dx / len) * over; st.oy += (dy / len) * over; dx = st.x - st.ox; dy = st.y - st.oy;
      }
      const l2 = Math.hypot(dx, dy) / R; let vx = dx / R, vy = dy / R;
      if (l2 > 1) { vx /= l2; vy /= l2; }
      if (l2 < 0.12) { vx = 0; vy = 0; }
      st.vx = vx; st.vy = vy;
    }
    this.reconcile(e);
  }
  touchEnd(e) { this.lastTouch = performance.now(); this.reconcile(e); }
  /** Drop every stick whose finger is no longer on the screen. */
  reconcile(e) {
    const live = new Set(); for (const t of e.touches) live.add(t.identifier);
    for (const name of ["move", "aim"]) if (this.sticks[name] && !live.has(this.sticks[name].id)) this.sticks[name] = null;
  }

  /** Build the input for the local player. `me` = {x,y,a} or null. */
  read(me) {
    const K = this.keys, s = this.sticks, inp = { mx: 0, my: 0, fire: false, auto: false };
    const kx = (K.has("KeyD") || K.has("ArrowRight") ? 1 : 0) - (K.has("KeyA") || K.has("ArrowLeft") ? 1 : 0);
    const ky = (K.has("KeyW") || K.has("ArrowUp") ? 1 : 0) - (K.has("KeyS") || K.has("ArrowDown") ? 1 : 0);
    if (kx || ky) { inp.mx = kx; inp.my = ky; } else if (s.move) { inp.mx = s.move.vx; inp.my = -s.move.vy; }
    if (this.touchMode || s.aim || s.move) {
      const a = s.aim;
      if (a && Math.hypot(a.vx, a.vy) > 0.25) { inp.aim = C.deg(Math.atan2(-a.vy, a.vx)); inp.fire = true; }
      else if (this.settings.autoAim) { inp.auto = true; inp.fire = true; }
      else inp.aim = me ? me.a : 0;
    } else if (this.mouse.seen && me) {
      const [wx, wy] = this.r.toWorld(this.mouse.x, this.mouse.y);
      inp.aim = C.deg(Math.atan2(wy - me.y, wx - me.x)); inp.fire = this.mouse.down;
    } else inp.aim = me ? me.a : 90;
    if (K.has("Space")) inp.fire = true;
    return inp;
  }
}
