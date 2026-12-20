import * as C from "./core.js";
import { CONFIG } from "./config.js";
import { Net, serverWsUrl } from "./net.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const worldW = () => C.worldWidthFor(window.innerWidth / Math.max(1, window.innerHeight));

export class UI {
  constructor({ engine, profiles, assets, audio }) {
    this.engine = engine; this.profiles = profiles; this.assets = assets; this.audio = audio; this.r = engine.renderer;
    this.root = $("#screen"); this.modalEl = $("#modal"); this.cardEl = $("#modalCard"); this.name = null;
    this.level = 1; this.lobby = null; this.ws = null; this.previewRaf = 0; this.busy = false; this.modalActs = {};
  }
  get user() { return this.profiles.user; }
  get settings() { return this.user.settings; }

  init() {
    this.engine.ui = this;
    this.root.addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (el && !el.disabled) { this.audio.unlock(); this.audio.play("click", 0.6); this.act(el.dataset.act, el); } });
    this.root.addEventListener("input", (e) => this.onInput(e)); this.root.addEventListener("change", (e) => this.onInput(e));
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      if (this.name === "login") this.act("signin"); else if (e.target.id === "code") this.act("join-go");
    });
    this.modalEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-m]"); if (el) { this.audio.unlock(); this.audio.play("click", 0.6); this.modalActs[el.dataset.m]?.(); }
      else if (e.target === this.modalEl && this.modalDismiss) this.closeModal();
    });
    $("#pause").addEventListener("click", () => { this.audio.unlock(); this.pauseMenu(); });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.engine.session) { if (this.modalOpen && this.pauseOpen) this.act("resume"); else if (!this.modalOpen) this.pauseMenu(); } });
    const unlock = () => { this.audio.unlock(); };
    window.addEventListener("pointerdown", unlock, { passive: true }); window.addEventListener("touchend", unlock, { passive: true });
  }

  start() {
    if (this.profiles.autoSignIn()) this.afterLogin(); else this.show("login");
  }
  afterLogin() {
    this.level = Math.min(this.level, this.user.maxLevel) || 1; this.engine.applySettings(this.settings); this.audio.setMusic("menu"); this.show("home");
  }

  // ------------------------------------------------------------ rendering
  show(name) {
    this.stopPreview(); this.name = name; this.render();
  }
  render() {
    const fn = this["screen_" + this.name]; if (!fn) return;
    this.root.innerHTML = fn.call(this); this.root.className = "screen s-" + this.name;
    this["after_" + this.name]?.();
  }
  toast(msg, ms = 2600) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove("show"), ms);
  }
  modal({ title, body = "", buttons = [], dismiss = false, cls = "" }) {
    this.modalActs = {};
    const btns = buttons.map((b, i) => { this.modalActs[i] = b.fn; return `<button class="btn ${b.cls || ""}" data-m="${i}">${esc(b.label)}</button>`; }).join("");
    this.cardEl.className = "card " + cls;
    this.cardEl.innerHTML = `<h2>${title}</h2><div class="mbody">${body}</div><div class="mbtns">${btns}</div>`;
    this.modalEl.classList.remove("hidden"); this.modalOpen = true; this.modalDismiss = dismiss; this.engine.setOverlay(true);
  }
  closeModal() {
    this.modalEl.classList.add("hidden"); this.modalOpen = false; this.pauseOpen = false;
    this.engine.setOverlay(false);
  }
  nav(active) {
    const tabs = [["home", "🏠", "Home"], ["workshop", "🔧", "Workshop"], ["store", "🛒", "Store"], ["settings", "⚙️", "Settings"]];
    return `<nav class="nav">${tabs.map(([k, i, l]) => `<button class="tab ${k === active ? "on" : ""}" data-act="go-${k}"><span>${i}</span>${l}</button>`).join("")}</nav>`;
  }
  topbar() {
    const u = this.user;
    return `<header class="topbar"><div class="who"><img class="avatar" alt="" src="${this.r.shipURL(u.ship)}"><div><b>${esc(u.name)}</b><small>Best level ${u.maxLevel}</small></div></div><div class="pill">🪙 ${u.coins}</div></header>`;
  }

  screen_login() {
    return `<div class="center"><div class="logo-big">SPACE<br>SHOOTER</div><p class="sub">Create a pilot profile or sign in.<br>Saved on this device.</p>
      <input id="u" class="input" placeholder="Username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20">
      <input id="p" class="input" type="password" placeholder="Password" autocomplete="current-password" maxlength="30">
      <div class="msg" id="msg"></div>
      <div class="row"><button class="btn primary" data-act="signin">Sign in</button><button class="btn" data-act="signup">Create account</button></div></div>`;
  }
  screen_home() {
    const u = this.user, lv = this.level;
    return `${this.topbar()}<main class="home"><h1 class="logo">SPACE SHOOTER</h1>
      <div class="modes">
        <button class="mode big" data-act="single"><span class="ico">🚀</span><b>Single Player</b><small>Start at level ${lv}</small></button>
        <button class="mode" data-act="multi"><span class="ico">👥</span><b>Multiplayer</b><small>Up to 5 pilots</small></button>
        <button class="mode" data-act="fvf"><span class="ico">⚔️</span><b>Friend vs Friend</b><small>1-vs-1 duel</small></button>
      </div>
      <div class="stepper"><button data-act="lvl-" aria-label="Lower level">−</button><span>Level <b>${lv}</b><small> / ${u.maxLevel} unlocked</small></span><button data-act="lvl+" aria-label="Higher level">+</button></div>
      </main>${this.nav("home")}`;
  }
  screen_together() {
    const t = this.together, multi = t === "multi";
    return `<header class="topbar"><button class="back" data-act="go-home">‹ Back</button><div class="pill">${multi ? "Multiplayer" : "Friend vs Friend"}</div></header>
      <main class="home"><h1 class="logo small">${multi ? "PLAY TOGETHER" : "DUEL A FRIEND"}</h1>
      <p class="sub">${multi ? "Co-op against the aliens, or free-for-all. Up to 5 players." : "1-vs-1. Both ships have equal stats - skill wins."}</p>
      <div class="modes two"><button class="mode big" data-act="host"><span class="ico">📡</span><b>Host a game</b><small>You get a 4-letter code</small></button>
      <button class="mode big" data-act="join"><span class="ico">🔑</span><b>Join with a code</b><small>Type your friend's code</small></button></div></main>`;
  }
  screen_join() {
    return `<header class="topbar"><button class="back" data-act="back-together">‹ Back</button><div class="pill">Join a game</div></header>
      <div class="center"><p class="sub">Enter the 4-letter code from your friend</p>
      <input id="code" class="input code" maxlength="4" placeholder="ABCD" autocapitalize="characters" autocomplete="off" spellcheck="false" inputmode="text">
      <div class="msg" id="msg"></div><button class="btn primary big" data-act="join-go">Join</button></div>`;
  }
  screen_lobby() {
    const L = this.lobby, isHost = L.role === "host", multi = L.kind === "multi";
    const cards = [...L.players.entries()].sort((a, b) => a[0] - b[0]).map(([id, p]) =>
      `<div class="pcard"><img alt="" src="${this.r.shipURL(p.design)}"><div><b>${esc(p.name)}</b><small>${id === 0 ? "Host" : "Pilot"}${id === L.myId ? " · you" : ""}</small></div></div>`).join("");
    const modeName = L.mode === "coop" ? "Co-op" : (multi ? "Free-for-all" : "Duel");
    const need = L.mode === "ffa" ? 2 : 1, can = isHost && L.players.size >= need;
    return `<header class="topbar"><button class="back" data-act="leave-lobby">‹ Leave</button><div class="pill">Lobby</div></header>
      <main class="lobby"><section class="panel codebox"><small>Room code</small><div class="code-big" id="codeText">${esc(L.code)}</div>
        <div class="row"><button class="btn small" data-act="copy-code">Copy</button><button class="btn small" data-act="share-code">Share</button></div></section>
        <section class="panel"><small>Players ${L.players.size}/${L.max}</small><div class="pgrid">${cards}</div></section>
        <section class="panel"><small>Mode</small><div class="chips">${isHost && multi ? `<button class="chip ${L.mode === "coop" ? "on" : ""}" data-act="mode-coop">Co-op</button><button class="chip ${L.mode === "ffa" ? "on" : ""}" data-act="mode-ffa">Free-for-all</button>` : `<span class="chip on">${modeName}</span>`}</div>
          ${L.mode === "coop" ? `<div class="stepper mini"><button data-act="${isHost ? "lobby-lvl-" : ""}" ${isHost ? "" : "disabled"}>−</button><span>Level <b>${L.level}</b></span><button data-act="${isHost ? "lobby-lvl+" : ""}" ${isHost ? "" : "disabled"}>+</button></div>` : ""}
          ${isHost ? `<button class="btn primary big" data-act="lobby-start" ${can ? "" : "disabled"}>${can ? "Start game" : `Waiting for ${need === 2 ? "a friend" : "players"}…`}</button>` : `<p class="sub">Waiting for the host to start…</p>`}</section></main>`;
  }
  screen_workshop() {
    const w = this.ws, d = w.design, u = this.user;
    const sw = (key) => C.PALETTE.map(([n, hex], i) => `<button class="swatch ${d[key] === i ? "on" : ""}" style="--c:${hex}" data-act="set-${key}-${i}" aria-label="${n}"></button>`).join("");
    let body = "";
    if (w.tab === "hull") {
      body = `<div class="hulls">${C.HULL_ORDER.map((id) => {
        const h = C.HULLS[id], owned = u.ownedHulls.includes(id), on = d.hull === id;
        const bar = (v, max) => `<i style="width:${Math.round((v / max) * 100)}%"></i>`;
        return `<button class="hull ${on ? "on" : ""}" data-act="hull-${id}"><img alt="" src="${this.r.shipURL({ ...d, hull: id })}"><b>${h.name}</b>
          <div class="bars"><span>HP<em>${bar(h.hp, 1.5)}</em></span><span>SPD<em>${bar(h.speed, 1.3)}</em></span><span>FIRE<em>${bar(h.fire, 1.3)}</em></span></div>
          <small>${owned ? "Owned" : `🔒 ${h.price} coins`}</small></button>`;
      }).join("")}</div>`;
    } else if (w.tab === "colors") body = `<h4>Body</h4><div class="swatches">${sw("body")}</div><h4>Accent</h4><div class="swatches">${sw("accent")}</div>`;
    else if (w.tab === "bullets") {
      body = `<h4>Bullet colour</h4><div class="swatches">${sw("bullet")}</div><h4>Bullet style</h4><div class="chips">${C.STYLE_ORDER.map((id) => {
        const [n, price] = C.BULLET_STYLES[id], owned = u.ownedStyles.includes(id);
        return `<button class="chip ${d.bstyle === id ? "on" : ""}" data-act="style-${id}">${n}${owned ? "" : ` 🔒${price}`}</button>`;
      }).join("")}</div>`;
    } else body = `<h4>Engine flame</h4><div class="swatches">${sw("trail")}</div>`;
    const hull = C.HULLS[d.hull], needHull = !u.ownedHulls.includes(d.hull), needStyle = !u.ownedStyles.includes(d.bstyle);
    const buys = (needHull ? `<button class="btn good" data-act="buy-hull">Buy ${hull.name} · ${hull.price} 🪙</button>` : "") +
      (needStyle ? `<button class="btn good" data-act="buy-style">Buy ${C.BULLET_STYLES[d.bstyle][0]} bullets · ${C.BULLET_STYLES[d.bstyle][1]} 🪙</button>` : "");
    return `<header class="topbar"><div class="pill">🔧 Workshop</div><div class="pill">🪙 ${u.coins}</div></header>
      <main class="workshop"><section class="preview panel"><canvas id="preview" width="360" height="260"></canvas><small>${hull.name} · HP ×${hull.hp} · Speed ×${hull.speed} · Fire ×${hull.fire}</small><small class="dim">Duels use equal stats – looks only.</small></section>
      <section class="wcontrols"><div class="tabs">${[["hull", "Hull"], ["colors", "Colours"], ["bullets", "Bullets"], ["engine", "Engine"]].map(([k, l]) => `<button class="tabbtn ${w.tab === k ? "on" : ""}" data-act="tab-${k}">${l}</button>`).join("")}</div>
        <div class="wbody">${body}</div><div class="row">${buys}<button class="btn primary" data-act="ws-save">Save</button></div></section></main>${this.nav("workshop")}`;
  }
  screen_store() {
    const u = this.user;
    const cards = Object.entries(C.UPGRADES).map(([k, [name, desc, icon]]) => {
      const lvl = u.upgrades[k], max = lvl >= C.UPGRADE_MAX, cost = C.upgradeCost(lvl);
      const pips = Array.from({ length: C.UPGRADE_MAX }, (_, i) => `<i class="${i < lvl ? "on" : ""}"></i>`).join("");
      return `<div class="ucard panel"><div class="uico">${icon}</div><div class="uinfo"><b>${name}</b><small>${desc}</small><div class="pips">${pips}</div></div>
        <button class="btn ${max ? "" : "good"}" data-act="upg-${k}" ${max || u.coins < cost ? "disabled" : ""}>${max ? "MAX" : `${cost} 🪙`}</button></div>`;
    }).join("");
    return `<header class="topbar"><div class="pill">🛒 Store</div><div class="pill">🪙 ${u.coins}</div></header><main class="store">${cards}<p class="sub">Upgrades apply to Single Player and Co-op. Earn coins by completing levels.</p></main>${this.nav("store")}`;
  }
  screen_settings() {
    const s = this.settings, tg = (k, label, sub = "") => `<label class="row-set"><span>${label}<small>${sub}</small></span><input type="checkbox" class="switch" data-set="${k}" ${s[k] ? "checked" : ""}></label>`;
    const rg = (k, label, min, max, step) => `<label class="row-set"><span>${label}</span><input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"></label>`;
    return `<header class="topbar"><div class="pill">⚙️ Settings</div><div class="pill">v${CONFIG.VERSION}</div></header>
      <main class="settings"><section class="panel"><h4>Sound</h4>${tg("sound", "Sound effects")}${tg("music", "Music")}${rg("volume", "Volume", 0, 1, 0.05)}${tg("haptics", "Vibration", "Android phones")}</section>
      <section class="panel"><h4>Controls</h4>${tg("autoAim", "Aim assist", "Auto-aim and fire when the aim stick is idle")}${tg("leftHanded", "Left-handed", "Swap the two sticks")}${rg("stickSize", "Stick size", 0.7, 1.6, 0.05)}</section>
      <section class="panel"><h4>Graphics</h4><label class="row-set"><span>Quality<small>Auto lowers effects if the phone struggles</small></span><select data-set="quality">${["auto", "high", "low"].map((q) => `<option ${s.quality === q ? "selected" : ""}>${q}</option>`).join("")}</select></label></section>
      <section class="panel"><h4>Multiplayer server</h4><input class="input" data-set="server" placeholder="${esc(CONFIG.SERVER_URL || location.origin)}" value="${esc(s.server)}" autocapitalize="none" spellcheck="false"><small class="dim">Leave empty to use this website. Example: https://my-game.onrender.com</small></section>
      <section class="panel"><div class="row"><button class="btn" data-act="check-update">Check for updates</button><button class="btn danger" data-act="signout">Sign out</button></div></section></main>${this.nav("settings")}`;
  }

  // ------------------------------------------------------------ small input handling
  onInput(e) {
    const el = e.target, key = el.dataset?.set; if (!key || !this.user) return;
    let v = el.type === "checkbox" ? el.checked : el.type === "range" ? +el.value : el.value;
    if (key === "server") v = String(v).trim();
    this.settings[key] = v; this.profiles.save(); this.engine.applySettings(this.settings);
    if (e.type === "change" && key === "quality") this.toast("Graphics: " + v);
  }

  // ------------------------------------------------------------ actions
  async act(a, el) {
    if (a.startsWith("go-")) { const to = a.slice(3); if (to === "workshop") return this.openWorkshop(); return this.show(to); }
    if (a.startsWith("set-")) { const [, key, i] = a.split("-"); this.ws.design[key] = +i; return this.refreshWorkshop(); }
    if (a.startsWith("hull-")) { this.ws.design.hull = a.slice(5); return this.refreshWorkshop(); }
    if (a.startsWith("style-")) { this.ws.design.bstyle = a.slice(6); return this.refreshWorkshop(); }
    if (a.startsWith("tab-")) { this.ws.tab = a.slice(4); return this.refreshWorkshop(); }
    if (a.startsWith("upg-")) return this.buyUpgrade(a.slice(4));
    switch (a) {
      case "signin": case "signup": {
        const name = $("#u").value, pw = $("#p").value, msg = $("#msg"); msg.textContent = "…";
        const [ok, why] = a === "signin" ? await this.profiles.signIn(name, pw) : await this.profiles.signUp(name, pw);
        if (ok) this.afterLogin(); else { msg.textContent = why; this.audio.play("hurt", 0.5); }
        return;
      }
      case "signout": this.profiles.signOut(); this.engine.stopSession(); return this.show("login");
      case "lvl-": this.level = Math.max(1, this.level - 1); return this.render();
      case "lvl+": this.level = Math.min(this.user.maxLevel, this.level + 1); return this.render();
      case "single": return this.startSingle();
      case "multi": case "fvf": this.together = a; return this.show("together");
      case "back-together": return this.show("together");
      case "host": return this.hostGame(this.together);
      case "join": return this.show("join");
      case "join-go": return this.joinGame(this.together, $("#code").value);
      case "leave-lobby": return this.leaveLobby();
      case "mode-coop": case "mode-ffa": this.lobby.mode = a.slice(5); this.lobbyBroadcast(); return;
      case "lobby-lvl-": this.lobby.level = Math.max(1, this.lobby.level - 1); this.lobbyBroadcast(); return;
      case "lobby-lvl+": this.lobby.level = Math.min(this.user.maxLevel, this.lobby.level + 1); this.lobbyBroadcast(); return;
      case "lobby-start": return this.startHostGame();
      case "copy-code": try { await navigator.clipboard.writeText(this.lobby.code); this.toast("Code copied"); } catch { this.toast("Code: " + this.lobby.code); } return;
      case "share-code": {
        const text = `Join my Space Shooter game! Code: ${this.lobby.code}  ${CONFIG.SERVER_URL || location.origin}`;
        if (navigator.share) { try { await navigator.share({ title: "Space Shooter", text }); } catch { /* cancelled */ } }
        else { try { await navigator.clipboard.writeText(text); this.toast("Invite copied"); } catch { this.toast("Code: " + this.lobby.code); } }
        return;
      }
      case "buy-hull": return this.buyHull();
      case "buy-style": return this.buyStyle();
      case "ws-save": return this.saveWorkshop();
      case "check-update": return this.app?.checkUpdate?.(true);
      case "resume": this.closeModal(); return;
      case "leave-game": this.closeModal(); this.engine.stopSession(); this.lobby = null; this.show("home"); return;
      default: return;
    }
  }

  // ------------------------------------------------------------ single / game start
  startSingle() {
    const u = this.user, cfg = C.makeCfg(0, u.name, u.ship, C.playerStats(u, "coop"), "coop");
    this.beginGame({ source: "local", mode: "coop", level: this.level, kind: "multi", cfgs: new Map([[0, cfg]]), localId: 0, net: null });
  }
  beginGame(o) {
    const roster = o.roster || new Map([...(o.cfgs || new Map())].map(([id, c]) => [id, { name: c.name, design: c.design }]));
    const W = o.W || worldW(), me = o.cfgs?.get(o.localId);
    this.root.innerHTML = ""; this.closeModal();
    this.audio.unlock();
    this.engine.startSession({ ...o, roster, W, H: C.WORLD_H, mySpeed: me ? me.speed : C.BASE_SPEED });
    return this.engine.session;
  }
  pauseMenu() {
    const s = this.engine.session; if (!s || this.modalOpen) return;
    const st = s.sim ? s.sim.state : s.snap?.st;
    if (st && st !== "playing") return;
    this.pauseOpen = true;
    this.modal({ title: s.source === "local" ? "Paused" : "Menu", buttons: [{ label: "Resume", cls: "primary", fn: () => this.closeModal() }, { label: "Leave game", cls: "danger", fn: () => this.act("leave-game") }] });
  }
  onSessionState(s, st) {
    if (st === "playing") return;
    s.applyRewards(this.profiles);
    const o = s.outcome(), ctl = s.isController, wait = ctl ? "" : `<p class="sub">Waiting for the host…</p>`;
    const leave = { label: "Leave", cls: "danger", fn: () => this.act("leave-game") };
    this.audio.play(st === "level_complete" || (st === "over" && s.localIds.includes(o.win)) ? "win" : "lose", 0.8);
    if (st === "level_complete") {
      const last = o.lv >= C.MAX_LEVEL;
      this.modal({ title: last ? "YOU BEAT THE GAME!" : `LEVEL ${o.lv} COMPLETE!`, cls: "win", body: `<p class="big">${s.rewardText}</p>${wait}`,
        buttons: [...(ctl && !last ? [{ label: "Next level", cls: "primary", fn: () => { this.closeModal(); s.nextLevel(); } }] : []), leave] });
    } else if (st === "game_over") {
      this.modal({ title: "GAME OVER", cls: "lose", body: `<p class="big">Score ${o.score}</p>${wait}`, buttons: [...(ctl ? [{ label: "Retry level", cls: "primary", fn: () => { this.closeModal(); s.retry(); } }] : []), leave] });
    } else if (st === "over") {
      const w = s.roster.get(o.win)?.name;
      this.modal({ title: o.win < 0 ? "DRAW!" : `${esc(w || "Player").toUpperCase()} WINS!`, cls: "win", body: `<p class="big">${s.rewardText}</p>${wait}`,
        buttons: [...(ctl ? [{ label: "Rematch", cls: "primary", fn: () => { this.closeModal(); s.rematch(); } }] : []), leave] });
    }
  }
  onSessionRestart() { if (this.modalOpen) this.closeModal(); }
  onNetLost(msg) { this.engine.stopSession(); this.lobby = null; this.closeModal(); this.show("home"); this.toast(msg, 4000); }

  // ------------------------------------------------------------ multiplayer lobby
  async hostGame(kind) {
    if (this.busy) return; this.busy = true; this.toast("Connecting…", 8000);
    const net = new Net(serverWsUrl(this.settings.server));
    try {
      await net.connect(); net.send({ t: "host", kind, max: kind === "multi" ? C.MAX_PLAYERS : C.DUEL_PLAYERS });
      const h = await net.once("hosted"), u = this.user;
      this.lobby = { role: "host", kind, net, code: h.code, myId: 0, max: h.max, mode: kind === "multi" ? "coop" : "ffa", level: Math.min(this.level, u.maxLevel),
        players: new Map([[0, { name: u.name, design: C.sanitizeDesign(u.ship), stats: C.playerStats(u, "coop") }]]) };
      net.onmessage = (m) => this.onHostMsg(m); net.onclose = () => this.lobbyLost("Lost connection to the server");
      this.toast("Room " + h.code); this.show("lobby");
    } catch (e) { net.close(); this.toast(e.message + (this.hint() || ""), 5000); }
    this.busy = false;
  }
  hint() { return /localhost$|^$/.test(location.hostname) && !this.settings.server && !CONFIG.SERVER_URL && location.protocol === "https:" ? " (set the server in Settings)" : ""; }
  onHostMsg(m) {
    const L = this.lobby; if (!L) return;
    if (m.t === "peer" && m.op === "leave") { L.players.delete(m.id); this.lobbyBroadcast(); }
    else if (m.t === "hello") {
      if (L.players.size >= L.max || m.kind !== L.kind) { L.net.send({ t: "full", why: "That lobby is full", to: m.from }); return; }
      L.players.set(m.from, { name: String(m.name || "Pilot").slice(0, 16), design: C.sanitizeDesign(m.design), stats: m.stats || {} });
      L.net.send({ t: "welcome", to: m.from, id: m.from }); this.lobbyBroadcast();
    } else if (m.t === "bye") { L.players.delete(m.from); this.lobbyBroadcast(); }
  }
  lobbyBroadcast() {
    const L = this.lobby; if (!L || L.role !== "host") return;
    L.net.send({ t: "lobby", mode: L.mode, level: L.level, max: L.max, kind: L.kind, players: [...L.players].map(([id, p]) => ({ id, name: p.name, design: p.design })) });
    if (this.name === "lobby") this.render();
  }
  async joinGame(kind, code) {
    code = String(code || "").trim().toUpperCase(); const msg = $("#msg");
    if (code.length !== 4) { msg.textContent = "The code has 4 letters"; return; }
    if (this.busy) return; this.busy = true; msg.textContent = "Connecting…";
    const net = new Net(serverWsUrl(this.settings.server));
    try {
      await net.connect(); net.send({ t: "join", code }); const j = await net.once("joined");
      if (j.kind !== kind) throw new Error(kind === "multi" ? "That code is for a Friend vs Friend game" : "That code is for a Multiplayer game");
      const u = this.user; net.send({ t: "hello", name: u.name, design: u.ship, stats: C.playerStats(u, "coop"), kind });
      this.lobby = { role: "client", kind, net, code: j.code, myId: j.id, max: kind === "multi" ? 5 : 2, mode: kind === "multi" ? "coop" : "ffa", level: 1, players: new Map() };
      net.onmessage = (mm) => this.onClientMsg(mm); net.onclose = () => this.lobbyLost("Lost connection to the server");
      this.show("lobby");
    } catch (e) { net.close(); if (this.name === "join") $("#msg").textContent = e.message; }
    this.busy = false;
  }
  onClientMsg(m) {
    const L = this.lobby; if (!L) return;
    if (m.t === "lobby") {
      L.mode = m.mode === "ffa" ? "ffa" : "coop"; L.level = m.level | 0 || 1; L.max = m.max || L.max;
      L.players = new Map((m.players || []).map((p) => [p.id, { name: String(p.name || "?").slice(0, 16), design: C.sanitizeDesign(p.design) }]));
      if (this.name === "lobby") this.render();
    } else if (m.t === "start") {
      const roster = new Map(); for (const [k, v] of Object.entries(m.roster || {})) roster.set(+k, { name: String(v.name || "Pilot").slice(0, 16), design: C.sanitizeDesign(v.design) });
      const net = L.net, u = this.user; this.lobby = null;
      this.beginGame({ source: "client", mode: m.mode === "ffa" ? "ffa" : "coop", level: m.level | 0 || 1, kind: L.kind, roster, W: m.W, localId: L.myId, net, mySpeed: C.playerStats(u, m.mode === "ffa" ? "ffa" : "coop").speed });
    } else if (m.t === "full") this.lobbyLost(m.why || "The lobby is full");
    else if (m.t === "closed") this.lobbyLost("The host closed the lobby");
  }
  startHostGame() {
    const L = this.lobby; if (!L || L.players.size < (L.mode === "ffa" ? 2 : 1)) return;
    const cfgs = new Map(), roster = new Map();
    for (const [id, p] of L.players) { const c = C.makeCfg(id, p.name, p.design, p.stats, L.mode); cfgs.set(id, c); roster.set(id, { name: c.name, design: c.design }); }
    this.level = L.level; const net = L.net; this.lobby = null;
    const s = this.beginGame({ source: "host", mode: L.mode, level: L.mode === "coop" ? L.level : 1, kind: L.kind, cfgs, roster, localId: 0, net });
    net.send(s.startMsg());
  }
  leaveLobby() { const L = this.lobby; if (L) { L.net.send({ t: "bye" }); L.net.close(); } this.lobby = null; this.show("home"); }
  lobbyLost(why) { const L = this.lobby; if (!L) return; try { L.net.close(); } catch { /* ignore */ } this.lobby = null; if (!this.engine.session) { this.show("home"); this.toast(why, 4000); } }

  // ------------------------------------------------------------ workshop / store
  openWorkshop() { this.ws = { design: C.sanitizeDesign(this.user.ship), tab: "hull" }; this.show("workshop"); }
  refreshWorkshop() {
    const body = this.root.querySelector(".wbody"), scroll = body ? body.scrollTop : 0;
    this.render(); const nb = this.root.querySelector(".wbody"); if (nb) nb.scrollTop = scroll;
  }
  after_workshop() { this.startPreview(); }
  startPreview() {
    this.stopPreview(); const cv = $("#preview"); if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), g = cv.getContext("2d");
    cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
    const t0 = performance.now(), loop = () => {
      if (!cv.isConnected) return; const t = (performance.now() - t0) / 1000;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      const w = cv.clientWidth, h = cv.clientHeight, R = Math.min(w, h) * 0.2, ang = (t * 40) % 360;
      this.r.drawShipAt(g, this.ws.design, w / 2, h * 0.46, ang, R, t, false, dpr);
      const d = C.sanitizeDesign(this.ws.design), col = C.PALETTE[d.bullet][1];
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 3; g.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const x = w * 0.2 + ((t * 120 + i * 40) % (w * 0.6)), y = h * 0.9;
        if (d.bstyle === "laser") { g.beginPath(); g.moveTo(x - 10, y); g.lineTo(x + 10, y); g.stroke(); }
        else if (d.bstyle === "plasma") { g.drawImage(this.r.glow(col), x - 12, y - 12, 24, 24); }
        else { g.beginPath(); g.arc(x, y, 4, 0, 6.3); g.fill(); }
      }
      this.previewRaf = requestAnimationFrame(loop);
    };
    this.previewRaf = requestAnimationFrame(loop);
  }
  stopPreview() { cancelAnimationFrame(this.previewRaf); this.previewRaf = 0; }
  buyHull() {
    const u = this.user, id = this.ws.design.hull, h = C.HULLS[id];
    if (u.coins < h.price) return this.toast("Not enough coins!");
    u.coins -= h.price; u.ownedHulls.push(id); this.profiles.save(); this.audio.play("powerup"); this.toast(h.name + " unlocked!"); this.refreshWorkshop();
  }
  buyStyle() {
    const u = this.user, id = this.ws.design.bstyle, [n, price] = C.BULLET_STYLES[id];
    if (u.coins < price) return this.toast("Not enough coins!");
    u.coins -= price; u.ownedStyles.push(id); this.profiles.save(); this.audio.play("powerup"); this.toast(n + " bullets unlocked!"); this.refreshWorkshop();
  }
  saveWorkshop() {
    const u = this.user, d = { ...this.ws.design };
    if (!u.ownedHulls.includes(d.hull)) d.hull = u.ship.hull;
    if (!u.ownedStyles.includes(d.bstyle)) d.bstyle = u.ship.bstyle;
    u.ship = d; this.profiles.save(); this.toast("Ship saved ✔"); this.show("home");
  }
  buyUpgrade(k) {
    const u = this.user, lvl = u.upgrades[k], cost = C.upgradeCost(lvl);
    if (lvl >= C.UPGRADE_MAX || u.coins < cost) return;
    u.coins -= cost; u.upgrades[k]++; this.profiles.save(); this.audio.play("powerup"); this.render();
  }
}
