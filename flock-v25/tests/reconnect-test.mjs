// Flock V2.6.0 斷線重連測試 — 模擬 WebSocket 玩家（非真人實測）
// 用法:
//   node reconnect-test.mjs              本機 Room 類別 + 假傳輸，寬限期 1.5 秒（可測過期）
//   node reconnect-test.mjs <baseUrl>    線上真 WebSocket，寬限期 30 秒（過期項改測錯誤 token；過期本身標 NOT RUN）
const BASE = process.argv[2] || null;
const ONLINE = !!BASE;
const results = [];
function record(name, pass, evidence) {
  results.push({ name, result: pass ? 'PASS' : 'FAIL', evidence });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  — ${evidence}`);
}
function notRun(name, evidence) {
  results.push({ name, result: 'NOT RUN', evidence });
  console.log(`NOT RUN  ${name}  — ${evidence}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(40); } return fn(); }

// ---------- transport ----------
let RoomClass = null;
if (!ONLINE) {
  class FakeWS {
    constructor() { this.listeners = {}; this.inbox = []; this.closed = false; this.peer = null; }
    accept() {}
    addEventListener(type, fn, opts) {
      (this.listeners[type] ||= []).push({ fn, once: !!opts?.once });
      if (type === 'message' && this.inbox.length) {
        const q = this.inbox.splice(0);
        queueMicrotask(() => q.forEach(d => this.emit('message', { data: d })));
      }
    }
    emit(type, ev) {
      const arr = this.listeners[type] || [];
      this.listeners[type] = arr.filter(l => !l.once);
      for (const l of arr) l.fn(ev);
    }
    send(data) {
      if (this.closed || !this.peer) return;
      if ((this.peer.listeners.message || []).length) queueMicrotask(() => this.peer.emit('message', { data }));
      else this.peer.inbox.push(data);
    }
    close(code = 1000) {
      if (this.closed) return; this.closed = true;
      queueMicrotask(() => { this.emit('close', { code }); if (this.peer && !this.peer.closed) { this.peer.closed = true; this.peer.emit('close', { code }); } });
    }
  }
  globalThis.WebSocketPair = class {
    constructor() { const a = new FakeWS(), b = new FakeWS(); a.peer = b; b.peer = a; return { 0: a, 1: b }; }
  };
  const OrigResponse = globalThis.Response;
  globalThis.Response = class extends OrigResponse {
    constructor(body, init = {}) {
      if (init.status === 101) { super(null, { status: 200 }); this._status = 101; this.webSocket = init.webSocket; }
      else super(body, init);
    }
    get status() { return this._status ?? super.status; }
  };
  RoomClass = (await import('../worker.js')).Room;
}
const rooms = new Map();
function getRoom(code) {
  if (!rooms.has(code)) rooms.set(code, new RoomClass({}, { RESUME_GRACE_MS: 1500 }));
  return rooms.get(code);
}
function roomCode() { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = 'R'; for (let i = 0; i < 5; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }

class Client {
  constructor(room, name, token = null) {
    this.room = room; this.name = name; this.token = token;
    this.state = null; this.welcome = null; this.resumeFailed = false; this.closed = false; this.closeCode = null;
  }
  async connect() {
    if (ONLINE) {
      const wsBase = BASE.replace(/^http/, 'ws');
      this.ws = new WebSocket(`${wsBase}/ws?room=${this.room}${this.token ? '&resume=1' : ''}`);
      this.ws.addEventListener('message', e => this.onMsg(e.data));
      this.ws.addEventListener('close', e => { this.closed = true; this.closeCode = e.code; });
      this.ws.addEventListener('error', () => { this.closed = true; });
      await waitFor(() => this.ws.readyState === 1 || this.closed, 5000);
      if (this.token && this.ws.readyState === 1) this.send({ type: 'resume', token: this.token });
    } else {
      const req = new Request(`http://local/ws?room=${this.room}${this.token ? '&resume=1' : ''}`,
        { headers: { Upgrade: 'websocket' } });
      const res = await getRoom(this.room).fetch(req);
      if (res.status !== 101) { this.closed = true; this.httpStatus = res.status; return false; }
      this.ws = res.webSocket;
      this.ws.addEventListener('message', e => this.onMsg(e.data));
      this.ws.addEventListener('close', e => { this.closed = true; this.closeCode = e.code; });
      if (this.token) this.send({ type: 'resume', token: this.token });
    }
    await waitFor(() => this.welcome || this.resumeFailed || this.closed, 5000);
    if (this.welcome) { this.token = this.welcome.resumeToken; this.send({ type: 'name', name: this.name }); await sleep(120); }
    return !!this.welcome;
  }
  onMsg(data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'welcome') this.welcome = m;
    if (m.type === 'state') this.state = m;
    if (m.type === 'resume_failed') this.resumeFailed = true;
  }
  send(o) { try { this.ws.send(JSON.stringify(o)); } catch {} }
  me() { return this.state?.players.find(p => p.id === this.welcome?.id); }
  close() { try { this.ws.close(); } catch {} }
}
async function steer(client, targetFn, doneFn, ms = 20000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (doneFn()) { client.send({ type: 'input', dx: 0, dy: 0 }); return true; }
    const me = client.me(), tg = targetFn();
    if (me && tg) {
      const dx = tg.x - me.x, dy = tg.y - me.y, len = Math.hypot(dx, dy) || 1;
      client.send({ type: 'input', dx: dx / len, dy: dy / len });
    }
    await sleep(50);
  }
  client.send({ type: 'input', dx: 0, dy: 0 });
  return doneFn();
}

