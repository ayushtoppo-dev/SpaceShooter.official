import { CONFIG } from "./config.js";

export function serverWsUrl(setting) {
  let base = (setting || CONFIG.SERVER_URL || "").trim();
  if (!base) base = location.origin;
  base = base.replace(/\/+$/, "");
  if (!/^[a-z]+:\/\//i.test(base)) base = (location.protocol === "http:" ? "http://" : "https://") + base;
  return base.replace(/^http/i, "ws") + "/ws";
}

/** WebSocket connection to the relay server (host and clients both use it). */
export class Net {
  constructor(url) {
    this.url = url; this.ws = null; this.rtt = 0; this.onmessage = null; this.onclose = null;
    this.pingTimer = null; this.closed = false;
  }
  connect(timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (why) => { if (done) return; done = true; try { this.ws?.close(); } catch { /* ignore */ } reject(new Error(why)); };
      const timer = setTimeout(() => fail("Timed out. If the server was asleep, wait a minute and try again."), timeoutMs);
      try { this.ws = new WebSocket(this.url); } catch { clearTimeout(timer); return fail("Bad server address"); }
      this.ws.onopen = () => {
        if (done) return; done = true; clearTimeout(timer);
        this.pingTimer = setInterval(() => this.send({ t: "ping", c: performance.now() }), 2000);
        resolve();
      };
      this.ws.onerror = () => { clearTimeout(timer); fail("Could not reach the multiplayer server"); };
      this.ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === "pong") { this.rtt = Math.round(performance.now() - m.c); return; }
        this.onmessage?.(m);
      };
      this.ws.onclose = () => { clearInterval(this.pingTimer); if (!this.closed) this.onclose?.(); };
    });
  }
  get open() { return this.ws && this.ws.readyState === 1; }
  send(obj) { if (this.open) this.ws.send(JSON.stringify(obj)); }
  /** Wait for the next message of type `t`. */
  once(t, ms = 6000) {
    return new Promise((resolve, reject) => {
      const prev = this.onmessage;
      const timer = setTimeout(() => { this.onmessage = prev; reject(new Error("The server did not answer")); }, ms);
      this.onmessage = (m) => {
        if (m.t === t || m.t === "err") { clearTimeout(timer); this.onmessage = prev; m.t === "err" ? reject(new Error(m.why)) : resolve(m); }
        else prev?.(m);
      };
    });
  }
  close() {
    this.closed = true; clearInterval(this.pingTimer);
    try { this.ws?.close(); } catch { /* ignore */ }
  }
}
