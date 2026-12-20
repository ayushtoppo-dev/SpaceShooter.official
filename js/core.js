// Game rules, ship parts, profiles and the simulation. No graphics here.
export const WORLD_H = 450;
export const MAX_LEVEL = 100, BOSS_EVERY = 5, UPGRADE_MAX = 10;
export const BASE_HEALTH = 100, BASE_SPEED = 280, PLAYER_RADIUS = 18;
export const PLAYER_BULLET_SPEED = 650, ENEMY_BULLET_SPEED = 260;
export const SHOOT_COOLDOWN = 0.25, RAPID_COOLDOWN = 0.08, PVP_DAMAGE = 10;
export const MAX_PLAYERS = 5, DUEL_PLAYERS = 2;
export const STEP = 1 / 60;

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;
export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** World width for a screen aspect ratio (height is always 600). */
export function worldWidthFor(aspect) {
  return clamp(Math.round((WORLD_H * aspect) / 2) * 2, 600, 1100);
}

export const UPGRADES = {
  health: ["Max Health", "+20 max health per level", "❤️"],
  damage: ["Bullet Damage", "+1 damage per level", "💥"],
  speed: ["Ship Speed", "+25 speed per level", "⚡"],
};
export const upgradeCost = (lvl) => 50 * (lvl + 1);

export const PALETTE = [
  ["White", "#f0f0f0"], ["Red", "#e63c3c"], ["Orange", "#ff9628"], ["Yellow", "#fadc3c"],
  ["Lime", "#6edc50"], ["Cyan", "#46dce6"], ["Blue", "#466eff"], ["Purple", "#aa5af0"],
  ["Pink", "#ff78c8"], ["Gray", "#8c8c96"],
];
const ngon = (n, r) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);

// Convex polygons, drawn pointing right, radius = 1.
export const HULLS = {
  dart: { name: "Dart", price: 0, hp: 1.0, speed: 1.0, fire: 1.0,
    body: [[[1.5, 0], [-1, 0.9], [-0.5, 0]], [[1.5, 0], [-0.5, 0], [-1, -0.9]]],
    accent: [[[0.5, 0], [-0.5, 0.35], [-0.5, -0.35]]] },
  fighter: { name: "Fighter", price: 150, hp: 0.9, speed: 1.15, fire: 1.0,
    body: [[[1.6, 0], [0.3, 0.5], [-0.9, 0.5], [-0.9, -0.5], [0.3, -0.5]]],
    accent: [[[0.3, 0.5], [-1.0, 1.3], [-0.9, 0.5]], [[0.3, -0.5], [-0.9, -0.5], [-1.0, -1.3]]] },
  saucer: { name: "Saucer", price: 200, hp: 1.2, speed: 0.95, fire: 0.9,
    body: [ngon(8, 1.1)], accent: [ngon(8, 0.55), [[1.5, 0], [1.0, 0.2], [1.0, -0.2]]] },
  delta: { name: "Delta", price: 250, hp: 1.1, speed: 1.0, fire: 1.2,
    body: [[[1.2, 0], [-1, 1.3], [-1, -1.3]]], accent: [[[0.5, 0], [-0.6, 0.6], [-0.6, -0.6]]] },
  cruiser: { name: "Cruiser", price: 300, hp: 1.4, speed: 0.85, fire: 1.0,
    body: [[[1.3, 0], [0.6, 0.8], [-0.9, 0.8], [-1.2, 0], [-0.9, -0.8], [0.6, -0.8]]],
    accent: [[[0.8, 0], [0.2, 0.4], [-0.6, 0.4], [-0.6, -0.4], [0.2, -0.4]]] },
  stealth: { name: "Stealth", price: 400, hp: 0.8, speed: 1.25, fire: 1.15,
    body: [[[1.7, 0], [-0.2, 0.5], [-0.9, 0], [-0.2, -0.5]]],
    accent: [[[-0.2, 0.5], [-1.2, 1.1], [-0.9, 0]], [[-0.2, -0.5], [-0.9, 0], [-1.2, -1.1]]] },
};
export const HULL_ORDER = ["dart", "fighter", "saucer", "delta", "cruiser", "stealth"];
export const BULLET_STYLES = { round: ["Round", 0], laser: ["Laser", 120], plasma: ["Plasma", 200] };
export const STYLE_ORDER = ["round", "laser", "plasma"];
export const DEFAULT_SHIP = { hull: "dart", body: 0, accent: 5, bullet: 3, trail: 2, bstyle: "round" };
export const POWERUPS = ["rapid", "shield", "health"];
export const POWERUP_COLORS = { rapid: "#ff9628", shield: "#46dce6", health: "#6edc50" };
export const POWERUP_LETTER = { rapid: "R", shield: "S", health: "+" };
export const BOSS_NAMES = ["Nova Warden", "Twin Ring Overlord", "Swarm Queen"];
export const BOSS_COLORS = ["#dc143c", "#ff8c00", "#a020f0"];