// ---------- R1: pigeon + cat resume, wrong token, host rules ----------
const room = roomCode();
const A = new Client(room, '甲'); await A.connect();
const B = new Client(room, '乙'); await B.connect();
const C = new Client(room, '丙'); await C.connect();
await waitFor(() => A.state?.players.length === 3);
record('welcome 含不可猜測 token', [A, B, C].every(c => typeof c.token === 'string' && c.token.length >= 40),
  `token lengths=${[A, B, C].map(c => c.token?.length).join(',')}（不印出 token）`);
A.send({ type: 'start' });
await waitFor(() => A.state?.phase === 'playing' && [A, B, C].every(c => c.me()?.role));
const catC = [A, B, C].find(c => c.me()?.role === 'cat');
const pigeons = [A, B, C].filter(c => c.me()?.role === 'pigeon');
record('開局身分', !!catC && pigeons.length === 2, `roles=${A.state.players.map(p => p.role).join(',')}`);

// pigeon collects one bread, then disconnects and resumes
const pig = pigeons[0];
// park the cat in the far corner first so an idle cat cannot catch the
// collecting pigeon mid-route (online latency made this flaky)
const corners = [{ x: 60, y: 60 }, { x: 900, y: 60 }, { x: 60, y: 480 }, { x: 900, y: 480 }];
const farCorner = corners.sort((a, b) =>
  Math.hypot(b.x - pig.me().x, b.y - pig.me().y) - Math.hypot(a.x - pig.me().x, a.y - pig.me().y))[0];
await steer(catC, () => farCorner, () => Math.hypot(catC.me().x - farCorner.x, catC.me().y - farCorner.y) < 45, 15000);
const bread = () => pig.state.breads
  .map(b => ({ b, d: Math.hypot(b.x - catC.me().x, b.y - catC.me().y) }))
  .sort((a, b2) => b2.d - a.d)[0]?.b;
await steer(pig, bread, () => pig.me()?.score >= 1, 20000);
const pigBefore = { ...pig.me() };
record('鴿子重連前先收集', pigBefore.score >= 1, `score=${pigBefore.score} pos=(${pigBefore.x},${pigBefore.y})`);
const pigToken = pig.token, pigId = pig.welcome.id;
pig.close(); await sleep(400);
const observer = [A, B, C].find(c => c !== pig && !c.closed);
const ghost = observer.state.players.find(p => p.id === pigId);
record('斷線保留席位(不移除)', !!ghost && ghost.connected === false && observer.state.players.length === 3,
  `players=${observer.state.players.length} ghost.connected=${ghost?.connected}`);
const pig2 = new Client(room, pig.name, pigToken); await pig2.connect();
await waitFor(() => pig2.me());
const pigAfter = pig2.me();
record('鴿子重連恢復原身分', pig2.welcome?.resumed === true && pig2.welcome.id === pigId &&
  pigAfter.role === 'pigeon' && pigAfter.score === pigBefore.score && pigAfter.alive === pigBefore.alive &&
  Math.hypot(pigAfter.x - pigBefore.x, pigAfter.y - pigBefore.y) < 60,
  `sameId=${pig2.welcome?.id === pigId} role=${pigAfter.role} score=${pigAfter.score} alive=${pigAfter.alive} pos=(${pigAfter.x},${pigAfter.y})`);
record('重連不重複佔位', pig2.state.players.length === 3 &&
  pig2.state.players.filter(p => p.id === pigId).length === 1, `players=${pig2.state.players.length}`);
