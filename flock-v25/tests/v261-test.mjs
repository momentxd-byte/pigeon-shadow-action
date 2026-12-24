// Flock V2.6.1 專項測試 — DOT-03 切房競態 / DOT-04 訊息形狀 / 滿席快速拒絕
// + 審查 NOT RUN 中可模擬者（非零分數、被抓狀態、貓身分恢復、縮短 timeout、下一局）
// 全部模擬，非真人實測。用法:
//   node v261-test.mjs            本機 harness（Room 類別 + mock UI）
//   node v261-test.mjs <baseUrl>  線上（health/滿席速度/room-status/異常輸入不崩房）
import fs from 'node:fs';
import vm from 'node:vm';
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
async function waitFor(fn, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(40); } return fn(); }
function roomCode(p = 'V') { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = p; for (let i = 0; i < 5; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
const BAD_INPUTS = ['null', '[]', '[1,2]', '"hello"', '123', 'true', '{}', '{"type":123}', '{"type":"unknown-type","admin":true}', 'not-json{{{'];

// ---------- mock UI harness (DOT-03 + 滿房 UI) ----------
async function mockUiTests() {
  const src = fs.readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const js = src.match(/<script>([\s\S]*?)<\/script>/)[1];
  async function makeUi(fetchImpl) {
    const timers = [], sockets = [], store = new Map(), els = new Map();
    const elem = id => {
      if (!els.has(id)) els.set(id, { value: '', disabled: false, textContent: '', innerHTML: '', scrollTop: 0,
        addEventListener() {}, getContext: () => new Proxy({},{get:()=>()=>{},set:()=>true}) });
      return els.get(id);
    };
    class WS { constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
      send(m) { this.sent.push(m); } close() { this.readyState = 3; } }
    const ctx = vm.createContext({ document: { getElementById: elem }, WebSocket: WS,
      location: { protocol: 'https:', host: 'example.test', search: '', origin: 'https://example.test', pathname: '/' },
      history: { replaceState() {} }, navigator: {},
      sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
      fetch: fetchImpl, URLSearchParams, window: {}, addEventListener() {}, setInterval() { return 0; },
      setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
      console, Math, JSON, Promise });
    vm.runInContext(js, ctx);
    return { ctx, timers, sockets, store, elem, run: x => vm.runInContext(x, ctx) };
  }
  const notFull = async () => ({ json: async () => ({ ok: true, full: false }) });
  // DOT-03: switch rooms, then old socket's delayed close/message/open must be ignored
  {
    const ui = await makeUi(notFull);
    ui.run("connect('ROOMA')"); await sleep(10);
    const a = ui.sockets[0]; a.readyState = 1; a.onopen();
    a.onmessage({ data: JSON.stringify({ type: 'welcome', id: 'A', host: true, resumeToken: 'tokenA' }) });
    ui.run("freshConnect('ROOMB')"); await sleep(10);
    const b = ui.sockets[1]; b.readyState = 1; b.onopen();
    b.onmessage({ data: JSON.stringify({ type: 'welcome', id: 'B', host: true, resumeToken: 'tokenB' }) });
    const statusBefore = ui.elem('status').textContent;
    a.onclose({ code: 1006 }); // delayed close from old room
    await sleep(10);
    record('DOT-03 舊房延遲close不影響新房', ui.timers.length === 0 && ui.elem('start').disabled === false &&
      ui.elem('status').textContent === statusBefore,
      `reconnectTimers=${ui.timers.length} startDisabled=${ui.elem('start').disabled}`);
    a.onmessage({ data: JSON.stringify({ type: 'welcome', id: 'A', host: false, resumeToken: 'staleA' }) });
    a.onmessage({ data: JSON.stringify({ type: 'state', phase: 'playing', time: 1, breads: [],
      players: [{ id: 'A', name: 'A', color: '#fff', role: 'cat', score: 0, alive: true, host: false, connected: true }] }) });
    a.onopen();
    record('DOT-03 舊房延遲message不覆寫token/身分',
      ui.store.get('flock-resume-ROOMB') === 'tokenB' && ui.run('myId') === 'B' && ui.elem('start').disabled === false,
      `newRoomToken=${ui.store.get('flock-resume-ROOMB') === 'tokenB' ? 'tokenB(未覆寫)' : '被覆寫!'} myId=${ui.run('myId')}`);
    // stale reconnect timer scheduled before switch must not fire a reconnect
    b.onclose({ code: 1006 }); await sleep(10); // schedules reconnect for ROOMB
    const timersBefore = ui.timers.length;
    ui.run("freshConnect('ROOMC')"); await sleep(10);
    const c = ui.sockets.at(-1);
    ui.timers.forEach(t => t.fn()); await sleep(10);
    record('DOT-03 切房後舊重連timer不觸發', timersBefore >= 1 && ui.sockets.at(-1) === c,
      `timersBefore=${timersBefore} sockets=${ui.sockets.length}`);
  }
  // 滿房 UI: status says full -> no socket, explicit message, no retry timer
  {
    const ui = await makeUi(async () => ({ json: async () => ({ ok: true, full: true, players: 4, capacity: 4 }) }));
    ui.run("connect('FULL1')"); await sleep(10);
    record('滿房UI顯示提示且不重連', ui.sockets.length === 0 && ui.timers.length === 0 &&
      ui.elem('status').textContent.includes('已滿') && ui.elem('start').disabled === true,
      `sockets=${ui.sockets.length} timers=${ui.timers.length} status=${ui.elem('status').textContent}`);
  }
}

// ---------- local Room harness ----------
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
    emit(type, ev) { const arr = this.listeners[type] || []; this.listeners[type] = arr.filter(l => !l.once);
      for (const l of arr) l.fn(ev); }
    send(data) { if (this.closed || !this.peer) return;
      if ((this.peer.listeners.message || []).length) queueMicrotask(() => this.peer.emit('message', { data }));
      else this.peer.inbox.push(data); }
    close(code = 1000) { if (this.closed) return; this.closed = true;
      queueMicrotask(() => { this.emit('close', { code });
        if (this.peer && !this.peer.closed) { this.peer.closed = true; this.peer.emit('close', { code }); } }); }
  }
  globalThis.WebSocketPair = class { constructor() { const a = new FakeWS(), b = new FakeWS();
    a.peer = b; b.peer = a; return { 0: a, 1: b }; } };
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
class Client {
  constructor(room, name, token = null) {
    this.room = room; this.name = name; this.token = token;
    this.state = null; this.welcome = null; this.resumeFailed = false; this.closed = false; this.chats = [];
  }
  async connect() {
    if (ONLINE) {
      const t0 = Date.now();
      this.ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws?room=${this.room}${this.token ? '&resume=1' : ''}`);
      this.ws.addEventListener('message', e => this.onMsg(e.data));
      this.ws.addEventListener('close', e => { this.closed = true; this.closeCode = e.code; this.rejectMs = Date.now() - t0; });
      this.ws.addEventListener('error', () => { this.closed = true; this.rejectMs = Date.now() - t0; });
      await waitFor(() => this.ws.readyState === 1 || this.closed, 5000);
      this.openMs = Date.now() - t0;
      if (this.token && this.ws.readyState === 1) this.send({ type: 'resume', token: this.token });
    } else {
      const req = new Request(`http://local/ws?room=${this.room}${this.token ? '&resume=1' : ''}`,
        { headers: { Upgrade: 'websocket' } });
      const t0 = Date.now();
      const res = await getRoom(this.room).fetch(req);
      this.rejectMs = Date.now() - t0;
      if (res.status !== 101) { this.closed = true; this.httpStatus = res.status; return false; }
      this.ws = res.webSocket;
      this.ws.addEventListener('message', e => this.onMsg(e.data));
      this.ws.addEventListener('close', e => { this.closed = true; this.closeCode = e.code; });
      if (this.token) this.send({ type: 'resume', token: this.token });
    }
    await waitFor(() => this.welcome || this.resumeFailed || this.closed, 5000);
    if (this.welcome) { this.token = this.welcome.resumeToken; this.send({ type: 'name', name: this.name }); await sleep(100); }
    return !!this.welcome;
  }
  onMsg(data) { let m; try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.type === 'welcome') this.welcome = m;
    if (m.type === 'state') this.state = m;
    if (m.type === 'chat') this.chats.push(m);
    if (m.type === 'resume_failed') this.resumeFailed = true; }
  send(o) { try { this.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch {} }
  me() { return this.state?.players.find(p => p.id === this.welcome?.id); }
  close() { try { this.ws.close(); } catch {} }
}
async function steer(client, targetFn, doneFn, ms = 25000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (doneFn()) { client.send({ type: 'input', dx: 0, dy: 0 }); return true; }
    const me = client.me(), tg = targetFn();
    if (me && tg) { const dx = tg.x - me.x, dy = tg.y - me.y, len = Math.hypot(dx, dy) || 1;
      client.send({ type: 'input', dx: dx / len, dy: dy / len }); }
    await sleep(50);
  }
  client.send({ type: 'input', dx: 0, dy: 0 });
  return doneFn();
}

