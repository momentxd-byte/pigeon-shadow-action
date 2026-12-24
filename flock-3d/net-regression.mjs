import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(root, 'index.html'));
const results = [];
const chromePort = 9241;
const pagePort = 8776;

function record(name, ok, detail=''){
  results.push({name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

function serve(){
  return new Promise(resolve => {
    const server = createServer((req, res) => {
      res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
      res.end(html);
    });
    server.listen(pagePort, '127.0.0.1', () => resolve(server));
  });
}

async function waitFor(fn, label, ms=8000){
  const start = Date.now();
  while(Date.now()-start < ms){
    try{ const value = await fn(); if(value) return value; }catch{}
    await new Promise(r => setTimeout(r, 80));
  }
  throw new Error('timeout ' + label);
}

class Cdp{
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if(msg.id && this.pending.has(msg.id)){
        const {resolve, reject} = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if(msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params={}){
    const id = ++this.id;
    this.ws.send(JSON.stringify({id, method, params}));
    return new Promise((resolve, reject) => this.pending.set(id, {resolve, reject}));
  }
  async eval(expression){
    const result = await this.send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
    if(result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
}

const mock = `
window.__socks = [];
window.WebSocket = class {
  constructor(url){
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    window.__socks.push(this);
    setTimeout(() => { this.readyState = 1; if(this.onopen) this.onopen(); }, 0);
  }
  send(data){ this.sent.push(String(data)); }
  close(){ if(this.readyState === 3) return; this.readyState = 3; if(this.onclose) this.onclose(); }
  push(obj){ if(this.onmessage) this.onmessage({data: JSON.stringify(obj)}); }
};
`;

const server = await serve();
const chrome = spawn('google-chrome', [
  '--headless=new', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${chromePort}`, '--user-data-dir=/tmp/flock-net-reg',
  '--no-first-run', '--no-default-browser-check', 'about:blank'
], {stdio:'ignore'});

try{
  await waitFor(async () => (await fetch(`http://127.0.0.1:${chromePort}/json/version`)).ok, 'chrome');
  const pageUrl = `http://127.0.0.1:${pagePort}/`;
  const created = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(pageUrl)}`, {method:'PUT'});
  const target = await created.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source: mock});
  await cdp.send('Page.navigate', {url: pageUrl});
  await waitFor(() => cdp.eval('Boolean(window.__flock3d && window.__flock3d.webgl && window.__socks)'), 'page');

  await cdp.eval(`window.__flock3d.debug.connect('ROOMAA')`);
  await waitFor(() => cdp.eval('window.__socks.length===1 && window.__socks[0].readyState===1'), 'socket A');
  await cdp.eval(`window.__socks[0].push({type:'welcome', id:'A', host:true, resumeToken:'token-a-aaaaaaaaaaaaaaaa'})`);
  const afterA = await cdp.eval('window.__flock3d.getState()');
  record('room-a-welcome', afterA.myId==='A' && afterA.host===true && afterA.room==='ROOMAA' && afterA.startDisabled===false, JSON.stringify({id:afterA.myId, host:afterA.host, room:afterA.room}));

  await cdp.eval(`window.__flock3d.debug.connect('ROOMBB')`);
  await waitFor(() => cdp.eval('window.__socks.length===2 && window.__socks[1].readyState===1'), 'socket B');
  await cdp.eval(`window.__socks[1].push({type:'welcome', id:'B', host:false, resumeToken:'token-b-bbbbbbbbbbbbbbbb'})`);
  await cdp.eval(`window.__socks[0].push({type:'welcome', id:'A', host:true, resumeToken:'token-a-late'})`);
  await cdp.eval(`window.__socks[0].push({type:'state', phase:'playing', time:10, winner:null, players:[{id:'A', host:true, role:'cat', x:10, y:10, score:0, alive:true, connected:true}], breads:[]})`);
  await cdp.eval(`window.__socks[0].onerror && window.__socks[0].onerror()`);
  await cdp.eval(`window.__socks[0].close()`);
  const afterStale = await cdp.eval('window.__flock3d.getState()');
  record('stale-room-callbacks-ignored', afterStale.myId==='B' && afterStale.room==='ROOMBB' && afterStale.host===false && afterStale.startDisabled===true && afterStale.mode==='net' && afterStale.phase!=='playing', JSON.stringify({id:afterStale.myId, room:afterStale.room, host:afterStale.host, startDisabled:afterStale.startDisabled, phase:afterStale.phase, mode:afterStale.mode}));

  await cdp.eval(`window.__socks[1].push({type:'state', phase:'lobby', time:90, winner:null, players:[{id:'B', host:true, role:null, x:100, y:100, score:0, alive:true, connected:true}], breads:[]})`);
  const handed = await cdp.eval('window.__flock3d.getState()');
  record('host-handover-enables-start', handed.host===true && handed.startDisabled===false && handed.myId==='B', JSON.stringify({host:handed.host, startDisabled:handed.startDisabled}));
  await cdp.eval(`document.getElementById('start').click()`);
  const started = await cdp.eval(`window.__socks[1].sent.map(s => JSON.parse(s))`);
  record('handover-host-can-start', started.some(m => m.type==='start'), JSON.stringify(started));

  await cdp.eval(`window.__socks[1].push({type:'state', phase:'ended', time:0, winner:'pigeons', players:[{id:'B', host:true, role:'pigeon', x:100, y:100, score:2, alive:false, connected:true}], breads:[]})`);
  const ended = await cdp.eval(`({state: window.__flock3d.getState(), status: document.getElementById('status').textContent, label: document.getElementById('start').textContent})`);
  record('team-win-keeps-individual-caught', ended.state.individualCaught===true && ended.state.teamWon===true && ended.status.includes('鴿子隊勝利') && ended.status.includes('你被抓到了') && ended.label==='重玩' && ended.state.startDisabled===false, JSON.stringify(ended));
  await cdp.eval(`document.getElementById('start').click()`);
  const replay = await cdp.eval(`window.__socks[1].sent.map(s => JSON.parse(s))`);
  record('handover-host-can-restart', replay.some(m => m.type==='restart'), JSON.stringify(replay.filter(m => m.type==='restart' || m.type==='start')));

  await cdp.eval(`window.__socks[1].push({type:'state', phase:'playing', time:40, winner:null, players:[{id:'B', host:true, role:'pigeon', x:120, y:120, score:0, alive:true, connected:true}], breads:[]})`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'d'}))`);
  await cdp.eval(`Object.defineProperty(document, 'hidden', {configurable:true, get: () => true}); document.dispatchEvent(new Event('visibilitychange')); window.__flock3d.debug.sendMove();`);
  const hiddenSend = await cdp.eval(`JSON.parse(window.__socks[1].sent.filter(s => JSON.parse(s).type==='input').pop())`);
  const hiddenState = await cdp.eval('window.__flock3d.getState()');
  record('hidden-sends-zero-and-clears-controls', hiddenSend.dx===0 && hiddenSend.dy===0 && hiddenState.input.stick===false && hiddenState.flying===false, JSON.stringify({hiddenSend, input:hiddenState.input, flying:hiddenState.flying}));

  await cdp.eval(`window.__flock3d.debug.reset()`);
  await cdp.eval(`window.__socks[1].push({type:'welcome', id:'B', host:true})`);
  const solo = await cdp.eval('window.__flock3d.getState()');
  record('stale-callback-ignored-in-solo', solo.mode==='solo' && solo.room==='' && solo.myId==null && solo.host===false, JSON.stringify({mode:solo.mode, room:solo.room, id:solo.myId, host:solo.host}));

  ws.close();
}catch(err){
  record('net-regression-runner', false, String(err && err.stack || err));
}finally{
  chrome.kill('SIGKILL');
  server.close();
}

const failed = results.filter(r => !r.ok);
const log = [
  'Flock 3D multiplayer regression',
  'mock WebSocket in headless Chrome, not a live room and not an independent review',
  ...results.map(r => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`),
  `summary: ${results.length - failed.length}/${results.length} passed`
].join('\n') + '\n';
mkdirSync(join(root, 'tests'), {recursive:true});
writeFileSync(join(root, 'tests', 'net-regression-latest.log'), log);
console.log(log);
process.exit(failed.length ? 1 : 0);
