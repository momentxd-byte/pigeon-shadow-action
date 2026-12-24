import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(root, 'index.html'));
const results = [];
const chromePort = 9223;
const pagePort = 8766;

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
    try{
      const value = await fn();
      if(value) return value;
    }catch{}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('timeout ' + label);
}

class Cdp{
  constructor(ws){
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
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
    if(result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'evaluate failed');
    return result.result.value;
  }
}

async function openPage(url, width, height){
  const created = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(url)}`, {method:'PUT'});
  const target = await created.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor:1, mobile: width < 500
  });
  await cdp.send('Page.navigate', {url});
  await waitFor(() => cdp.eval('Boolean(window.__flock3d && window.__flock3d.webgl)'), 'webgl');
  return {cdp, ws, target};
}

async function pointer(cdp, selector, type, x, y, pointerId=1){
  await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, {
      pointerId:${pointerId}, clientX:${x}, clientY:${y}, bubbles:true, cancelable:true, pointerType:'touch', isPrimary:${pointerId===1}
    }));
  })()`);
}

const server = await serve();
const chrome = spawn('google-chrome', [
  '--headless=new',
  '--disable-gpu=false',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  `--remote-debugging-port=${chromePort}`,
  '--user-data-dir=/tmp/flock-3d-chrome',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], {stdio:'ignore'});

