// Flock V2.6.0 自動交叉測試（原 21 項回歸；斷線保留席位見 reconnect-test.mjs） — 模擬 WebSocket 玩家（非真人實測）
// 用法: node auto-cross-test.mjs [baseUrl]
const BASE = process.argv[2] || 'https://flock-multiplayer.momentxd.workers.dev';
const WS = BASE.replace(/^http/, 'ws');
const results = [];
function record(name, pass, evidence) {
  results.push({ name, result: pass ? 'PASS' : 'FAIL', evidence });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  — ${evidence}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function roomCode() { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = 'T'; for (let i = 0; i < 5; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }

class Client {
  constructor(room, name) {
    this.name = name; this.room = room; this.state = null; this.welcome = null; this.chats = []; this.closed = false;
    this.connect();
  }
  connect() {
    this.closed = false;
    this.ws = new WebSocket(`${WS}/ws?room=${this.room}`);
    this.ws.addEventListener('message', e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'welcome') this.welcome = m;
      if (m.type === 'state') this.state = m;
      if (m.type === 'chat') this.chats.push(m);
    });
    this.ws.addEventListener('close', () => this.closed = true);
    this.ws.addEventListener('error', () => this.closed = true);
  }
  async open() {
    for (let attempt = 0; attempt < 3 && !this.welcome; attempt++) {
      if (attempt > 0) { this.connect(); await sleep(300); }
      for (let i = 0; i < 60 && !this.welcome && !this.closed; i++) await sleep(50);
    }
    if (this.welcome) this.send({ type: 'name', name: this.name });
    return !!this.welcome;
  }
  send(o) { try { this.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch {} }
  me() { return this.state?.players.find(p => p.id === this.welcome?.id); }
  close() { try { this.ws.close(); } catch {} }
}
async function waitFor(fn, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(50); } return fn(); }
// steer client toward target getter until condition or timeout; avoid = optional {x,y,r}
async function steer(client, targetFn, doneFn, ms = 30000, avoid = null) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (doneFn()) { client.send({ type: 'input', dx: 0, dy: 0 }); return true; }
    const me = client.me(), tg = targetFn();
    if (me && tg) {
      let dx = tg.x - me.x, dy = tg.y - me.y;
      if (avoid) { const d = Math.hypot(me.x - avoid.x, me.y - avoid.y); if (d < avoid.r && d > 0) { dx += (me.x - avoid.x) / d * 300; dy += (me.y - avoid.y) / d * 300; } }
      const len = Math.hypot(dx, dy) || 1;
      client.send({ type: 'input', dx: dx / len, dy: dy / len });
    }
    await sleep(50);
  }
  client.send({ type: 'input', dx: 0, dy: 0 });
  return doneFn();
}

// ---- T1: health + homepage ----
{
  const h = await (await fetch(BASE + '/health')).json().catch(() => null);
  record('health', !!h?.ok, JSON.stringify(h));
  const home = await fetch(BASE + '/');
  const html = await home.text();
  record('homepage', home.status === 200 && html.includes('Flock'), `HTTP ${home.status}, ${html.length}B`);
}

// ---- T2: 4 players join, host, identity, breads; 5th rejected ----
const roomA = roomCode();
const A = []; const opened = [];
for (const n of ['甲','乙','丙','丁']) { const c = new Client(roomA, n); A.push(c); opened.push(await c.open()); await sleep(250); }
await waitFor(() => A[0].state?.players.length === 4);
record('4人加入同一房', opened.every(Boolean) && A[0].state?.players.length === 4, `room=${roomA} players=${A[0].state?.players.length}`);
record('房主判定', A[0].welcome?.host === true && A.slice(1).every(c => !c.welcome?.host), `host flags=${A.map(c => c.welcome?.host).join(',')}`);
{
  const fifth = new Client(roomA, '戊');
  const ok5 = await fifth.open();
  record('第5人被拒(上限4)', !ok5, `5th welcome=${JSON.stringify(fifth.welcome)} closed=${fifth.closed}`);
  fifth.close();
}
// non-host start must not start
A[1].send({ type: 'start' }); await sleep(400);
record('非房主start無效', A[0].state.phase === 'lobby', `phase=${A[0].state.phase}`);
A[0].send({ type: 'start' });
await waitFor(() => A[0].state?.phase === 'playing');
const roles = A[0].state.players.map(p => p.role);
record('身分分配 1貓3鴿', roles.filter(r => r === 'cat').length === 1 && roles.filter(r => r === 'pigeon').length === 3, `roles=${roles.join(',')}`);
record('麵包屑10份/90秒', A[0].state.breads.length === 10 && A[0].state.time >= 89, `breads=${A[0].state.breads.length} time=${A[0].state.time}`);

// ---- T3: movement sync (observer sees mover move) ----
{
  const mover = A[1], observer = A[2];
  await waitFor(() => observer.state?.phase === 'playing' &&
    observer.state.players.find(p => p.id === mover.welcome.id)?.y === 270);
  const before = observer.state.players.find(p => p.id === mover.welcome.id);
  mover.send({ type: 'input', dx: 0, dy: -1 });
  await sleep(700); mover.send({ type: 'input', dx: 0, dy: 0 }); await sleep(200);
  const after = observer.state.players.find(p => p.id === mover.welcome.id);
  record('移動同步(他人視角)', after.y < before.y - 40, `y ${before.y}->${after.y}`);
}

