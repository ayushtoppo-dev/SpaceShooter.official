import * as C from "./core.js";
import { CONFIG } from "./config.js";

const TAU = Math.PI * 2;
const PARTICLE_COLORS = ["#ffc83c", "#ff7828", "#ff461e", "#ffffc8", "#46dce6"];
const BG_TILE = 512;

export class Renderer {
  constructor(canvas, assets) {
    this.canvas = canvas; this.assets = assets;
    this.ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
    this.dpr = 1; this.cw = 0; this.ch = 0; this.u = 1;
    this.W = 900; this.H = 600; this.s = 1; this.ox = 0; this.oy = 0;
    this.sprites = new Map(); this.urls = new Map(); this.glows = new Map();
    this.bgCanvas = null; this.layers = [];
    this.insets = { t: 0, r: 0, b: 0, l: 0 };
    this.lowQuality = false;
  }

  resize(maxDpr = 2) {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.cw = w; this.ch = h;
    this.u = C.clamp(Math.min(w, h * 1.6) / 520, 0.8, 1.9);
    const probe = document.getElementById("safe"), cs = probe ? getComputedStyle(probe) : null;
    const px = (n) => (cs ? parseFloat(cs[n]) || 0 : 0);
    this.insets = { t: px("paddingTop"), r: px("paddingRight"), b: px("paddingBottom"), l: px("paddingLeft") };
    this.buildBackground();
    this.setWorld(this.W, this.H);
  }

  setWorld(W, H) {
    this.W = W; this.H = H;
    this.s = Math.min(this.cw / W, this.ch / H);
    this.ox = (this.cw - W * this.s) / 2; this.oy = (this.ch - H * this.s) / 2;
  }
  toWorld(px, py) { return [(px - this.ox) / this.s, this.H - (py - this.oy) / this.s]; }

