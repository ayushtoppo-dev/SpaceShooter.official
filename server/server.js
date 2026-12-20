// Space Shooter server: serves the game files AND relays multiplayer messages.
// No npm packages needed:   node server/server.js      (default http://localhost:3000)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "web");
const PORT = Number(process.env.PORT) || 3000;
const MAX_MSG = 256 * 1024;
const MAX_ROOMS = 500;

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon",
};
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg", ".txt"]);

function listAssets() {
  const files = [];
  const base = path.join(ROOT, "assets");
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(dir, e.name), rel + e.name + "/");
      else if (/\.(png|jpe?g|webp|wav|ogg|mp3)$/i.test(e.name)) files.push(rel + e.name);
    }
  };
  walk(base, "");
  return { files };
}

const gzCache = new Map();
function serveStatic(req, res) {
  let pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (pathname === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
  if (pathname === "/assets/assets.json") {
    res.writeHead(200, { "content-type": MIME[".json"], "cache-control": "no-cache" });
    return res.end(JSON.stringify(listAssets()));
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end("forbidden"); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("not found"); }
    const ext = path.extname(file).toLowerCase();
    const headers = { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-cache", "access-control-allow-origin": "*" };
    const wantsGzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    if (req.method === "HEAD") { res.writeHead(200, headers); return res.end(); }
    if (wantsGzip) {
      const key = file + st.mtimeMs;
      let gz = gzCache.get(key);
      if (!gz) { gz = zlib.gzipSync(fs.readFileSync(file)); gzCache.set(key, gz); }
      res.writeHead(200, { ...headers, "content-encoding": "gzip", vary: "accept-encoding" });
      return res.end(gz);
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// Minimal WebSocket (RFC 6455) so the server needs no dependencies
// ---------------------------------------------------------------------------
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
class WS {
  constructor(socket) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.frag = []; this.fragLen = 0;
    this.alive = true; this.room = null; this.id = -1; this.onmessage = null; this.onclose = null; this.lastSeen = Date.now();
    socket.setNoDelay(true);
    socket.on("data", (d) => this.#data(d));
    socket.on("close", () => this.#closed());
    socket.on("error", () => this.#closed());
  }
  #closed() { if (!this.alive) return; this.alive = false; this.onclose?.(); try { this.socket.destroy(); } catch { /* ignore */ } }
  #data(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80);
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; if (b.readUInt32BE(2) > 0) return this.close(); len = b.readUInt32BE(6); off = 10; }
      if (len > MAX_MSG) return this.close();
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      let payload = b.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const m = b.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
      this.buf = b.subarray(need);
      this.lastSeen = Date.now();
      if (op === 0x8) return this.close();
      if (op === 0x9) { this.#frame(0xA, payload); continue; }
      if (op === 0xA) continue;
      if (op === 0x1 || op === 0x0) {
        this.frag.push(payload); this.fragLen += payload.length;
        if (this.fragLen > MAX_MSG) return this.close();
        if (fin) { const text = Buffer.concat(this.frag).toString("utf8"); this.frag = []; this.fragLen = 0; this.onmessage?.(text); }
      }
    }
  }
  #frame(op, payload) {
    if (!this.alive) return;
    const len = payload.length; let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeUInt32BE(len, 6); }
    try { this.socket.write(Buffer.concat([head, payload])); } catch { this.#closed(); }
  }
  get backlog() { return this.socket.writableLength; }
  send(text) { this.#frame(0x1, Buffer.from(text)); }
  ping() { this.#frame(0x9, Buffer.alloc(0)); }
  close() { try { this.#frame(0x8, Buffer.alloc(0)); this.socket.end(); } catch { /* ignore */ } setTimeout(() => this.#closed(), 100); }
}

// ---------------------------------------------------------------------------
// Rooms: one host (runs the game) + clients. The server only forwards messages.
// ---------------------------------------------------------------------------
const rooms = new Map();
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = ""; for (let i = 0; i < 4; i++) c += LETTERS[crypto.randomInt(LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}
const jsonSend = (ws, obj) => ws.send(JSON.stringify(obj));

function leave(ws) {
  const room = ws.room; if (!room) return;
  ws.room = null;
  if (room.host === ws) {
    for (const c of room.clients.values()) { try { jsonSend(c, { t: "closed" }); c.room = null; c.close(); } catch { /* ignore */ } }
    rooms.delete(room.code);
  } else if (room.clients.get(ws.id) === ws) {
    room.clients.delete(ws.id);
    if (room.host.alive) jsonSend(room.host, { t: "peer", op: "leave", id: ws.id });
  }
}

function onMessage(ws, text) {
  let msg; try { msg = JSON.parse(text); } catch { return; }
  if (!msg || typeof msg !== "object") return;
  switch (msg.t) {
    case "ping": return jsonSend(ws, { t: "pong", c: msg.c });
    case "host": {
      if (ws.room) return;
      if (rooms.size >= MAX_ROOMS) return jsonSend(ws, { t: "err", why: "Server is busy, try again later" });
      const code = newCode(); if (!code) return jsonSend(ws, { t: "err", why: "Could not create a room" });
      const max = Math.max(2, Math.min(5, Number(msg.max) || 5));
      const room = { code, host: ws, clients: new Map(), max, kind: msg.kind === "fvf" ? "fvf" : "multi" };
      rooms.set(code, room); ws.room = room; ws.id = 0;
      return jsonSend(ws, { t: "hosted", code, id: 0, max });
    }
    case "join": {
      if (ws.room) return;
      const room = rooms.get(String(msg.code || "").toUpperCase().trim());
      if (!room) return jsonSend(ws, { t: "err", why: "No game with that code" });
      if (room.clients.size + 1 >= room.max) return jsonSend(ws, { t: "err", why: "That game is full" });
      let id = 1; while (room.clients.has(id)) id++;
      room.clients.set(id, ws); ws.room = room; ws.id = id;
      jsonSend(ws, { t: "joined", id, code: room.code, kind: room.kind });
      return jsonSend(room.host, { t: "peer", op: "join", id });
    }
    default: {
      const room = ws.room; if (!room) return;
      if (ws === room.host) {
        if (msg.to !== undefined) { const c = room.clients.get(Number(msg.to)); if (c) { delete msg.to; c.send(JSON.stringify(msg)); } }
        else {
          const out = text;                         // forward the host's original text unchanged
          const droppable = msg.t === "snap";
          for (const c of room.clients.values()) if (!(droppable && c.backlog > 200000)) c.send(out);
        }
      } else { msg.from = ws.id; if (room.host.alive) room.host.send(JSON.stringify(msg)); }
    }
  }
}

const server = http.createServer(serveStatic);
server.on("upgrade", (req, socket) => {
  const url = new URL(req.url, "http://x");
  const key = req.headers["sec-websocket-key"];
  if (url.pathname !== "/ws" || !key) { socket.destroy(); return; }
  const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write(["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${accept}`, "", ""].join("\r\n"));
  const ws = new WS(socket);
  ws.onmessage = (t) => onMessage(ws, t);
  ws.onclose = () => leave(ws);
  const keepAlive = setInterval(() => { if (!ws.alive) return clearInterval(keepAlive); if (Date.now() - ws.lastSeen > 75000) return ws.close(); ws.ping(); }, 25000);
  keepAlive.unref();
});

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  console.log(`Space Shooter server running on port ${PORT}`);
  console.log(`  This computer:   http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Same Wi-Fi:      http://${ip}:${PORT}`);
});
export { server, rooms };