// resumed pigeon can move again
{
  const y0 = pig2.me().y;
  pig2.send({ type: 'input', dx: 0, dy: y0 > 270 ? -1 : 1 });
  await sleep(600); pig2.send({ type: 'input', dx: 0, dy: 0 }); await sleep(150);
  record('重連後仍可移動', Math.abs(pig2.me().y - y0) > 30, `y ${y0}->${pig2.me().y}`);
}
// old token rotated: replaying it must fail
{
  const replay = new Client(room, '冒用舊token', pigToken); await replay.connect();
  record('舊 token 輪換後不可重放', replay.resumeFailed && !replay.welcome, `resumeFailed=${replay.resumeFailed}`);
  replay.close();
}
// wrong token rejected, does not impersonate
{
  const bad = new Client(room, '冒用者', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'); await bad.connect();
  record('錯誤 token 拒絕', bad.resumeFailed && !bad.welcome &&
    observer.state.players.length === 3, `resumeFailed=${bad.resumeFailed} players=${observer.state.players.length}`);
  bad.close();
}

// cat disconnects and resumes; then can catch a pigeon
const catId = catC.welcome.id, catToken = catC.token;
catC.close(); await sleep(400);
const cat2 = new Client(room, catC.name, catToken); await cat2.connect();
await waitFor(() => cat2.me());
record('貓重連恢復原身分', cat2.welcome?.resumed === true && cat2.welcome.id === catId && cat2.me().role === 'cat',
  `sameId=${cat2.welcome?.id === catId} role=${cat2.me()?.role}`);

// host disconnect -> transfer; ex-host resume does not reclaim; exactly one host
const room2 = roomCode();
const H1 = new Client(room2, '房主'); await H1.connect();
const H2 = new Client(room2, '客人'); await H2.connect();
await waitFor(() => H1.state?.players.length === 2);
const h1Token = H1.token, h1Id = H1.welcome.id;
H1.close(); await sleep(400);
record('房主斷線立即交接', H2.me()?.host === true &&
  H2.state.players.filter(p => p.host).length === 1, `H2.host=${H2.me()?.host} hosts=${H2.state.players.filter(p => p.host).length}`);
const H1b = new Client(room2, '房主', h1Token); await H1b.connect();
await waitFor(() => H1b.me());
record('原房主重連不奪回/不雙房主', H1b.welcome?.resumed === true && H1b.welcome.id === h1Id &&
  H1b.me().host === false && H2.me().host === true &&
  H1b.state.players.filter(p => p.host).length === 1,
  `resumed=${H1b.welcome?.resumed} H1.host=${H1b.me().host} H2.host=${H2.me().host}`);

// ---------- R2: grace expiry ----------
if (!ONLINE) {
  const room3 = roomCode();
  const E1 = new Client(room3, '甲'); await E1.connect();
  const E2 = new Client(room3, '乙'); await E2.connect();
  await waitFor(() => E1.state?.players.length === 2);
  const e2Token = E2.token, e2Id = E2.welcome.id;
  E2.close(); await sleep(2100); // grace 1.5s in local harness
  record('寬限期外席位釋放', E1.state.players.length === 1, `players=${E1.state.players.length}`);
  const E2b = new Client(room3, '乙', e2Token); await E2b.connect();
  record('寬限期外 token 不可恢復', E2b.resumeFailed && !E2b.welcome, `resumeFailed=${E2b.resumeFailed}`);
  const E2c = new Client(room3, '乙新加入'); await E2c.connect();
  record('過期後可安全降級新加入', !!E2c.welcome && E2c.welcome.id !== e2Id && E2c.welcome.resumed === false,
    `newId=${E2c.welcome?.id !== e2Id} resumed=${E2c.welcome?.resumed}`);
  E1.close(); E2b.close(); E2c.close();
} else {
  notRun('寬限期外 token 不可恢復', '線上寬限期 30 秒，本輪以本機 1.5 秒寬限期 harness 驗證；線上過期未實測');
}

// ---------- R3: resumed cat catches resumed pigeon (win判定仍運作) ----------
{
  // pig2 (resumed pigeon) stands still; cat2 (resumed cat) hunts it.
  // Other pigeon may also be caught / collect; only assert game can end by catch or already ended.
  if (cat2.state.phase === 'playing') {
    pig2.send({ type: 'input', dx: 0, dy: 0 });
    const target = () => cat2.state.players.find(p => p.id === pigId && p.alive) ||
      cat2.state.players.find(p => p.role === 'pigeon' && p.alive);
    await steer(cat2, target, () => cat2.state.phase === 'ended' || !cat2.state.players.find(p => p.id === pigId)?.alive, 30000);
  }
  const pigNow = cat2.state.players.find(p => p.id === pigId);
  record('重連後貓可抓鴿/勝負判定', pigNow.alive === false || cat2.state.phase === 'ended',
    `pig.alive=${pigNow.alive} phase=${cat2.state.phase} winner=${cat2.state.winner}`);
}
[A, B, C, pig2, cat2, H1b, H2].forEach(c => { try { c.close(); } catch {} });

console.log(`\n=== SUMMARY 重連測試（模擬，${ONLINE ? '線上' : '本機 harness'}，非真人實測） ===`);
for (const r of results) console.log(`${r.result}  ${r.name}`);
console.log(`PASS ${results.filter(r => r.result === 'PASS').length}/${results.filter(r => r.result !== 'NOT RUN').length}（NOT RUN ${results.filter(r => r.result === 'NOT RUN').length}）`);
process.exit(results.some(r => r.result === 'FAIL') ? 1 : 0);
