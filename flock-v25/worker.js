// 鴿影行動 Flock V2.6.0 — Cloudflare Worker + Durable Objects multiplayer (2-4 players)
// Server-authoritative: random identity (1 cat hunter, rest pigeons), breadcrumbs, win/lose.
// V2.6.0: disconnect/resume with unguessable token (only SHA-256 hash stored server-side),
// 30s grace period restoring same id/role/score/alive/position; host never duplicated.
const W=960,H=540,TIME=90,GOAL=10,VERSION='2.6.0';
const COLORS=['#38bdf8','#f472b6','#a3e635','#fbbf24'];
function rnd(a,b){return a+Math.random()*(b-a)}
function newToken(){const b=new Uint8Array(32);crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
async function hashToken(t){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(t)));
  return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function safeEq(a,b){if(!a||!b||a.length!==b.length)return false;let d=0;
  for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}

export class Room{
  constructor(state,env){this.state=state;this.env=env||{};
    const g=Number(this.env.RESUME_GRACE_MS);
    this.graceMs=Number.isFinite(g)&&g>=500&&g<=120000?g:30000;
    this.players=new Map();this.reset();}
  reset(){this.phase='lobby';this.time=TIME;this.breads=[];this.winner=null;this.lastTick=0;
    clearInterval(this.timer);this.timer=null;
    for(const p of this.players.values()){p.role=null;p.score=0;p.alive=true;p.x=rnd(100,W-100);p.y=rnd(100,H-100);p.dx=0;p.dy=0;}}
  spawnBreads(){this.breads=Array.from({length:GOAL},(_,i)=>({id:i,x:rnd(40,W-40),y:rnd(40,H-40),taken:false}));}
  snapshot(){return{type:'state',phase:this.phase,time:Math.ceil(this.time),winner:this.winner,
    players:[...this.players.values()].map(p=>({id:p.id,name:p.name,color:p.color,role:p.role,
      x:Math.round(p.x),y:Math.round(p.y),score:p.score,alive:p.alive,host:p.host,connected:!!p.connected})),
    breads:this.breads.filter(b=>!b.taken)};}
  broadcast(){const m=JSON.stringify(this.snapshot());
    for(const p of this.players.values()){if(p.connected&&p.ws){try{p.ws.send(m)}catch(e){}}}}
  spawnPoint(){const cat=[...this.players.values()].find(p=>p.role==='cat'&&p.connected);
    let best={x:rnd(100,W-100),y:rnd(100,H-100)},bd=-1;
    for(let i=0;i<12;i++){const c={x:rnd(60,W-60),y:rnd(60,H-60)};
      const d=cat?Math.hypot(c.x-cat.x,c.y-cat.y):1e9;if(d>bd){bd=d;best=c;}}
    return best;}
  ensureHost(){ // exactly one host, and it is a connected player whenever one exists
    const ps=[...this.players.values()];
    const connected=ps.filter(p=>p.connected);
    if(!connected.length)return; // keep flag on disconnected holder; restored on resume
    let host=connected.find(p=>p.host);
    if(!host){host=connected[0];host.host=true;}
    for(const p of ps)if(p!==host)p.host=false;
  }
  start(){
    const connected=[...this.players.values()].filter(p=>p.connected);
    if(connected.length<2||this.phase==='playing')return;
    this.reset();this.phase='playing';this.spawnBreads();
    const catIdx=Math.floor(Math.random()*connected.length);
    connected.forEach((p,i)=>{p.role=i===catIdx?'cat':'pigeon';p.x=120+i*220;p.y=H/2;});
    // disconnected reserved players keep identity; if they resume mid-game they join as pigeon
    this.lastTick=Date.now();
    clearInterval(this.timer);this.timer=setInterval(()=>this.tick(),50);
    this.broadcast();
  }
  end(winner){this.phase='ended';this.winner=winner;clearInterval(this.timer);this.timer=null;this.broadcast();}
  cleanupExpired(){
    const now=Date.now();let changed=false;
    for(const p of [...this.players.values()]){
      if(!p.connected&&p.disconnectedAt&&now-p.disconnectedAt>this.graceMs){
        clearTimeout(p.expireTimer);this.players.delete(p.id);changed=true;}}
    if(!changed)return;
    this.ensureHost();
    if(this.phase==='playing'){
      const ps=[...this.players.values()];
      if(!ps.some(p=>p.role==='cat')){this.end('pigeons');return;}
      if(!ps.some(p=>p.role==='pigeon')){this.end('cat');return;}
    }
    this.broadcast();
  }
  tick(){
    if(this.phase!=='playing')return;
    this.cleanupExpired();
    if(this.phase!=='playing')return;
    const now=Date.now(),dt=Math.min(0.1,(now-this.lastTick)/1000);this.lastTick=now;
    this.time-=dt;
    const ps=[...this.players.values()];
    for(const p of ps){if(p.connected&&!p.role)p.role='pigeon';}
    for(const p of ps){if(!p.alive||!p.connected)continue;const sp=p.role==='cat'?205:190;
      const len=Math.hypot(p.dx,p.dy)||1;const mag=Math.min(1,Math.hypot(p.dx,p.dy));
      p.x=Math.max(20,Math.min(W-20,p.x+p.dx/len*mag*sp*dt));
      p.y=Math.max(20,Math.min(H-20,p.y+p.dy/len*mag*sp*dt));}
    const cat=ps.find(p=>p.role==='cat');
    for(const p of ps){if(p.role!=='pigeon'||!p.alive)continue;
      if(p.connected)for(const b of this.breads){if(!b.taken&&Math.hypot(p.x-b.x,p.y-b.y)<30){b.taken=true;p.score++;}}
      if(cat&&cat.connected&&Math.hypot(p.x-cat.x,p.y-cat.y)<34)p.alive=false;}
    const collected=this.breads.filter(b=>b.taken).length;
    const alivePigeons=ps.filter(p=>p.role==='pigeon'&&p.alive).length;
    if(collected>=GOAL)this.end('pigeons');
    else if(alivePigeons===0&&ps.some(p=>p.role==='pigeon'))this.end('cat');
    else if(this.time<=0)this.end(collected>=GOAL?'pigeons':'cat');
    else this.broadcast();
  }
  async attach(p,server,resumed){
    const oldWs=p.ws;
    p.ws=server;p.connected=true;p.disconnectedAt=null;p.dx=0;p.dy=0;
    clearTimeout(p.expireTimer);
    if(this.phase==='playing'&&!p.role){p.role='pigeon';const sp=this.spawnPoint();p.x=sp.x;p.y=sp.y;}
    this.ensureHost();
    const token=newToken();p.tokenHash=await hashToken(token); // rotate on every attach
    if(oldWs&&oldWs!==server){try{oldWs.close(4002,'superseded')}catch(e){}}
    server.send(JSON.stringify({type:'welcome',id:p.id,host:p.host,role:p.role,phase:this.phase,
      resumed:!!resumed,resumeToken:token,resumeGraceSeconds:Math.round(this.graceMs/1000)}));
    server.addEventListener('message',ev=>{
      if(p.ws!==server)return; // superseded socket cannot act
      let m;try{m=JSON.parse(ev.data)}catch(e){return}
      if(m.type==='name'&&typeof m.name==='string'&&m.name.trim())p.name=m.name.slice(0,12);
      if(m.type==='input'){p.dx=Math.max(-1,Math.min(1,+m.dx||0));p.dy=Math.max(-1,Math.min(1,+m.dy||0));}
      if(m.type==='start'&&p.host)this.start();
      if(m.type==='restart'&&p.host){this.reset();this.broadcast();}
      if(m.type==='leave'){this.removePlayer(p);try{server.close(1000,'left')}catch(e){}return;}
      if(m.type==='chat'&&typeof m.text==='string'){
        const out=JSON.stringify({type:'chat',name:p.name,text:m.text.slice(0,120)});
        for(const q of this.players.values()){if(q.connected&&q.ws){try{q.ws.send(out)}catch(e){}}}}
      if(m.type!=='input')this.broadcast();
    });
    const drop=()=>{if(p.ws!==server)return; // old socket closing must not disconnect the resumed one
      p.connected=false;p.ws=null;p.dx=0;p.dy=0;p.disconnectedAt=Date.now();
      this.ensureHost(); // host passes to a connected player immediately; resuming ex-host does not reclaim it
      clearTimeout(p.expireTimer);
      p.expireTimer=setTimeout(()=>this.cleanupExpired(),this.graceMs+50);
      this.broadcast();};
    server.addEventListener('close',drop);server.addEventListener('error',drop);
    this.broadcast();
  }
  removePlayer(p){
    clearTimeout(p.expireTimer);this.players.delete(p.id);p.connected=false;p.ws=null;
    this.ensureHost();
    if(this.phase==='playing'){
      const ps=[...this.players.values()];
      if(!ps.some(q=>q.role==='cat')){this.end('pigeons');return;}
      if(!ps.some(q=>q.role==='pigeon')){this.end('cat');return;}
    }
    this.broadcast();
  }
  async fetch(req){
    if(req.headers.get('Upgrade')!=='websocket')return new Response('expected websocket',{status:426});
    this.cleanupExpired();
    const url=new URL(req.url);
    const pair=new WebSocketPair();const [client,server]=Object.values(pair);server.accept();
    if(url.searchParams.get('resume')==='1'){
      // Token arrives in first message, never in URL/logs.
      // Return 101 first; the client can only send the token after handshake.
      let settled=false;
      const fail=()=>{if(settled)return;settled=true;
        try{server.send(JSON.stringify({type:'resume_failed',reason:'invalid_or_expired'}));}catch(e){}
        try{server.close(4001,'resume failed')}catch(e){}};
      const to=setTimeout(fail,5000);
      server.addEventListener('message',async ev=>{
        if(settled)return;
        let m;try{m=JSON.parse(ev.data)}catch(e){clearTimeout(to);fail();return}
        if(m.type!=='resume'||typeof m.token!=='string'||m.token.length<20||m.token.length>200){
          clearTimeout(to);fail();return;}
        const h=await hashToken(m.token);
        const p=[...this.players.values()].find(q=>safeEq(q.tokenHash,h));
        if(!p){clearTimeout(to);fail();return;}
        if(!p.connected&&p.disconnectedAt&&Date.now()-p.disconnectedAt>this.graceMs){
          this.cleanupExpired();clearTimeout(to);fail();return;}
        settled=true;clearTimeout(to);
        await this.attach(p,server,true);
      },{once:true});
      return new Response(null,{status:101,webSocket:client});
    }
    if(this.players.size>=4)return new Response('room full (max 4)',{status:403});
    const id=crypto.randomUUID().slice(0,8);
    const midGame=this.phase==='playing';
    const sp=midGame?this.spawnPoint():{x:rnd(100,W-100),y:rnd(100,H-100)};
    const usedColors=new Set([...this.players.values()].map(p=>p.color));
    const color=COLORS.find(c=>!usedColors.has(c))||COLORS[this.players.size%4];
    const p={id,ws:null,name:'玩家'+(this.players.size+1),color,
      role:midGame?'pigeon':null,score:0,alive:true,x:sp.x,y:sp.y,dx:0,dy:0,
      host:false,connected:false,disconnectedAt:null,tokenHash:null,expireTimer:null};
    this.players.set(id,p);
    await this.attach(p,server,false);
    return new Response(null,{status:101,webSocket:client});
  }
}
export default{
  async fetch(req,env){
    const url=new URL(req.url);
    if(url.pathname==='/health')return Response.json({ok:true,version:VERSION,service:'flock-multiplayer',resumeGraceSeconds:30});
    if(url.pathname==='/ws'){
      const room=(url.searchParams.get('room')||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);
      if(!room)return new Response('missing room',{status:400});
      const stub=env.ROOMS.get(env.ROOMS.idFromName(room));
      return stub.fetch(req);
    }
    return new Response(HTML,{headers:{'content-type':'text/html;charset=utf-8'}});
  }
};
const HTML=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<title>鴿影行動 Flock V2.6.0 多人連線版</title>
<style>html,body{overscroll-behavior:none}body{margin:0;font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;text-align:center}
header{padding:10px}h1{margin:4px;font-size:22px}button,input{font-size:16px;padding:12px 16px;min-height:48px;border-radius:10px;border:0;margin:4px;box-sizing:border-box}
button{background:#0284c7;color:#fff;touch-action:manipulation}button:disabled{background:#475569}input{width:130px;text-transform:uppercase}
canvas{width:min(100vw,960px);aspect-ratio:16/9;background:#14532d;border-radius:12px;touch-action:none;-webkit-user-select:none;user-select:none}
#status{padding:6px;min-height:24px}#players{font-size:15px;padding:4px}.small{font-size:13px;color:#94a3b8;padding:8px}
#chat{max-width:640px;margin:auto;text-align:left;font-size:14px;max-height:110px;overflow:auto;padding:6px}</style></head><body>
<header><h1>🕊️ 鴿影行動 Flock V2.6.0 多人連線版</h1>
<div>2～4 人即時對戰：隨機 1 人當貓，其餘當鴿子收集 10 份麵包屑，90 秒決勝負</div></header>
<div><input id="name" maxlength="12" placeholder="你的名字">
<input id="room" maxlength="12" placeholder="房間代碼">
<button id="create">建立房間</button><button id="join">加入房間</button>
<button id="start" disabled>開始遊戲（房主）</button><button id="copy" disabled>複製邀請連結</button></div>
<div id="status">建立或加入房間開始。操作：WASD／方向鍵，手機在畫面上拖曳（虛擬搖桿）移動。斷線 30 秒內自動重連恢復身分。</div>
<div id="players"></div>
<canvas id="cv" width="960" height="540"></canvas>
<div><input id="chatIn" maxlength="120" placeholder="留言給房間玩家" style="width:240px;text-transform:none"><button id="chatBtn">送出</button></div>
<div id="chat"></div>
<div class="small">免費 Cloudflare Worker + Durable Objects｜免安裝，Android／iPhone／電腦瀏覽器皆可｜房間代碼等同鑰匙，只傳給朋友</div>
<script>
const $=id=>document.getElementById(id),cv=$('cv'),ctx=cv.getContext('2d');
let ws=null,myId=null,host=false,state=null,room='',keys={},touch=null;
let intentionalClose=false,resumeFailed=false,reconnectTimer=null,reconnectAttempts=0;
function code(){const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=c[Math.floor(Math.random()*c.length)];return s}
function tokenKey(){return 'flock-resume-'+room}
function connect(r){room=r.toUpperCase();$('room').value=room;
 intentionalClose=false;resumeFailed=false;
 const proto=location.protocol==='https:'?'wss:':'ws:';
 const token=sessionStorage.getItem(tokenKey());
 ws=new WebSocket(proto+'//'+location.host+'/ws?room='+encodeURIComponent(room)+(token?'&resume=1':''));
 ws.onopen=()=>{if(token){$('status').textContent='重連中，恢復身分…';
   ws.send(JSON.stringify({type:'resume',token}));}
  $('copy').disabled=false;history.replaceState(null,'','?room='+room);};
 ws.onmessage=e=>{const m=JSON.parse(e.data);
  if(m.type==='welcome'){myId=m.id;host=m.host;$('start').disabled=!host;reconnectAttempts=0;
   if(m.resumeToken)sessionStorage.setItem(tokenKey(),m.resumeToken);
   ws.send(JSON.stringify({type:'name',name:$('name').value.trim()}));
   $('status').textContent=m.resumed?'✅ 已恢復身分（同一玩家）':'已連線房間 '+room+'，等朋友加入（2～4 人）';}
  if(m.type==='resume_failed'){resumeFailed=true;sessionStorage.removeItem(tokenKey());
   $('status').textContent='原身分已過期，改以新玩家加入…';}
  if(m.type==='state'){state=m;const me=m.players.find(p=>p.id===myId);
   if(me){host=me.host;$('start').disabled=!host;}render();}
  if(m.type==='chat'){$('chat').innerHTML+='<div><b>'+esc(m.name)+'</b>：'+esc(m.text)+'</div>';$('chat').scrollTop=1e6;}};
 ws.onclose=e=>{$('start').disabled=true;
  if(resumeFailed){setTimeout(()=>connect(room),300);return;}
  if(intentionalClose||e.code===4002){$('status').textContent=e.code===4002?'此身分已在另一個分頁接手':'已離開房間';return;}
  if(room&&reconnectAttempts<12){reconnectAttempts++;
   const delay=Math.min(1000*Math.pow(2,reconnectAttempts-1),5000);
   $('status').textContent='連線中斷，'+Math.round(delay/1000)+' 秒後自動重連（第 '+reconnectAttempts+' 次，30 秒內可恢復身分）…';
   clearTimeout(reconnectTimer);reconnectTimer=setTimeout(()=>connect(room),delay);}
  else $('status').textContent='連線中斷，請重新加入房間';};}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function freshConnect(r){intentionalClose=true;clearTimeout(reconnectTimer);reconnectAttempts=0;
 if(ws){try{ws.close()}catch(e){}}setTimeout(()=>connect(r),50);}
$('create').onclick=()=>freshConnect(code());
$('join').onclick=()=>{const r=$('room').value.trim();if(r)freshConnect(r);else $('status').textContent='請輸入房間代碼';};
$('start').onclick=()=>ws&&ws.send(JSON.stringify({type:'start'}));
$('copy').onclick=async()=>{const link=location.origin+location.pathname+'?room='+room;
 try{await navigator.clipboard.writeText(link);$('status').textContent='邀請連結已複製：'+link}catch(e){$('status').textContent=link}};
$('chatBtn').onclick=()=>{if(ws&&$('chatIn').value.trim()){ws.send(JSON.stringify({type:'chat',text:$('chatIn').value.trim()}));$('chatIn').value=''}};
const q=new URLSearchParams(location.search).get('room');
if(q){$('room').value=q.toUpperCase();$('status').textContent='已收到邀請，房間 '+q.toUpperCase()+'，輸入名字後按「加入房間」';}
addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true);
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
cv.addEventListener('pointerdown',e=>{e.preventDefault();cv.setPointerCapture(e.pointerId);
 touch={id:e.pointerId,x:e.clientX,y:e.clientY,cx:e.clientX,cy:e.clientY};});
cv.addEventListener('pointermove',e=>{if(touch&&e.pointerId===touch.id){e.preventDefault();touch.cx=e.clientX;touch.cy=e.clientY;}});
const endTouch=e=>{if(touch&&e.pointerId===touch.id)touch=null;};
cv.addEventListener('pointerup',endTouch);cv.addEventListener('pointercancel',endTouch);
setInterval(()=>{if(!ws||ws.readyState!==1)return;let dx=0,dy=0;
 if(keys['a']||keys['arrowleft'])dx-=1;if(keys['d']||keys['arrowright'])dx+=1;
 if(keys['w']||keys['arrowup'])dy-=1;if(keys['s']||keys['arrowdown'])dy+=1;
 if(touch){const ox=touch.cx-touch.x,oy=touch.cy-touch.y;
  if(Math.hypot(ox,oy)>8){dx=ox/45;dy=oy/45;}}
 const mag=Math.hypot(dx,dy);if(mag>1){dx/=mag;dy/=mag;}
 ws.send(JSON.stringify({type:'input',dx,dy}));},50);
function render(){if(!state)return;
 $('players').innerHTML=state.players.map(p=>'<span style="color:'+p.color+'">● '+esc(p.name)+
  (p.role==='cat'?' 🐱貓':p.role==='pigeon'?' 🕊️鴿子':' ⏳等待下一局')+(p.host?'（房主）':'')+
  ' 麵包屑 '+p.score+(p.alive?'':' 💀被抓')+(p.connected===false?' 📴斷線保留中':'')+'</span>').join('　');
 if(state.phase==='lobby')$('status').textContent='房間 '+room+'：'+state.players.filter(p=>p.connected).length+'/4 人在線'+(host?'，滿 2 人即可按開始':'，等房主開始');
 if(state.phase==='playing')$('status').textContent='⏱ '+state.time+' 秒｜麵包屑 '+(10-state.breads.length)+'/10';
 if(state.phase==='ended')$('status').textContent=state.winner==='pigeons'?'🏆 鴿子隊勝利！收集滿 10 份麵包屑':'🏆 貓勝利！鴿子被抓光或時間到未收集滿';
 ctx.fillStyle='#14532d';ctx.fillRect(0,0,960,540);
 ctx.fillStyle='#166534';for(let i=0;i<12;i++)ctx.fillRect(i*80,0,40,540);
 ctx.font='28px serif';for(const b of state.breads)ctx.fillText('🍞',b.x-14,b.y+10);
 for(const p of state.players){ctx.globalAlpha=!p.alive?.35:(p.connected===false?.55:1);
  ctx.beginPath();ctx.arc(p.x,p.y,24,0,7);ctx.fillStyle=p.color;ctx.fill();
  ctx.font='30px serif';ctx.fillText(p.role==='cat'?'🐱':'🕊️',p.x-16,p.y+11);
  ctx.globalAlpha=1;ctx.font='15px sans-serif';ctx.fillStyle='#fff';ctx.textAlign='center';
  ctx.fillText(p.name+(p.id===myId?'（你）':''),p.x,p.y-32);ctx.textAlign='left';}
 if(touch){const r=cv.getBoundingClientRect(),sx=960/r.width,sy=540/r.height;
  const bx=(touch.x-r.left)*sx,by=(touch.y-r.top)*sy;
  let kx=(touch.cx-r.left)*sx,ky=(touch.cy-r.top)*sy;
  const d=Math.hypot(kx-bx,ky-by);if(d>60){kx=bx+(kx-bx)/d*60;ky=by+(ky-by)/d*60;}
  ctx.globalAlpha=.35;ctx.beginPath();ctx.arc(bx,by,55,0,7);ctx.fillStyle='#fff';ctx.fill();
  ctx.globalAlpha=.8;ctx.beginPath();ctx.arc(kx,ky,26,0,7);ctx.fill();ctx.globalAlpha=1;}}
render();
window.__flock={version:'2.6.0',getState:()=>state};
</script></body></html>`;