  // ---------------- background ----------------
  buildBackground() {
    const w = this.cw, h = this.ch, c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    const img = this.assets.image("backgrounds", "space_bg");
    if (img) {
      const k = Math.max(w / img.width, h / img.height), iw = img.width * k, ih = img.height * k;
      g.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
    } else {
      const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, "#07061a"); grad.addColorStop(1, "#0b1030");
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      const blobs = [[0.15, 0.2, 0.5, "rgba(120,60,220,0.28)"], [0.85, 0.75, 0.55, "rgba(40,120,230,0.22)"], [0.6, 0.15, 0.4, "rgba(220,60,160,0.14)"]];
      for (const [bx, by, br, col] of blobs) {
        const rg = g.createRadialGradient(w * bx, h * by, 0, w * bx, h * by, Math.max(w, h) * br);
        rg.addColorStop(0, col); rg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = rg; g.fillRect(0, 0, w, h);
      }
      g.fillStyle = "#cfd6ff";
      for (let i = 0; i < Math.round((w * h) / 9000); i++) { g.globalAlpha = 0.25 + Math.random() * 0.5; const r = Math.random() < 0.9 ? 0.7 : 1.4; g.fillRect(Math.random() * w, Math.random() * h, r, r); }
    }
    this.bgCanvas = c;
    this.layers = [0.35, 0.8].map((alpha, li) => {
      const k = this.dpr, t = document.createElement("canvas"); t.width = t.height = BG_TILE * k; const tg = t.getContext("2d"); tg.scale(k, k);
      tg.fillStyle = "#fff";
      for (let i = 0; i < 28 + li * 14; i++) { tg.globalAlpha = alpha * (0.4 + Math.random() * 0.6); const r = 0.5 + Math.random() * (0.9 + li * 0.5); tg.beginPath(); tg.arc(Math.random() * BG_TILE, Math.random() * BG_TILE, r, 0, TAU); tg.fill(); }
      return t;
    });
  }
  drawBackground(t, parallax = true) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(this.bgCanvas, 0, 0, this.canvas.width, this.canvas.height);
    if (!parallax || this.lowQuality) return;
    const d = this.dpr;
    this.layers.forEach((tile, i) => {
      const off = (t * (6 + i * 14)) % BG_TILE, size = BG_TILE * d;
      for (let x = -size; x < this.canvas.width + size; x += size)
        for (let y = -size; y < this.canvas.height + size; y += size) ctx.drawImage(tile, x + off * d * 0.6, y + off * d, size, size);
    });
  }

  // ---------------- sprites ----------------
  shipSprite(design) {
    design = C.sanitizeDesign(design);
    const key = `${design.hull}|${design.body}|${design.accent}`;
    let sp = this.sprites.get(key);
    if (sp) return sp;
    const size = 320, PU = 88, c = document.createElement("canvas"); c.width = c.height = size;
    const g = c.getContext("2d"); g.translate(size / 2, size / 2);
    const hull = C.HULLS[design.hull];
    const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * PU, y * PU) : g.moveTo(x * PU, y * PU))); g.closePath(); g.fillStyle = fill; g.fill(); };
    hull.body.forEach((p) => poly(p, C.PALETTE[design.body][1]));
    hull.accent.forEach((p) => poly(p, C.PALETTE[design.accent][1]));
    sp = { c, size, PU }; this.sprites.set(key, sp); return sp;
  }
  shipURL(design) {
    const key = JSON.stringify(C.sanitizeDesign(design));
    let u = this.urls.get(key);
    if (!u) {
      const custom = this.assets.ship(C.sanitizeDesign(design).hull);
      u = custom ? custom.src : this.shipSprite(design).c.toDataURL();
      this.urls.set(key, u);
    }
    return u;
  }
  glow(color) {
    let c = this.glows.get(color);
    if (!c) {
      c = document.createElement("canvas"); c.width = c.height = 48; const g = c.getContext("2d");
      const rg = g.createRadialGradient(24, 24, 0, 24, 24, 24); rg.addColorStop(0, color); rg.addColorStop(0.35, color + "aa"); rg.addColorStop(1, color + "00");
      g.fillStyle = rg; g.fillRect(0, 0, 48, 48); this.glows.set(color, c);
    }
    return c;
  }

  /** Draw a ship at screen position (px,py) with `radius` px; works on any 2D context. */
  drawShipAt(ctx, design, px, py, angle, radius, t = 0, shield = false, dpr = this.dpr) {
    design = C.sanitizeDesign(design);
    const custom = this.assets.ship(design.hull);
    ctx.setTransform(dpr, 0, 0, dpr, px * dpr, py * dpr);
    if (custom) {
      const facing = CONFIG.SPRITE_POINTS === "up" ? 90 : 0, size = (CONFIG.SPRITE_SIZES.player / C.PLAYER_RADIUS) * radius;
      const k = size / Math.max(custom.width, custom.height);
      ctx.rotate(C.rad(facing - angle));
      ctx.drawImage(custom, (-custom.width * k) / 2, (-custom.height * k) / 2, custom.width * k, custom.height * k);
      ctx.rotate(-C.rad(facing - angle));
      if (shield) this.shieldRing(ctx, size * 0.55, t);
      return;
    }
    ctx.rotate(-C.rad(angle));
    const len = (0.9 + 0.35 * Math.sin(t * 30)) * radius;
    ctx.fillStyle = C.PALETTE[design.trail][1];
    ctx.beginPath(); ctx.moveTo(-0.9 * radius, 0.35 * radius); ctx.lineTo(-0.9 * radius - len, 0); ctx.lineTo(-0.9 * radius, -0.35 * radius); ctx.fill();
    const sp = this.shipSprite(design), k = radius / sp.PU;
    ctx.drawImage(sp.c, (-sp.size * k) / 2, (-sp.size * k) / 2, sp.size * k, sp.size * k);
    ctx.rotate(C.rad(angle));
    if (shield) this.shieldRing(ctx, radius + 7, t);
  }
  shieldRing(ctx, r, t) {
    ctx.strokeStyle = `rgba(70,220,230,${0.6 + 0.3 * Math.sin(t * 8)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  }

  // ---------------- game ----------------
  sprite(ctx, img, px, py, angle, size, rotate = true, dpr = this.dpr) {
    const k = size / Math.max(img.width, img.height);
    ctx.setTransform(dpr, 0, 0, dpr, px * dpr, py * dpr);
    if (rotate) ctx.rotate(C.rad((CONFIG.SPRITE_POINTS === "up" ? 90 : 0) - angle));
    ctx.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
  }

  drawGame(g) {
    const { view, roster, particles, nParticles, t } = g, ctx = this.ctx, d = this.dpr, s = this.s, S = CONFIG.SPRITE_SIZES, A = this.assets;
    this.setWorld(view.W, view.H);
    this.drawBackground(t, true);
    const sx = (x) => this.ox + x * s, sy = (y) => this.oy + (this.H - y) * s;
    // world border when the screen shape does not match the playfield
    if (Math.abs(this.cw - this.W * s) > 6 || Math.abs(this.ch - this.H * s) > 6) {
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.strokeStyle = "rgba(120,140,255,0.25)"; ctx.lineWidth = 2;
      ctx.strokeRect(this.ox, this.oy, this.W * s, this.H * s);
    }
    ctx.globalAlpha = 1;
    // power-ups
    for (let i = 0; i < view.nPowerups; i++) {
      const u = view.powerups[i], px = sx(u.x), py = sy(u.y), img = A.sprite("powerup_" + u.kind), pulse = 1 + 0.08 * Math.sin(t * 6 + i);
      if (img) this.sprite(ctx, img, px, py, 0, S.powerup * s * pulse, false);
      else {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); const r = 13 * s * pulse;
        ctx.fillStyle = C.POWERUP_COLORS[u.kind]; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#000"; ctx.font = `bold ${Math.round(14 * s)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(C.POWERUP_LETTER[u.kind], 0, 1);
      }
    }
    // enemies
    for (let i = 0; i < view.nEnemies; i++) {
      const e = view.enemies[i], px = sx(e.x), py = sy(e.y), img = A.enemy(e.mhp);
      if (img) this.sprite(ctx, img, px, py, e.a, S.enemy * s);
      else {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); ctx.rotate(-C.rad(e.a)); const r = 16 * s;
        ctx.fillStyle = e.mhp <= 1 ? "#3c5aff" : "#a03cdc";
        ctx.beginPath(); ctx.moveTo(r * 1.6, 0); ctx.lineTo(r * Math.cos(C.rad(140)), r * Math.sin(C.rad(140))); ctx.lineTo(r * Math.cos(C.rad(-140)), r * Math.sin(C.rad(-140))); ctx.closePath(); ctx.fill();
      }
      if (e.mhp > 1) {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); ctx.fillStyle = "#3c3c3c"; ctx.fillRect(-15 * s, -26 * s, 30 * s, 4 * s);
        ctx.fillStyle = "#e63c3c"; ctx.fillRect(-15 * s, -26 * s, (30 * s * Math.max(0, e.hp)) / e.mhp, 4 * s);
      }
    }
    // boss
    if (view.boss) {
      const b = view.boss, px = sx(b.x), py = sy(b.y), img = A.boss(b.kind);
      if (img) this.sprite(ctx, img, px, py, -90, S.boss * s);
      else {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); const r = 48 * s, col = C.BOSS_COLORS[b.kind % 3];
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.fillStyle = "#1e1e1e"; ctx.beginPath(); ctx.arc(0, 0, r * 0.55, 0, TAU); ctx.fill();
        ctx.fillStyle = "#e61e1e"; ctx.beginPath(); ctx.arc(0, 0, r * 0.25, 0, TAU); ctx.fill();
        ctx.fillStyle = col;
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * r * 0.8, -r * 0.2); ctx.lineTo(side * r * 1.5, r * 0.4); ctx.lineTo(side * r * 0.6, r * 0.5); ctx.fill(); }
      }
    }
    // bullets
    for (let i = 0; i < view.nBullets; i++) {
      const b = view.bullets[i], px = sx(b.x), py = sy(b.y);
      if (b.o >= 0) {
        const img = A.sprite("bullet_player");
        if (img) { this.sprite(ctx, img, px, py, b.a, S.bullet_player * s); continue; }
        const design = C.sanitizeDesign(roster.get(b.o)?.design), col = C.PALETTE[design.bullet][1];
        ctx.setTransform(d, 0, 0, d, 0, 0);
        if (design.bstyle === "laser") {
          const dx = Math.cos(C.rad(b.a)) * 10 * s, dy = -Math.sin(C.rad(b.a)) * 10 * s;
          ctx.strokeStyle = col; ctx.lineWidth = 3 * s; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(px - dx, py - dy); ctx.lineTo(px + dx, py + dy); ctx.stroke();
        } else if (design.bstyle === "plasma") {
          const gl = this.glow(col); ctx.drawImage(gl, px - 12 * s, py - 12 * s, 24 * s, 24 * s);
          ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(px, py, 2.5 * s, 0, TAU); ctx.fill();
        } else { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px, py, 4 * s, 0, TAU); ctx.fill(); }
      } else {
        const img = A.sprite(b.o === -1 ? "bullet_enemy" : "bullet_boss");
        if (img) { this.sprite(ctx, img, px, py, b.a, (b.o === -1 ? S.bullet_enemy : S.bullet_boss) * s); continue; }
        ctx.setTransform(d, 0, 0, d, 0, 0); ctx.fillStyle = b.o === -1 ? "#ff5a28" : "#e61e1e";
        ctx.beginPath(); ctx.arc(px, py, (b.o === -1 ? 5 : 6) * s, 0, TAU); ctx.fill();
      }
    }
    // ships
    const multi = view.nShips > 1;
    for (let i = 0; i < view.nShips; i++) {
      const p = view.ships[i]; if (p.hp <= 0) continue;
      const design = roster.get(p.id)?.design, px = sx(p.x), py = sy(p.y);
      if (multi && A.ship(C.sanitizeDesign(design).hull)) {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); ctx.strokeStyle = C.PALETTE[C.sanitizeDesign(design).body][1]; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, CONFIG.SPRITE_SIZES.player * 0.55 * s, 0, TAU); ctx.stroke();
      }
      this.drawShipAt(ctx, design, px, py, p.a, C.PLAYER_RADIUS * s, t, p.sh > 0);
      if (multi) {
        ctx.setTransform(d, 0, 0, d, px * d, py * d); ctx.fillStyle = g.localIds.includes(p.id) ? "#ffe066" : "#e6e6f0";
        ctx.font = `${Math.round(11 * s * 1.1)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
        ctx.fillText((roster.get(p.id)?.name || "P" + p.id).slice(0, 10), 0, -28 * s);
      }
    }
    // particles
    if (nParticles) {
      ctx.setTransform(d, 0, 0, d, 0, 0);
      if (!this.lowQuality) ctx.globalCompositeOperation = "lighter";
      let last = -1;
      for (let i = 0; i < nParticles; i++) {
        const p = particles[i], a = p.life / p.max;
        if (p.c !== last) { ctx.fillStyle = PARTICLE_COLORS[p.c]; last = p.c; }
        ctx.globalAlpha = a; const r = p.size * s * (0.4 + 0.6 * a);
        ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    if (g.flash > 0) { ctx.fillStyle = `rgba(255,0,0,${0.35 * Math.min(1, g.flash / 0.35)})`; ctx.fillRect(0, 0, this.cw, this.ch); }
    this.drawHud(g);
    this.drawSticks(g);
  }

  drawHud(g) {
    const { view, roster, localIds, t } = g, ctx = this.ctx, d = this.dpr, u = this.u, ins = this.insets;
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.textBaseline = "alphabetic";
    const pad = 10 * u, rh = 17 * u, fs = 11.5 * u, left = ins.l + pad;
    let y = ins.t + pad;
    const nameW = 78 * u, barW = C.clamp(this.cw * 0.16, 86 * u, 150 * u), buffs = [];
    const rows = view.ships.slice(0, view.nShips).sort((a, b) => a.id - b.id);
    ctx.font = `600 ${fs}px system-ui,sans-serif`; ctx.textAlign = "left";
    for (const p of rows) {
      const mine = localIds.includes(p.id);
      ctx.fillStyle = mine ? "#ffe066" : "#f2f2fa"; ctx.fillText((roster.get(p.id)?.name || "P" + p.id).slice(0, 9) + (view.mode === "ffa" ? ` ·${p.kl}` : ""), left, y + rh * 0.72);
      const bx = left + nameW;
      ctx.fillStyle = "rgba(255,255,255,0.14)"; this.roundRect(ctx, bx, y + 2, barW, rh - 5, 4 * u); ctx.fill();
      if (p.hp > 0) {
        const f = C.clamp(p.hp / Math.max(1, p.mhp), 0, 1);
        ctx.fillStyle = f > 0.35 ? "#6edc50" : "#ff4d4d"; this.roundRect(ctx, bx, y + 2, Math.max(4 * u, barW * f), rh - 5, 4 * u); ctx.fill();
      } else { ctx.fillStyle = "#ff6b6b"; ctx.fillText("DEAD", bx + 6, y + rh * 0.72); }
      if (mine) { if (p.rp > 0) buffs.push(`RAPID FIRE! ${p.rp}s`); if (p.sh > 0) buffs.push(`SHIELD ${p.sh}s`); }
      y += rh;
    }
    // centre
    ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.font = `700 ${15 * u}px system-ui,sans-serif`;
    const cx = this.cw / 2;
    const title = view.mode === "coop" ? `Level ${view.level}${view.boss ? "  ·  BOSS" : ""}` : (view.nShips === 2 ? "Duel" : "Free-for-all");
    ctx.fillText(title, cx, ins.t + pad + 14 * u);
    ctx.font = `${12 * u}px system-ui,sans-serif`; ctx.fillStyle = "#c0c4dc";
    if (view.mode === "coop" && !view.boss && view.left > 0) ctx.fillText(`Enemies left: ${view.left}`, cx, ins.t + pad + 31 * u);
    if (view.boss) {
      const bw = C.clamp(this.cw * 0.4, 120, 360 * u), bx = cx - bw / 2, by = ins.t + pad + 22 * u, f = C.clamp(view.boss.hp / Math.max(1, view.boss.mhp), 0, 1);
      ctx.fillStyle = "rgba(255,255,255,0.16)"; this.roundRect(ctx, bx, by, bw, 9 * u, 4 * u); ctx.fill();
      ctx.fillStyle = "#dc143c"; this.roundRect(ctx, bx, by, Math.max(4, bw * f), 9 * u, 4 * u); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.fillText(C.BOSS_NAMES[view.boss.kind % 3], cx, by + 24 * u);
    }
    // right (leave room for the pause button)
    ctx.textAlign = "right"; const rx = this.cw - ins.r - 64 * Math.max(1, u * 0.8);
    ctx.fillStyle = "#fff"; ctx.font = `700 ${14 * u}px system-ui,sans-serif`;
    if (view.mode === "coop") ctx.fillText(`Score ${view.score}`, rx, ins.t + pad + 14 * u);
    ctx.font = `800 ${13 * u}px system-ui,sans-serif`;
    buffs.forEach((b, i) => { ctx.fillStyle = b.startsWith("RAPID") ? "#ffb04d" : "#5ee6f2"; ctx.fillText(b, rx, ins.t + pad + 34 * u + i * 17 * u); });
    // boss alert
    if (t < g.alertUntil && Math.floor(t * 4) % 2 === 0) {
      ctx.textAlign = "center"; ctx.fillStyle = "#ff3030"; ctx.font = `900 ${30 * u}px system-ui,sans-serif`;
      ctx.shadowColor = "#ff0000"; ctx.shadowBlur = 14; ctx.fillText("BOSS ALERT!", cx, this.ch * 0.32); ctx.shadowBlur = 0;
    }
    if (g.debug) {
      ctx.textAlign = "left"; ctx.fillStyle = "#9fffa0"; ctx.font = `${11 * u}px ui-monospace,monospace`;
      ctx.fillText(`${g.fps} fps  ${g.ping ? g.ping + " ms" : ""}  ${this.lowQuality ? "low" : "high"}  ${view.nEnemies}e ${view.nBullets}b`, left, this.ch - ins.b - 8);
    }
  }

  drawSticks(g) {
    if (!g.touch) return;
    const ctx = this.ctx, u = this.u, R = 58 * u * g.stickSize;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.lineWidth = 3;
    for (const name of ["move", "aim"]) {
      const st = g.sticks[name];
      if (!st) {
        if (g.hint) {
          const cx = this.cw * (name === "move" === !g.leftHanded ? 0.18 : 0.82), cy = this.ch * 0.72;
          ctx.strokeStyle = "rgba(255,255,255,0.13)"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
          ctx.fillStyle = "rgba(255,255,255,0.2)"; ctx.font = `700 ${11 * u}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.fillText(name === "move" ? "MOVE" : "AIM + FIRE", cx, cy + 4);
        }
        continue;
      }
      const col = name === "move" ? "100,220,255" : "255,140,90";
      const grad = ctx.createRadialGradient(st.ox, st.oy, R * 0.2, st.ox, st.oy, R); grad.addColorStop(0, `rgba(${col},0.05)`); grad.addColorStop(1, `rgba(${col},0.22)`);
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(st.ox, st.oy, R, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(${col},0.7)`; ctx.beginPath(); ctx.arc(st.ox, st.oy, R, 0, TAU); ctx.stroke();
      const kx = st.ox + st.vx * R, ky = st.oy + st.vy * R;
      ctx.fillStyle = `rgba(${col},0.85)`; ctx.beginPath(); ctx.arc(kx, ky, R * 0.42, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)"; ctx.beginPath(); ctx.arc(kx - R * 0.1, ky - R * 0.12, R * 0.16, 0, TAU); ctx.fill();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
}