await mockUiTests();

if (!ONLINE) {
  // DOT-04: bad shapes on the normal message path, then room still works
  {
    const room = roomCode('N');
    const A = new Client(room, '甲'); await A.connect();
    const B = new Client(room, '乙'); await B.connect();
    A.send({ type: 'start' }); await waitFor(() => A.state?.phase === 'playing');
    let threw = null;
    try { for (const bad of BAD_INPUTS) A.send(bad); await sleep(400); } catch (e) { threw = e; }
    A.send({ type: 'chat', text: '還活著' }); await sleep(400);
    record('DOT-04 null/array/scalar/缺type/未知type不崩房',
      !threw && A.state.phase === 'playing' && B.chats.some(c => c.text === '還活著'),
      `inputs=${BAD_INPUTS.length} phase=${A.state.phase} chatAfter=${B.chats.at(-1)?.text}`);
    A.close(); B.close();
  }
  // DOT-04: bad shapes on the resume path -> resume_failed, no throw, seat untouched
  {
    const room = roomCode('R');
    const A = new Client(room, '甲'); await A.connect();
    const B = new Client(room, '乙'); await B.connect();
    let okCount = 0;
    for (const bad of BAD_INPUTS) {
      const c = new Client(room, '壞輸入');
      // connect as resume, then send the bad payload as first message
      const req = new Request(`http://local/ws?room=${room}&resume=1`, { headers: { Upgrade: 'websocket' } });
      const res = await getRoom(room).fetch(req);
      c.ws = res.webSocket;
      c.ws.addEventListener('message', e => c.onMsg(e.data));
      c.ws.addEventListener('close', () => { c.closed = true; });
      try { c.ws.send(bad); } catch {}
      await waitFor(() => c.resumeFailed || c.closed, 3000);
      if (c.resumeFailed && !c.welcome) okCount++;
      c.close(); await sleep(60);
    }
    record('DOT-04 resume路徑異常輸入全拒絕', okCount === BAD_INPUTS.length &&
      A.state.players.length === 2, `rejected=${okCount}/${BAD_INPUTS.length} players=${A.state.players.length}`);
    A.close(); B.close();
  }
  // Capacity: 5th join rejected fast with 403; room-status full; resume still allowed
  {
    const room = roomCode('F');
    const cs = [];
    for (const n of ['甲', '乙', '丙', '丁']) { const c = new Client(room, n); await c.connect(); cs.push(c); }
    const fifth = new Client(room, '戊');
    const ok5 = await fifth.connect();
    const st = await (await getRoom(room).fetch(new Request(`http://local/room-status?room=${room}`))).json();
    record('滿席快速明確拒絕(403)', !ok5 && fifth.httpStatus === 403 && fifth.rejectMs < 500,
      `status=${fifth.httpStatus} rejectMs=${fifth.rejectMs}`);
    record('room-status回報full', st.full === true && st.players === 4 && st.capacity === 4, JSON.stringify(st));
    const tok = cs[3].token, id = cs[3].welcome.id;
    cs[3].close(); await sleep(300);
    const back = new Client(room, '丁', tok); await back.connect();
    record('滿席時保留席位仍可resume', back.welcome?.resumed === true && back.welcome.id === id,
      `resumed=${back.welcome?.resumed}`);
    cs.forEach(c => c.close()); back.close(); fifth.close();
  }
  // Nonzero score + caught-state + cat identity resume; shortened timeout; next game
  {
    const room = roomCode('G');
    const A = new Client(room, '甲'); await A.connect();
    const B = new Client(room, '乙'); await B.connect();
    const C = new Client(room, '丙'); await C.connect();
    A.send({ type: 'start' }); await waitFor(() => A.state?.phase === 'playing');
    const all = [A, B, C];
    const cat = all.find(c => c.me()?.role === 'cat');
    const pigs = all.filter(c => c.me()?.role === 'pigeon');
    // victim pigeon collects one bread (nonzero score), then gets caught
    const victim = pigs[0], survivor = pigs[1];
    // park the cat in the corner farthest from the victim first, so collection
    // cannot be interrupted by an idle cat sitting on the bread route
    const corners = [{ x: 60, y: 60 }, { x: 900, y: 60 }, { x: 60, y: 480 }, { x: 900, y: 480 }];
    const farCorner = corners.sort((a, b) =>
      Math.hypot(b.x - victim.me().x, b.y - victim.me().y) - Math.hypot(a.x - victim.me().x, a.y - victim.me().y))[0];
    await steer(cat, () => farCorner, () => Math.hypot(cat.me().x - farCorner.x, cat.me().y - farCorner.y) < 45, 15000);
    await steer(victim, () => victim.state.breads
      .map(b => ({ b, d: Math.hypot(b.x - cat.me().x, b.y - cat.me().y) }))
      .sort((a, b2) => b2.d - a.d)[0]?.b, () => victim.me()?.score >= 1);
    const scoreBefore = victim.me().score;
    survivor.send({ type: 'input', dx: 0, dy: -1 }); // move survivor away-ish
    await steer(cat, () => cat.state.players.find(p => p.id === victim.welcome.id),
      () => cat.state.players.find(p => p.id === victim.welcome.id)?.alive === false, 30000);
    survivor.send({ type: 'input', dx: 0, dy: 0 });
    const caught = cat.state.players.find(p => p.id === victim.welcome.id);
    record('前置:鴿子非零分數後被抓', scoreBefore >= 1 && caught.alive === false && cat.state.phase === 'playing',
      `score=${scoreBefore} alive=${caught.alive} phase=${cat.state.phase}`);
    const vTok = victim.token, vId = victim.welcome.id;
    victim.close(); await sleep(350);
    const v2 = new Client(room, victim.name, vTok); await v2.connect();
    await waitFor(() => v2.me());
    record('被抓狀態+非零分數恢復', v2.welcome?.resumed === true && v2.welcome.id === vId &&
      v2.me().alive === false && v2.me().score === scoreBefore && v2.me().role === 'pigeon',
      `alive=${v2.me()?.alive} score=${v2.me()?.score} role=${v2.me()?.role}`);
    const catTok = cat.token, catId = cat.welcome.id;
    cat.close(); await sleep(350);
    const cat2 = new Client(room, cat.name, catTok); await cat2.connect();
    await waitFor(() => cat2.me());
    record('貓身分恢復', cat2.welcome?.resumed === true && cat2.welcome.id === catId && cat2.me().role === 'cat',
      `role=${cat2.me()?.role}`);
    // shortened timeout: drive remaining time to ~0 in the local harness (NOT a real 90s wait)
    const host = [A, B, C, v2, cat2].find(c => !c.closed && c.me()?.host) || A;
    getRoom(room).time = 0.05;
    await waitFor(() => host.state?.phase === 'ended', 4000);
    record('timeout判定(本機縮短剩餘時間,非真90秒)', host.state.phase === 'ended' &&
      host.state.winner === 'cat', `phase=${host.state.phase} winner=${host.state.winner} breadsLeft=${host.state.breads.length}`);
    // next game: host restart -> lobby -> start again
    host.send({ type: 'restart' }); await sleep(400);
    const lobbyOk = host.state.phase === 'lobby';
    host.send({ type: 'start' });
    await waitFor(() => host.state?.phase === 'playing', 4000);
    const roles = host.state.players.filter(p => p.connected).map(p => p.role);
    record('實際下一局開始', lobbyOk && host.state.phase === 'playing' &&
      roles.filter(r => r === 'cat').length === 1 && host.state.breads.length === 10 && host.state.time >= 89,
      `lobby=${lobbyOk} phase=${host.state.phase} roles=${roles.join(',')} breads=${host.state.breads.length} time=${host.state.time}`);
    [A, B, C, v2, cat2].forEach(c => { try { c.close(); } catch {} });
  }
  notRun('真人雙裝置/3-4真人/邀請真人開啟', '需真人裝置，本輪模擬不代替');
  notRun('瀏覽器渲染/手機觸控真機', 'mock UI 只驗 callback 邏輯，真機 NOT RUN');
  notRun('真90秒timeout', '本機以縮短剩餘時間驗判定邏輯，未真等 90 秒');
  notRun('3D畫面', '本輪隔離開發，未混入正式修復');
} else {
  const h = await (await fetch(BASE + '/health')).json().catch(() => null);
  record('health V2.6.1', h?.ok === true && h?.version === '2.6.1', JSON.stringify(h));
  const home = await fetch(BASE + '/');
  const html = await home.text();
  record('homepage V2.6.1', home.status === 200 && html.includes('V2.6.1'), `HTTP ${home.status} ${html.length}B`);
  // capacity online: fill 4, 5th must reject fast (no 5s handshake timeout)
  const room = roomCode('F');
  const cs = [];
  for (const n of ['甲', '乙', '丙', '丁']) {
    let c = new Client(room, n);
    for (let attempt = 0; attempt < 3 && !c.welcome; attempt++) {
      if (attempt > 0) { c = new Client(room, n); await sleep(400); }
      await c.connect();
    }
    cs.push(c); await sleep(250);
  }
  record('線上4人加入', cs.every(c => c.welcome), `welcomes=${cs.map(c => !!c.welcome).join(',')}`);
  const fifth = new Client(room, '戊');
  const t0 = Date.now();
  const ok5 = await fifth.connect();
  const rejectMs = Date.now() - t0;
  record('線上滿席快速拒絕', !ok5 && rejectMs < 3000, `welcome=${!!fifth.welcome} rejectMs=${rejectMs} closeCode=${fifth.closeCode}`);
  // bad inputs online do not crash the room
  cs[0].send({ type: 'start' }); await waitFor(() => cs[0].state?.phase === 'playing');
  for (const bad of BAD_INPUTS) cs[1].send(bad);
  await sleep(500);
  cs[1].send({ type: 'chat', text: '還活著' }); await sleep(500);
  record('線上DOT-04異常輸入不崩房', cs[0].state?.phase === 'playing' && cs[2].chats.some(c => c.text === '還活著'),
    `phase=${cs[0].state?.phase} chatAfter=${cs[2].chats.at(-1)?.text}`);
  const st = await (await fetch(`${BASE}/room-status?room=${room}`)).json().catch(() => null);
  record('線上room-status full', st?.full === true && st?.players === 4, JSON.stringify(st));
  cs.forEach(c => c.close()); fifth.close();
  notRun('線上真90秒timeout/真人真機', '線上模擬不代替真人與真 90 秒等待');
}

console.log(`\n=== SUMMARY V2.6.1 專項測試（模擬，${ONLINE ? '線上' : '本機 harness'}，非真人實測） ===`);
for (const r of results) console.log(`${r.result}  ${r.name}`);
console.log(`PASS ${results.filter(r => r.result === 'PASS').length}/${results.filter(r => r.result !== 'NOT RUN').length}（NOT RUN ${results.filter(r => r.result === 'NOT RUN').length}）`);
process.exit(results.some(r => r.result === 'FAIL') ? 1 : 0);