try{
  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${chromePort}/json/version`);
    return res.ok;
  }, 'chrome');

  const pageUrl = `http://127.0.0.1:${pagePort}/`;
  const mobile = await openPage(pageUrl, 390, 844);
  const {cdp} = mobile;

  const layout = await cdp.eval(`(() => {
    const fly = document.getElementById('fly').getBoundingClientRect();
    const peck = document.getElementById('peck').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      flyH: fly.height, peckH: peck.height,
      width: innerWidth, height: innerHeight,
      webgl: window.__flock3d.webgl
    };
  })()`);
  record('mobile-390-layout', !layout.overflow && layout.flyH >= 48 && layout.peckH >= 48 && layout.webgl, JSON.stringify(layout));

  await cdp.eval('window.__flock3d.debug.setManual(true)');

  const stickBox = await cdp.eval(`(() => { const r = document.getElementById('stick').getBoundingClientRect(); return {x:r.left+60, y:r.top+60, right:r.left+100, cy:r.top+60}; })()`);
  await pointer(cdp, '#stick', 'pointerdown', stickBox.right, stickBox.cy, 7);
  await cdp.eval('window.__flock3d.debug.step(0.2)');
  const moved = await cdp.eval('window.__flock3d.getState()');
  record('joystick-moves', Math.hypot(moved.x, moved.z-4) > 0.15 && moved.input.stick, JSON.stringify({x:moved.x, z:moved.z, stick:moved.input.stick}));
  await pointer(cdp, '#stick', 'pointercancel', stickBox.right, stickBox.cy, 7);
  const afterCancel = await cdp.eval('window.__flock3d.getState()');
  record('joystick-pointercancel-clears', !afterCancel.input.stick && afterCancel.input.stickX===0 && afterCancel.input.stickY===0, JSON.stringify(afterCancel.input));

  const flyBox = await cdp.eval(`(() => { const r = document.getElementById('fly').getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2}; })()`);
  await pointer(cdp, '#fly', 'pointerdown', flyBox.x, flyBox.y, 3);
  const flying = await cdp.eval('window.__flock3d.getState()');
  await cdp.eval(`document.getElementById('fly').dispatchEvent(new PointerEvent('lostpointercapture', {pointerId:3, bubbles:true}))`);
  const flyCleared = await cdp.eval('window.__flock3d.getState()');
  record('fly-capture-and-lost-capture', flying.flying && flying.input.fly && !flyCleared.flying && !flyCleared.input.fly, JSON.stringify({flying:flying.flying, cleared:flyCleared.flying}));

  await pointer(cdp, '#cv', 'pointerdown', 280, 360, 11);
  await pointer(cdp, '#cv', 'pointermove', 330, 360, 11);
  const looked = await cdp.eval('window.__flock3d.getState()');
  await cdp.eval(`window.dispatchEvent(new Event('blur'))`);
  const blurred = await cdp.eval('window.__flock3d.getState()');
  record('look-then-blur-clears', looked.input.look && Math.abs(looked.camYaw - 0.4) > 0.01 && !blurred.input.look && !blurred.flying, JSON.stringify({yaw:looked.camYaw, look:blurred.input.look}));

  await pointer(cdp, '#cv', 'pointerdown', 240, 300, 21);
  await pointer(cdp, '#cv', 'pointerdown', 300, 300, 22);
  const beforePinch = await cdp.eval('window.__flock3d.getState()');
  await pointer(cdp, '#cv', 'pointermove', 220, 340, 21);
  await pointer(cdp, '#cv', 'pointermove', 330, 340, 22);
  const pinched = await cdp.eval('window.__flock3d.getState()');
  record('pinch-zooms-without-rotate', pinched.input.pinching && Math.abs(pinched.camYaw - beforePinch.camYaw) < 1e-6 && Math.abs(pinched.camDist - beforePinch.camDist) > 0.05, JSON.stringify({yaw0:beforePinch.camYaw, yaw1:pinched.camYaw, dist0:beforePinch.camDist, dist1:pinched.camDist, pinching:pinched.input.pinching}));
  await pointer(cdp, '#cv', 'pointerup', 220, 340, 21);
  await pointer(cdp, '#cv', 'pointerup', 330, 340, 22);
  await cdp.eval(`document.dispatchEvent(new Event('visibilitychange'))`);
  // visibility handler only clears when hidden; force hidden path through clearControls
  await cdp.eval('window.__flock3d.debug.clearControls()');

  await cdp.eval(`(() => {
    const api = window.__flock3d;
    api.debug.reset();
    api.debug.setManual(true);
    api.debug.set({x:0, z:0, y:0, flying:false, catX:0, catZ:0, score:0, caught:false, won:false, peck:0});
    api.debug.setBread(0, {x:0, z:0, taken:false});
    api.debug.peck();
    api.debug.step(0.016);
  })()`);
  const overlap = await cdp.eval('window.__flock3d.getState()');
  record('dist-zero-catches', overlap.caught && !overlap.won && overlap.score===0, JSON.stringify(overlap));

  await cdp.eval(`(() => {
    const api = window.__flock3d;
    api.debug.set({caught:true, won:false, score:3, peck:0.3, x:1, z:1, y:0});
    api.debug.setBread(1, {x:1, z:1, taken:false});
    api.debug.peck();
    api.debug.step(0.05);
  })()`);
  const afterCatch = await cdp.eval('window.__flock3d.getState()');
  record('caught-stops-scoring', afterCatch.caught && !afterCatch.won && afterCatch.score===3 && afterCatch.breads===10, JSON.stringify({score:afterCatch.score, breads:afterCatch.breads, caught:afterCatch.caught, won:afterCatch.won}));

  await cdp.eval(`(() => {
    const api = window.__flock3d;
    api.debug.reset();
    api.debug.setManual(true);
    api.debug.set({score:9, x:2, z:2, y:0, flying:false, catX:12, catZ:12, caught:false, won:false});
    api.debug.setBread(0, {x:2, z:2, taken:false});
    for(let i=1;i<10;i++) api.debug.setBread(i, {taken:true});
    api.debug.peck();
    api.debug.step(0.016);
  })()`);
  const won = await cdp.eval('window.__flock3d.getState()');
  await cdp.eval(`(() => {
    const api = window.__flock3d;
    api.debug.setBread(0, {x:2, z:2, taken:false});
    api.debug.set({score:10, won:true, caught:false, peck:0.3, catX:2, catZ:2, flying:false, y:0});
    api.debug.peck();
    api.debug.step(0.05);
  })()`);
  const afterWin = await cdp.eval('window.__flock3d.getState()');
  record('win-exclusive-and-stops-scoring', won.won && !won.caught && won.score===10 && afterWin.won && !afterWin.caught && afterWin.score===10, JSON.stringify({won, afterWin:{score:afterWin.score, caught:afterWin.caught, won:afterWin.won, breads:afterWin.breads}}));

  await cdp.eval(`(() => {
    const api = window.__flock3d;
    api.debug.reset();
    api.debug.setManual(true);
    api.debug.set({score:9, x:0, z:0, y:0, flying:false, catX:0, catZ:0, caught:false, won:false});
    api.debug.setBread(0, {x:0, z:0, taken:false});
    api.debug.peck();
    api.debug.step(0.016);
  })()`);
  const both = await cdp.eval('window.__flock3d.getState()');
  record('catch-and-win-cannot-both-hold', both.caught !== both.won && (both.caught || both.won), JSON.stringify({caught:both.caught, won:both.won, score:both.score}));

  const desktop = await openPage(pageUrl, 1280, 800);
  await desktop.cdp.eval('window.__flock3d.debug.setManual(true)');
  await desktop.cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'d'}))`);
  await desktop.cdp.eval('window.__flock3d.debug.step(0.25)');
  const keyMove = await desktop.cdp.eval('window.__flock3d.getState()');
  record('desktop-keyboard-move', Math.hypot(keyMove.x, keyMove.z-4) > 0.2, JSON.stringify({x:keyMove.x, z:keyMove.z}));
  desktop.ws.close();
  mobile.ws.close();
}catch(err){
  record('regression-runner', false, String(err && err.stack || err));
}finally{
  chrome.kill('SIGKILL');
  server.close();
}

const failed = results.filter(r => !r.ok);
const outDir = join(root, 'tests');
mkdirSync(outDir, {recursive:true});
const log = [
  'Flock 3D regression',
  'viewport: Chrome headless 390x844 and 1280x800',
  'note: author simulation, not a real phone and not an independent review',
  ...results.map(r => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`),
  `summary: ${results.length - failed.length}/${results.length} passed`
].join('\n') + '\n';
writeFileSync(join(outDir, 'regression-latest.log'), log);
console.log(log);
process.exit(failed.length ? 1 : 0);
