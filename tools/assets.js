// Checks your custom assets and writes web/assets/assets.json (the list the game reads).
//   node tools/assets.js
// No packages needed. Run it after adding or changing files in web/assets/.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "web", "assets");
const quiet = process.argv.includes("--quiet");
const IMG = ["png", "webp", "jpg", "jpeg"], SND = ["wav", "ogg", "mp3"];
const WANTED = [
  ["backgrounds", "space_bg", IMG, "game background", "1800x1200 (3:2), cropped to fit any screen"],
  ["backgrounds", "menu_bg", IMG, "menu background (optional)", "any, e.g. 1920x1080"],
  ["sprites", "player", IMG, "your ship (all hulls)", "512x512 transparent PNG, nose pointing UP"],
  ["sprites", "hull_dart", IMG, "ship for the Dart hull (optional)", "512x512"],
  ["sprites", "hull_fighter", IMG, "ship for the Fighter hull (optional)", "512x512"],
  ["sprites", "hull_saucer", IMG, "ship for the Saucer hull (optional)", "512x512"],
  ["sprites", "hull_delta", IMG, "ship for the Delta hull (optional)", "512x512"],
  ["sprites", "hull_cruiser", IMG, "ship for the Cruiser hull (optional)", "512x512"],
  ["sprites", "hull_stealth", IMG, "ship for the Stealth hull (optional)", "512x512"],
  ["sprites", "enemy_1", IMG, "enemy, levels 1-7", "256x256 transparent, nose UP"],
  ["sprites", "enemy_2", IMG, "enemy, levels 8-15 (optional)", "256x256"],
  ["sprites", "enemy_3", IMG, "enemy, levels 16-23 (optional)", "256x256"],
  ["sprites", "enemy_4", IMG, "enemy, levels 24+ (optional)", "256x256"],
  ["sprites", "boss_1", IMG, "boss 1 (levels 5, 20, ...)", "512x512, nose UP (shown facing down at you)"],
  ["sprites", "boss_2", IMG, "boss 2 (levels 10, 25, ...)", "512x512"],
  ["sprites", "boss_3", IMG, "boss 3 (levels 15, 30, ...)", "512x512"],
  ["sprites", "bullet_player", IMG, "your bullet", "64x64 transparent"],
  ["sprites", "bullet_enemy", IMG, "enemy bullet", "64x64 transparent"],
  ["sprites", "bullet_boss", IMG, "boss bullet", "64x64 transparent"],
  ["sprites", "powerup_rapid", IMG, "rapid-fire pickup", "128x128 transparent"],
  ["sprites", "powerup_shield", IMG, "shield pickup", "128x128 transparent"],
  ["sprites", "powerup_health", IMG, "health pickup", "128x128 transparent"],
  ["sounds", "shoot", SND, "shooting sound", "under 1 second"],
  ["sounds", "explosion", SND, "explosion sound", "under 2 seconds"],
  ["sounds", "powerup", SND, "power-up sound", "short"],
  ["sounds", "hurt", SND, "you got hit", "short"],
  ["sounds", "boss", SND, "boss alert sound", "1-3 seconds"],
  ["sounds", "music_game", SND, "music while playing (loops)", "mp3/ogg, 1-3 minutes"],
  ["sounds", "music_menu", SND, "music in menus (loops)", "mp3/ogg"],
];

function imageSize(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.slice(0, 8).toString("hex") === "89504e470d0a1a0a") return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch { /* ignore */ }
  return null;
}

const files = [];
(function walk(dir, rel) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    if (e.isDirectory()) walk(path.join(dir, e.name), rel + e.name + "/");
    else if (/\.(png|jpe?g|webp|wav|ogg|mp3)$/i.test(e.name)) files.push(rel + e.name);
  }
})(root, "");
files.sort();
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "assets.json"), JSON.stringify({ files }, null, 1) + "\n");

if (!quiet) {
  console.log(`Looking in: ${root}\n`);
  const set = new Set(files), known = new Set();
  let found = 0, missing = 0;
  for (const [folder, name, kinds, what, note] of WANTED) {
    kinds.forEach((k) => known.add(`${folder}/${name}.${k}`));
    const hit = kinds.map((k) => `${folder}/${name}.${k}`).find((f) => set.has(f));
    if (hit) {
      found++;
      const full = path.join(root, hit), kb = fs.statSync(full).size / 1024, sz = imageSize(full);
      console.log(`  [OK]      ${(folder + "/" + name).padEnd(26)} ${sz ? sz[0] + "x" + sz[1] + ", " : ""}${kb.toFixed(0)} KB`);
      if (kb > 1500) console.log(`            ! big file (${kb.toFixed(0)} KB) - shrink it so the game loads fast`);
      if (sz && name === "space_bg" && (sz[0] < 900 || sz[1] < 600)) console.log("            ! background is small and will look blurry");
      if (sz && folder === "sprites" && Math.max(...sz) > 1024) console.log("            ! sprite is huge - 512 px is plenty");
    } else { missing++; console.log(`  [missing] ${(folder + "/" + name).padEnd(26)} ${what}  (${note})`); }
  }
  console.log(`\nFound ${found}, missing ${missing}. Missing items use the built-in look / synthesized sound.`);
  const lower = new Set([...known].map((k) => k.toLowerCase()));
  let odd = 0;
  for (const f of files) {
    if (!known.has(f)) { odd++; console.log(lower.has(f.toLowerCase()) ? `  ! ${f} has capital letters - rename it to lowercase (phones are case-sensitive)` : `  ignored: ${f}  (name is not in the list above)`); }
  }
  if (!odd) console.log("All file names look right.");
  console.log("\nWrote web/assets/assets.json");
}
