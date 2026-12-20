import { CONFIG } from "./config.js";
import * as C from "./core.js";
import { Assets, AudioEngine } from "./assets.js";
import { Engine } from "./game.js";
import { UI } from "./ui.js";

let engine, ui, waiting = null, swReg = null;

const cmp = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

async function checkUpdate(manual) {
  try {
    const native = !!window.Capacitor?.isNativePlatform?.(), base = native && CONFIG.SERVER_URL ? CONFIG.SERVER_URL.replace(/\/+$/, "") + "/" : "";
    const v = await (await fetch(base + "version.json?" + Date.now(), { cache: "no-store" })).json();
    const newer = cmp(v.version, CONFIG.VERSION) > 0, required = cmp(CONFIG.VERSION, v.minVersion || "0.0.0") < 0;
    if (newer || waiting) { if (!engine.session && !ui.modalOpen) promptUpdate(required, v); }
    else if (manual) ui.toast("You have the latest version (" + CONFIG.VERSION + ")");
  } catch { if (manual) ui.toast("Could not check for updates"); }
}
function promptUpdate(required, v) {
  ui.modal({ title: required ? "Update required" : "Update available", dismiss: !required,
    body: `<p>A new version${v ? " (" + v.version + ")" : ""} is ready.${required ? "<br>Please update to keep playing." : ""}</p>`,
    buttons: [{ label: "Update now", cls: "primary", fn: applyUpdate }, ...(required ? [] : [{ label: "Later", fn: () => ui.closeModal() }])] });
}
async function applyUpdate() {
  if (window.Capacitor?.isNativePlatform?.()) { if (CONFIG.APK_URL) window.open(CONFIG.APK_URL, "_system"); else ui.toast("Please download the newest APK"); return; }
  if (waiting) { waiting.postMessage("SKIP_WAITING"); return; }
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); if (reg?.waiting) { reg.waiting.postMessage("SKIP_WAITING"); return; } } catch { /* fall through */ }
  try { for (const k of await caches.keys()) await caches.delete(k); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch { /* ignore */ }
  location.reload();
}
async function registerSW() {
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
  try {
    swReg = await navigator.serviceWorker.register("sw.js");
    swReg.addEventListener("updatefound", () => {
      const nw = swReg.installing;
      nw?.addEventListener("statechange", () => { if (nw.state === "installed" && navigator.serviceWorker.controller) { waiting = nw; checkUpdate(false); } });
    });
    if (swReg.waiting && navigator.serviceWorker.controller) waiting = swReg.waiting;
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading) { reloading = true; location.reload(); } });
  } catch { /* offline install is optional */ }
}

async function boot() {
  const profiles = new C.Profiles(), assets = new Assets();
  await assets.load();
  const audio = new AudioEngine(assets);
  engine = new Engine({ canvas: document.getElementById("stage"), assets, audio, profiles });
  engine.init();
  ui = new UI({ engine, profiles, assets, audio }); ui.init(); ui.app = { checkUpdate };
  ui.start();
  window.__game = { engine, ui, profiles, C };
  document.getElementById("boot")?.classList.add("done");
  registerSW(); setTimeout(() => checkUpdate(false), 2500);
  setInterval(() => checkUpdate(false), 30 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkUpdate(false); });
}
boot().catch((e) => { console.error(e); const b = document.getElementById("boot"); if (b) b.querySelector(".logo").textContent = "Error: " + e.message; });