// ---- T4: abnormal inputs ----
{
  A[1].send('not-json{{{');
  A[1].send({ type: 'input', dx: 99999, dy: 'hack' });
  A[1].send({ type: 'chat', text: '<script>alert(1)</script>' + 'x'.repeat(300) });
  A[1].send({ type: 'unknown-type', admin: true });
  await sleep(500);
  const chat = A[2].chats.at(-1);
  const me = A[1].me();
  const inBounds = me.x >= 20 && me.x <= 940 && me.y >= 20 && me.y <= 520;
  record('異常輸入不崩房', A[0].state.phase === 'playing' && inBounds, `phase=${A[0].state.phase} pos=(${me.x},${me.y})`);
  record('聊天截斷120字', !!chat && chat.text.length <= 120, `chat len=${chat?.text.length}`);
}

// ---- T5: mid-game join role (known bug check) + disconnect/rejoin ----
{
  const drop = A[3]; const oldId = drop.welcome.id;
  drop.send({ type: 'leave' }); await sleep(600); // V2.6: 主動離開才立即釋放；單純斷線保留席位 30 秒供重連
  record('主動離開後玩家移除', A[0].state.players.length === 3, `players=${A[0].state.players.length}`);
  const re = new Client(roomA, '丁重連'); await re.open(); await sleep(400);
  const reMe = re.me();
  record('離開後新身分加入', !!re.welcome && re.welcome.id !== oldId, `old=${oldId} new=${re.welcome?.id}`);
  record('局中加入role非null', reMe?.role === 'pigeon', `role=${reMe?.role} welcome.role=${re.welcome?.role}`);
  A[3] = re;
}

// ---- T6: pigeons collect 10 breads -> pigeons win (cat idles) ----
{
  const st = () => A[0].state;
  const cat = st().players.find(p => p.role === 'cat');
  const pigeons = A.filter(c => c.me()?.role === 'pigeon');
  const jobs = pigeons.map(c => steer(c,
    () => { const bs = st().breads; if (!bs.length) return null; const me = c.me();
      return bs.map(b => ({ b, d: Math.hypot(b.x - me.x, b.y - me.y) + (Math.hypot(b.x - cat.x, b.y - cat.y) < 55 ? 9999 : 0) })).sort((a, b2) => a.d - b2.d)[0].b; },
    () => st().phase === 'ended', 60000, { x: cat.x, y: cat.y, r: 70 }));
  await Promise.all(jobs);
  await waitFor(() => st().phase === 'ended', 3000);
  record('鴿子收集10份勝負判定', st().phase === 'ended' && st().winner === 'pigeons',
    `phase=${st().phase} winner=${st().winner} breadsLeft=${st().breads.length} scores=${st().players.map(p => p.score).join(',')}`);
  // restart by host -> lobby, roles cleared
  A[0].send({ type: 'restart' }); await sleep(500);
  record('房主restart回大廳', A[0].state.phase === 'lobby', `phase=${A[0].state.phase}`);
}
A.forEach(c => c.close()); await sleep(300);

// ---- T7: cat catches pigeon -> cat wins; host handover ----
const roomB = roomCode();
const B1 = new Client(roomB, '房主'); await B1.open();
const B2 = new Client(roomB, '客人'); await B2.open();
await waitFor(() => B1.state?.players.length === 2);
B1.close(); await sleep(600);
record('房主交接', B2.me()?.host === true, `B2 host=${B2.me()?.host}`);
const B3 = new Client(roomB, '新客人'); await B3.open();
// V2.6: B1 斷線席位保留中，players 含保留席位，在線為 B2+B3
await waitFor(() => B2.state?.players.filter(p => p.connected).length === 2);
B2.send({ type: 'start' });
await waitFor(() => B2.state?.phase === 'playing' && B3.me()?.role && B2.me()?.role);
{
  const catC = [B2, B3].find(c => c.me()?.role === 'cat');
  const pigC = [B2, B3].find(c => c.me()?.role === 'pigeon');
  record('2人局身分', !!catC && !!pigC, `roles=${B2.state.players.map(p => p.role).join(',')}`);
  pigC.send({ type: 'input', dx: 0, dy: 0 });
  const ok = await steer(catC, () => pigC.me(), () => B2.state.phase === 'ended', 30000);
  record('貓抓鴿子勝負判定', ok && B2.state.winner === 'cat', `phase=${B2.state.phase} winner=${B2.state.winner}`);
}
B2.close(); B3.close();

// ---- T8: invite link page + missing room ----
{
  const inv = await fetch(`${BASE}/?room=${roomB}`);
  record('邀請連結頁面', inv.status === 200, `HTTP ${inv.status}`);
  const noRoom = await fetch(`${BASE}/ws`);
  record('缺room參數拒絕', noRoom.status === 400, `HTTP ${noRoom.status}`);
}

console.log('\n=== SUMMARY (模擬測試，非真人實測) ===');
for (const r of results) console.log(`${r.result}  ${r.name}`);
console.log(`PASS ${results.filter(r => r.result === 'PASS').length}/${results.length}`);
process.exit(results.every(r => r.result === 'PASS') ? 0 : 1);