export function sanitizeDesign(d) {
  const out = { ...DEFAULT_SHIP };
  if (!d || typeof d !== "object") return out;
  if (HULLS[d.hull]) out.hull = d.hull;
  if (BULLET_STYLES[d.bstyle]) out.bstyle = d.bstyle;
  for (const k of ["body", "accent", "bullet", "trail"]) {
    const v = parseInt(d[k], 10);
    if (Number.isFinite(v)) out[k] = clamp(v, 0, PALETTE.length - 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Profiles (saved in this device's localStorage)
// ---------------------------------------------------------------------------
const USERS_KEY = "spaceshooter.users.v2";
const SESSION_KEY = "spaceshooter.session.v2";
const DEFAULT_SETTINGS = {
  sound: true, music: true, volume: 0.8, haptics: true,
  stickSize: 1, leftHanded: false, autoAim: true, quality: "auto", server: "",
};

export function ensureUser(u) {
  u.coins ??= 0; u.maxLevel ??= 1;
  u.upgrades = { health: 0, damage: 0, speed: 0, ...(u.upgrades || {}) };
  u.ship = sanitizeDesign(u.ship);
  u.ownedHulls ??= ["dart"]; u.ownedStyles ??= ["round"];
  u.settings = { ...DEFAULT_SETTINGS, ...(u.settings || {}) };
  u.lastCode ??= "";
  return u;
}

function cyrb53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
async function hashPw(name, pw) {
  const s = `${name.toLowerCase()}:${pw}`;
  try {
    if (globalThis.crypto?.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch { /* fall through */ }
  return "c" + cyrb53(s);
}

export class Profiles {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.users = {};
    try { this.users = JSON.parse(storage.getItem(USERS_KEY) || "{}"); } catch { this.users = {}; }
    for (const u of Object.values(this.users)) ensureUser(u);
    this.key = null;
  }
  save() { try { this.storage.setItem(USERS_KEY, JSON.stringify(this.users)); } catch { /* storage full */ } }
  get user() { return this.key ? this.users[this.key] : null; }
  autoSignIn() {
    const k = this.storage.getItem(SESSION_KEY);
    if (k && this.users[k]) { this.key = k; return true; }
    return false;
  }
  signOut() { this.key = null; try { this.storage.removeItem(SESSION_KEY); } catch { /* ignore */ } }
  async signUp(name, pw) {
    name = name.trim(); const key = name.toLowerCase();
    if (name.length < 3) return [false, "Username needs at least 3 characters"];
    if (pw.length < 4) return [false, "Password needs at least 4 characters"];
    if (this.users[key]) return [false, "That username is taken"];
    this.users[key] = ensureUser({ name, pw: await hashPw(name, pw) });
    this.save();
    return this.signIn(name, pw);
  }
  async signIn(name, pw) {
    name = name.trim(); const key = name.toLowerCase();
    const u = this.users[key];
    if (!u || u.pw !== (await hashPw(name, pw))) return [false, "Wrong username or password"];
    this.key = key;
    try { this.storage.setItem(SESSION_KEY, key); } catch { /* ignore */ }
    return [true, "ok"];
  }
}

export function playerStats(user, mode) {
  const hull = HULLS[user.ship.hull];
  if (mode === "ffa") return { hp: BASE_HEALTH, speed: BASE_SPEED, dmg: PVP_DAMAGE, fire: 1 };
  const up = user.upgrades;
  return { hp: Math.floor((BASE_HEALTH + 20 * up.health) * hull.hp), speed: (BASE_SPEED + 25 * up.speed) * hull.speed,
    dmg: 1 + up.damage, fire: hull.fire };
}
export function makeCfg(id, name, design, stats, mode) {
  design = sanitizeDesign(design);
  if (mode === "ffa") stats = { hp: BASE_HEALTH, speed: BASE_SPEED, dmg: PVP_DAMAGE, fire: 1 };
  else {
    stats = {
      hp: clamp(Math.floor(+stats?.hp || 100), 50, 500), speed: clamp(+stats?.speed || BASE_SPEED, 100, 700),
      dmg: clamp(Math.floor(+stats?.dmg || 1), 1, 20), fire: clamp(+stats?.fire || 1, 0.5, 2),
    };
  }
  return { id, name: String(name ?? "Pilot").slice(0, 16), design, ...stats };
}

// ---------------------------------------------------------------------------
// Simulation (y axis points UP, angles in degrees, 0 = right, counter-clockwise)
// ---------------------------------------------------------------------------
export class SimShip {
  constructor(cfg, x, y, angle) {
    this.id = cfg.id; this.name = cfg.name; this.design = cfg.design;
    this.maxHealth = cfg.hp; this.health = cfg.hp; this.speed = cfg.speed; this.damage = cfg.dmg; this.fire = cfg.fire;
    this.x = x; this.y = y; this.angle = angle; this.radius = PLAYER_RADIUS;
    this.cooldown = 0; this.rapid = 0; this.shield = 0; this.score = 0; this.kills = 0; this.vx = 0; this.vy = 0;
  }
  get alive() { return this.health > 0; }
  hurt(a) { if (this.shield > 0) return false; this.health = Math.max(0, this.health - a); return true; }
  heal(a) { this.health = Math.min(this.maxHealth, this.health + a); }
}
class SimBullet {
  constructor(x, y, angle, speed, damage, owner, radius = 4) {
    this.x = x; this.y = y; this.angle = angle; this.speed = speed; this.damage = damage; this.owner = owner; this.radius = radius;
    this.cx = Math.cos(rad(angle)); this.sy = Math.sin(rad(angle));
  }
}
class SimEnemy {
  constructor(level, W, H) {
    const side = Math.floor(Math.random() * 4);
    if (side === 0) { this.x = Math.random() * W; this.y = H + 20; }
    else if (side === 1) { this.x = W + 20; this.y = Math.random() * H; }
    else if (side === 2) { this.x = Math.random() * W; this.y = -20; }
    else { this.x = -20; this.y = Math.random() * H; }
    this.speed = Math.min(220, 60 + Math.random() * 50 + level * 1.2);
    this.maxHealth = 1 + Math.floor(level / 8); this.health = this.maxHealth;
    this.radius = 16; this.angle = 0;
    this.shootInterval = Math.max(1.2, 3.2 - level * 0.02);
    this.shootTimer = 1.5 + Math.random() * 2;
  }
}
class SimBoss {
  constructor(level, n, W, H) {
    this.level = level; this.kind = (Math.floor(level / BOSS_EVERY) - 1) % 3; this.W = W; this.H = H;
    this.x = W / 2; this.y = H - 110; this.radius = 48;
    this.maxHealth = Math.floor((40 + level * 4) * (1 + 0.7 * (n - 1))); this.health = this.maxHealth;
    this.t = 0; this.attackTimer = 2; this.specialTimer = 7;
  }
}
class SimPowerUp {
  constructor(x, y, kind) { this.x = x; this.y = y; this.kind = kind || POWERUPS[Math.floor(Math.random() * 3)]; this.radius = 13; }
}

export class Sim {
  /** mode: 'coop' (also single player) or 'ffa' (players shoot each other) */
  constructor(mode, level, cfgs, W = 800, H = WORLD_H) {
    this.mode = mode; this.level = level; this.W = W; this.H = H;
    this.ships = []; this.shipMap = new Map();
    const n = Math.max(1, cfgs.length); this.startCount = cfgs.length;
    cfgs.forEach((cfg, i) => {
      let x, y, face;
      if (mode === "ffa") {
        const a = (2 * Math.PI * i) / n;
        x = W / 2 + Math.cos(a) * W * 0.32; y = H / 2 + Math.sin(a) * H * 0.34;
        face = deg(Math.atan2(H / 2 - y, W / 2 - x));
      } else { x = W / 2 + (n === 1 ? 0 : (i - (n - 1) / 2) * 70); y = H / 2 - 60; face = 90; }
      const s = new SimShip(cfg, clamp(x, 30, W - 30), clamp(y, 30, H - 30), face);
      this.ships.push(s); this.shipMap.set(s.id, s);
    });
    this.bullets = []; this.enemyBullets = []; this.enemies = []; this.powerups = [];
    this.boss = null; this.bossDefeated = false;
    this.isBoss = mode === "coop" && level % BOSS_EVERY === 0;
    this.total = this.isBoss || mode !== "coop" ? 0 : Math.floor(Math.min(60, 8 + 2 * level) * (1 + 0.5 * (n - 1)));
    this.spawned = 0; this.defeated = 0; this.spawnTimer = 1; this.minionTimer = 5;
    this.skyTimer = mode === "ffa" ? 3 + Math.random() * 3 : 6 + Math.random() * 4;
    this.score = 0; this.state = "playing"; this.reward = 0; this.winner = null; this.events = [];
    if (this.isBoss) this.boss = new SimBoss(level, n, W, H);
  }
  aliveShips() { return this.ships.filter((s) => s.alive); }
  removePlayer(id) { const s = this.shipMap.get(id); if (s) s.health = 0; }
  _emit(ev) { if (this.events.length < 200) this.events.push(ev); }
  _boom(x, y, big) { this._emit(["boom", Math.round(x), Math.round(y), big]); }
  _hurt(s, amount) {
    if (s.hurt(amount)) { this._emit(["hurt", s.id]); if (!s.alive) this._boom(s.x, s.y, 1); return true; }
    return false;
  }
  popEvents() { const e = this.events.length > 80 ? this.events.slice(-80) : this.events; this.events = []; return e; }

  _nearestHostile(me) {
    let best = null, bd = Infinity;
    const test = (x, y) => {
      if (x < 0 || x > this.W || y < 0 || y > this.H) return;
      const d = (x - me.x) ** 2 + (y - me.y) ** 2;
      if (d < bd) { bd = d; best = [x, y]; }
    };
    if (this.mode === "coop") { for (const e of this.enemies) test(e.x, e.y); if (this.boss) test(this.boss.x, this.boss.y); }
    else for (const s of this.ships) if (s.alive && s.id !== me.id) test(s.x, s.y);
    return best;
  }
  _shoot(s) {
    if (s.cooldown > 0) return;
    s.cooldown = (s.rapid > 0 ? RAPID_COOLDOWN : SHOOT_COOLDOWN) / s.fire;
    const a = rad(s.angle), d = s.radius + 4;
    this.bullets.push(new SimBullet(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, s.angle, PLAYER_BULLET_SPEED, s.damage, s.id));
    this._emit(["shoot", s.id]);
  }
  _applyInput(s, inp, dt) {
    let mx = Number(inp.mx) || 0, my = Number(inp.my) || 0;
    const n = Math.hypot(mx, my);
    if (n > 1) { mx /= n; my /= n; }
    s.vx = mx * s.speed; s.vy = my * s.speed;
    s.x = clamp(s.x + s.vx * dt, s.radius, this.W - s.radius);
    s.y = clamp(s.y + s.vy * dt, s.radius, this.H - s.radius);
    const auto = !!inp.auto; let target = null;
    if (auto) {
      target = this._nearestHostile(s);
      if (target) s.angle = deg(Math.atan2(target[1] - s.y, target[0] - s.x));
      else if (n > 0.1) s.angle = deg(Math.atan2(my, mx));
    } else { const a = Number(inp.aim); if (Number.isFinite(a)) s.angle = a; }
    if (inp.fire && (!auto || target)) this._shoot(s);
  }

  update(dt, inputs) {
    if (this.state !== "playing") return;
    dt = Math.min(dt, 0.05);
    for (const s of this.ships) {
      if (!s.alive) continue;
      s.cooldown -= dt; s.rapid = Math.max(0, s.rapid - dt); s.shield = Math.max(0, s.shield - dt);
      this._applyInput(s, inputs[s.id] || {}, dt);
    }
    const alive = this.aliveShips();
    this.skyTimer -= dt;
    if (this.skyTimer <= 0) {
      this.powerups.push(new SimPowerUp(30 + Math.random() * (this.W - 60), this.H + 15));
      this.skyTimer = this.mode === "ffa" ? 5 + Math.random() * 4 : 8 + Math.random() * 6;
    }
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i]; pu.y -= 55 * dt;
      if (pu.y < -20) { this.powerups.splice(i, 1); continue; }
      for (const s of alive) {
        if (dist(pu.x, pu.y, s.x, s.y) < pu.radius + s.radius) {
          if (pu.kind === "rapid") s.rapid = 8; else if (pu.kind === "shield") s.shield = 6; else s.heal(30);
          this._emit(["pickup", s.id, pu.kind]); this.powerups.splice(i, 1); break;
        }
      }
    }
    if (this.mode === "coop") this._updateCoop(dt, alive); else this._updateFfa(dt, alive);
  }

  _bossUpdate(dt, alive) {
    const b = this.boss; b.t += dt;
    b.x = this.W / 2 + Math.sin(b.t * 0.6) * (this.W / 2 - b.radius - 20);
    b.y = this.H - 110 + Math.sin(b.t * 1.1) * 25;
    if (!alive.length) return;
    let t = alive[0], bd = Infinity;
    for (const s of alive) { const d = (s.x - b.x) ** 2 + (s.y - b.y) ** 2; if (d < bd) { bd = d; t = s; } }
    const aim = deg(Math.atan2(t.y - b.y, t.x - b.x));
    const ring = (count, speed, offset = 0) => { for (let i = 0; i < count; i++) this.enemyBullets.push(new SimBullet(b.x, b.y, offset + (i * 360) / count, speed, 8, -2, 6)); };
    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.attackTimer = Math.max(0.8, 1.9 - b.level * 0.01);
      const n = 3 + b.kind * 2;
      for (let i = 0; i < n; i++) this.enemyBullets.push(new SimBullet(b.x, b.y, aim + (i - (n - 1) / 2) * 14, 240, 8, -2, 6));
    }
    b.specialTimer -= dt;
    if (b.specialTimer <= 0) {
      b.specialTimer = Math.max(4, 8 - b.level * 0.03);
      if (b.kind === 0) ring(20, 190);
      else if (b.kind === 1) { ring(16, 170); ring(16, 260, 11.25); }
      else {
        ring(12, 200);
        for (let i = 0; i < 3; i++) { const m = new SimEnemy(b.level, this.W, this.H); m.x = b.x + (Math.random() - 0.5) * 80; m.y = b.y - 20; this.enemies.push(m); }
      }
    }
  }

  _updateCoop(dt, alive) {
    const n = Math.max(1, this.startCount);
    if (!this.isBoss) {
      if (this.spawned < this.total) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.enemies.push(new SimEnemy(this.level, this.W, this.H)); this.spawned++;
          this.spawnTimer = Math.max(0.3, (1.3 - 0.01 * this.level) / (1 + 0.3 * (n - 1)));
        }
      }
    } else if (this.boss) {
      this.minionTimer -= dt;
      if (this.minionTimer <= 0 && this.enemies.length < 5 + n) {
        this.enemies.push(new SimEnemy(this.level, this.W, this.H));
        this.minionTimer = Math.max(2.5, 5 - this.level * 0.02);
      }
      this._bossUpdate(dt, alive);
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (alive.length) {
        let t = alive[0], bd = Infinity;
        for (const s of alive) { const d = (s.x - e.x) ** 2 + (s.y - e.y) ** 2; if (d < bd) { bd = d; t = s; } }
        e.angle = deg(Math.atan2(t.y - e.y, t.x - e.x));
        const a = rad(e.angle); e.x += Math.cos(a) * e.speed * dt; e.y += Math.sin(a) * e.speed * dt;
        e.shootTimer -= dt;
        if (e.shootTimer <= 0 && e.x > 0 && e.x < this.W && e.y > 0 && e.y < this.H) {
          e.shootTimer = e.shootInterval * (0.8 + Math.random() * 0.5);
          this.enemyBullets.push(new SimBullet(e.x, e.y, e.angle, ENEMY_BULLET_SPEED, 5, -1, 5));
        }
      }
      for (const s of alive) {
        if (dist(e.x, e.y, s.x, s.y) < e.radius + s.radius) {
          this._hurt(s, 10); this._boom(e.x, e.y, 0); this.enemies.splice(i, 1); this.defeated++; break;
        }
      }
    }
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.cx * b.speed * dt; b.y += b.sy * b.speed * dt;
      if (b.x < -20 || b.x > this.W + 20 || b.y < -20 || b.y > this.H + 20) { this.bullets.splice(i, 1); continue; }
      let hit = false;
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (dist(b.x, b.y, e.x, e.y) < b.radius + e.radius) {
          e.health -= b.damage; hit = true;
          if (e.health <= 0) {
            this._boom(e.x, e.y, 0); this.enemies.splice(j, 1); this.score += 10; this.defeated++;
            const o = this.shipMap.get(b.owner); if (o) o.score += 10;
            if (Math.random() < 0.12) this.powerups.push(new SimPowerUp(e.x, e.y));
          }
          break;
        }
      }
      if (!hit && this.boss && dist(b.x, b.y, this.boss.x, this.boss.y) < b.radius + this.boss.radius) {
        this.boss.health -= b.damage; hit = true;
        if (this.boss.health <= 0) {
          this.score += 100; const o = this.shipMap.get(b.owner); if (o) o.score += 100;
          this._boom(this.boss.x, this.boss.y, 1);
          this.powerups.push(new SimPowerUp(this.boss.x - 30, this.boss.y), new SimPowerUp(this.boss.x + 30, this.boss.y));
          this.boss = null; this.bossDefeated = true; this.enemyBullets.length = 0; this.enemies.length = 0;
        }
      }
      if (hit) this.bullets.splice(i, 1);
    }
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      b.x += b.cx * b.speed * dt; b.y += b.sy * b.speed * dt;
      if (b.x < -20 || b.x > this.W + 20 || b.y < -20 || b.y > this.H + 20) { this.enemyBullets.splice(i, 1); continue; }
      for (const s of alive) {
        if (dist(b.x, b.y, s.x, s.y) < b.radius + s.radius) { this._hurt(s, b.damage); this.enemyBullets.splice(i, 1); break; }
      }
    }
    if (!this.aliveShips().length) this.state = "game_over";
    else if ((this.isBoss && this.bossDefeated) || (!this.isBoss && this.defeated >= this.total)) {
      this.state = "level_complete"; this.reward = 10 + 5 * this.level + (this.isBoss ? 50 : 0);
    }
  }

  _updateFfa(dt, alive) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.cx * b.speed * dt; b.y += b.sy * b.speed * dt;
      if (b.x < -20 || b.x > this.W + 20 || b.y < -20 || b.y > this.H + 20) { this.bullets.splice(i, 1); continue; }
      for (const s of alive) {
        if (s.id !== b.owner && s.alive && dist(b.x, b.y, s.x, s.y) < b.radius + s.radius) {
          const wasAlive = s.alive; this._hurt(s, b.damage);
          if (wasAlive && !s.alive) { const k = this.shipMap.get(b.owner); if (k) { k.kills++; k.score += 100; } }
          this.bullets.splice(i, 1); break;
        }
      }
    }
    const left = this.aliveShips();
    if (this.startCount >= 2 && left.length <= 1) { this.state = "over"; this.winner = left.length ? left[0].id : null; }
  }

  /** Compact state for the network. */
  snapshot() {
    const kindIdx = (k) => POWERUPS.indexOf(k);
    return {
      st: this.state, lv: this.level, md: this.mode, W: this.W, H: this.H,
      p: this.ships.map((s) => [s.id, Math.round(s.x), Math.round(s.y), Math.round(s.angle) % 360, Math.ceil(s.health),
        s.maxHealth, Math.ceil(s.shield), Math.ceil(s.rapid), s.score, s.kills, Math.round(s.vx), Math.round(s.vy)]),
      e: this.enemies.map((e) => [Math.round(e.x), Math.round(e.y), Math.round(e.angle) % 360, e.health, e.maxHealth, Math.round(e.speed)]),
      b: this.bullets.concat(this.enemyBullets).map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.angle) % 360, b.owner, b.speed]),
      u: this.powerups.map((u) => [Math.round(u.x), Math.round(u.y), kindIdx(u.kind)]),
      bs: this.boss ? [Math.round(this.boss.x), Math.round(this.boss.y), this.boss.health, this.boss.maxHealth, this.boss.kind] : null,
      left: !this.isBoss ? Math.max(0, this.total - this.defeated) : 0, sc: this.score, rew: this.reward,
      win: this.winner === null ? -1 : this.winner,
    };
  }
}
