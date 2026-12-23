// 鴿影行動 Flock V2.5 — Cloudflare Worker + Durable Objects multiplayer (2-4 players)
// Server-authoritative: random identity (1 cat hunter, rest pigeons), breadcrumbs, win/lose.
const W=960,H=540,TIME=90,GOAL=10;
const COLORS=['#38bdf8','#f472b6','#a3e635','#fbbf24'];
function rnd(a,b){return a+Math.random()*(b-a)}
export class Room{
  constructor(state,env){this.state=state;this.players=new Map();this.reset();}
  reset(){this.phase='lobby';this.time=TIME;this.breads=[];this.winner=null;this.lastTick=0;this.timer=null;
    for(const p of this.players.values()){p.role=null;p.score=0;p.alive=true;p.x=rnd(100,W-100);p.y=rnd(100,H-100);p.dx=0;p.dy=0;}}
  spawnBreads(){this.breads=Array.from({length:GOAL},(_,i)=>({id:i,x:rnd(40,W-40),y:rnd(40,H-40),taken:false}));}
  snapshot(){return{type:'state',phase:this.phase,time:Math.ceil(this.time),winner:this.winner,
    players:[...this.players.values()].map(p=>({id:p.id,name:p.name,color:p.color,role:p.role,x:Math.round(p.x),y:Math.round(p.y),score:p.score,alive:p.alive,host:p.host})),
    breads:this.breads.filter(b=>!b.taken)};}
  broadcast(){const m=JSON.stringify(this.snapshot());for(const p of this.players.values()){try{p.ws.send(m)}catch(e){}}}
  spawnPoint(){ // farthest of random candidates from the cat, so mid-game joiners don't spawn on top of it
    const cat=[...this.players.values()].find(p=>p.role==='cat');
    let best={x:rnd(100,W-100),y:rnd(100,H-100)},bd=-1;
    for(let i=0;i<12;i++){const c={x:rnd(60,W-60),y:rnd(60,H-60)};
      const d=cat?Math.hypot(c.x-cat.x,c.y-cat.y):1e9;if(d>bd){bd=d;best=c;}}
    return best;}
  start(){
    const ps=[...this.players.values()];if(ps.length<2||this.phase==='playing')return;
    this.reset();this.phase='playing';this.spawnBreads();
    const catIdx=Math.floor(Math.random()*ps.length);
    ps.forEach((p,i)=>{p.role=i===catIdx?'cat':'pigeon';p.x=120+i*220;p.y=H/2;});
    this.lastTick=Date.now();
    clearInterval(this.timer);this.timer=setInterval(()=>this.tick(),50);
    this.broadcast();
  }
  end(winner){this.phase='ended';this.winner=winner;clearInterval(this.timer);this.broadcast();}
  tick(){
    if(this.phase!=='playing')return;
    const now=Date.now(),dt=Math.min(0.1,(now-this.lastTick)/1000);this.lastTick=now;
    this.time-=dt;
    const ps=[...this.players.values()];
    for(const p of ps){if(!p.role)p.role='pigeon';} // defensive: mid-game joiners are pigeons, never role=null
    for(const p of ps){if(!p.alive)continue;const sp=p.role==='cat'?205:190;
      const len=Math.hypot(p.dx,p.dy)||1;const mag=Math.min(1,Math.hypot(p.dx,p.dy));
      p.x=Math.max(20,Math.min(W-20,p.x+p.dx/len*mag*sp*dt));
      p.y=Math.max(20,Math.min(H-20,p.y+p.dy/len*mag*sp*dt));}
    const cat=ps.find(p=>p.role==='cat');
    for(const p of ps){if(p.role!=='pigeon'||!p.alive)continue;
      for(const b of this.breads){if(!b.taken&&Math.hypot(p.x-b.x,p.y-b.y)<30){b.taken=true;p.score++;}}
      if(cat&&Math.hypot(p.x-cat.x,p.y-cat.y)<34)p.alive=false;}
    const collected=this.breads.filter(b=>b.taken).length;
    const alivePigeons=ps.filter(p=>p.role==='pigeon'&&p.alive).length;
    if(collected>=GOAL)this.end('pigeons');
    else if(alivePigeons===0)this.end('cat');
    else if(this.time<=0)this.end(collected>=GOAL?'pigeons':'cat');
    else this.broadcast();
  }
  async fetch(req){
    if(req.headers.get('Upgrade')!=='websocket')return new Response('expected websocket',{status:426});
    if(this.players.size>=4)return new Response('room full (max 4)',{status:403});
    const pair=new WebSocketPair();const [client,server]=Object.values(pair);server.accept();
    const id=crypto.randomUUID().slice(0,8);
    const midGame=this.phase==='playing';
    const sp=midGame?this.spawnPoint():{x:rnd(100,W-100),y:rnd(100,H-100)};
    const p={id,ws:server,name:'玩家'+(this.players.size+1),color:COLORS[this.players.size%4],
      role:midGame?'pigeon':null,score:0,alive:true,x:sp.x,y:sp.y,dx:0,dy:0,host:this.players.size===0};
    this.players.set(id,p);
    server.send(JSON.stringify({type:'welcome',id,host:p.host,role:p.role,phase:this.phase}));
    this.broadcast();
    server.addEventListener('message',ev=>{
      let m;try{m=JSON.parse(ev.data)}catch(e){return}
      if(m.type==='name'&&typeof m.name==='string')p.name=m.name.slice(0,12)||p.name;
      if(m.type==='input'){p.dx=Math.max(-1,Math.min(1,+m.dx||0));p.dy=Math.max(-1,Math.min(1,+m.dy||0));}
      if(m.type==='start'&&p.host)this.start();
      if(m.type==='restart'&&p.host){this.reset();this.broadcast();}
      if(m.type==='chat'&&typeof m.text==='string'){
        const out=JSON.stringify({type:'chat',name:p.name,text:m.text.slice(0,120)});
        for(const q of this.players.values()){try{q.ws.send(out)}catch(e){}}}
      if(m.type!=='input')this.broadcast();
    });
    const leave=()=>{this.players.delete(id);
      if(p.host){const n=this.players.values().next().value;if(n)n.host=true;}
      if(this.players.size<2&&this.phase==='playing')this.end('cat');
      this.broadcast();};
    server.addEventListener('close',leave);server.addEventListener('error',leave);
    return new Response(null,{status:101,webSocket:client});
  }
}
export default{
  async fetch(req,env){
    const url=new URL(req.url);
    if(url.pathname==='/health')return Response.json({ok:true,version:'2.5.1',service:'flock-multiplayer'});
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
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>鴿影行動 Flock V2.5.1 多人連線版</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;text-align:center}
header{padding:10px}h1{margin:4px;font-size:22px}button,input{font-size:16px;padding:10px 14px;border-radius:10px;border:0;margin:4px}
button{background:#0284c7;color:#fff}button:disabled{background:#475569}input{width:130px;text-transform:uppercase}
canvas{width:min(100vw,960px);aspect-ratio:16/9;background:#14532d;border-radius:12px;touch-action:none}
#status{padding:6px;min-height:24px}#players{font-size:15px;padding:4px}.small{font-size:13px;color:#94a3b8;padding:8px}
#chat{max-width:640px;margin:auto;text-align:left;font-size:14px;max-height:110px;overflow:auto;padding:6px}</style></head><body>
<header><h1>🕊️ 鴿影行動 Flock V2.5.1 多人連線版</h1>
<div>2～4 人即時對戰：隨機 1 人當貓，其餘當鴿子收集 10 份麵包屑，90 秒決勝負</div></header>
<div><input id="name" maxlength="12" placeholder="你的名字">
<input id="room" maxlength="12" placeholder="房間代碼">
<button id="create">建立房間</button><button id="join">加入房間</button>
<button id="start" disabled>開始遊戲（房主）</button><button id="copy" disabled>複製邀請連結</button></div>
<div id="status">建立或加入房間開始。操作：WASD／方向鍵，手機拖曳畫面移動。</div>
<div id="players"></div>
<canvas id="cv" width="960" height="540"></canvas>
<div><input id="chatIn" maxlength="120" placeholder="留言給房間玩家" style="width:240px;text-transform:none"><button id="chatBtn">送出</button></div>
<div id="chat"></div>
<div class="small">免費 Cloudflare Worker + Durable Objects｜免安裝，Android／iPhone／電腦瀏覽器皆可｜房間代碼等同鑰匙，只傳給朋友</div>
<script>
const $=id=>document.getElementById(id),cv=$('cv'),ctx=cv.getContext('2d');
let ws=null,myId=null,host=false,state=null,room='',keys={},touch=null;
function code(){const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=c[Math.floor(Math.random()*c.length)];return s}
function connect(r){room=r.toUpperCase();$('room').value=room;
 const proto=location.protocol==='https:'?'wss:':'ws:';
 ws=new WebSocket(proto+'//'+location.host+'/ws?room='+encodeURIComponent(room));
 ws.onopen=()=>{$('status').textContent='已連線房間 '+room+'，等朋友加入（2～4 人）';
  ws.send(JSON.stringify({type:'name',name:$('name').value.trim()}));$('copy').disabled=false;
  history.replaceState(null,'','?room='+room);};
 ws.onmessage=e=>{const m=JSON.parse(e.data);
  if(m.type==='welcome'){myId=m.id;host=m.host;$('start').disabled=!host;}
  if(m.type==='state'){state=m;render();}
  if(m.type==='chat'){$('chat').innerHTML+='<div><b>'+esc(m.name)+'</b>：'+esc(m.text)+'</div>';$('chat').scrollTop=1e6;}};
 ws.onclose=()=>{$('status').textContent='連線中斷，請重新加入房間';$('start').disabled=true;};}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
$('create').onclick=()=>connect(code());
$('join').onclick=()=>{const r=$('room').value.trim();if(r)connect(r);else $('status').textContent='請輸入房間代碼';};
$('start').onclick=()=>ws&&ws.send(JSON.stringify({type:'start'}));
$('copy').onclick=async()=>{const link=location.origin+location.pathname+'?room='+room;
 try{await navigator.clipboard.writeText(link);$('status').textContent='邀請連結已複製：'+link}catch(e){$('status').textContent=link}};
$('chatBtn').onclick=()=>{if(ws&&$('chatIn').value.trim()){ws.send(JSON.stringify({type:'chat',text:$('chatIn').value.trim()}));$('chatIn').value=''}};
const q=new URLSearchParams(location.search).get('room');
if(q){$('room').value=q.toUpperCase();$('status').textContent='已收到邀請，房間 '+q.toUpperCase()+'，輸入名字後按「加入房間」';}
addEventListener('keydown',e=>keys[e.key.toLowerCase()]=true);
addEventListener('keyup',e=>keys[e.key.toLowerCase()]=false);
cv.addEventListener('pointerdown',e=>touch={x:e.clientX,y:e.clientY});
cv.addEventListener('pointermove',e=>{if(touch)touch.cx=e.clientX,touch.cy=e.clientY});
addEventListener('pointerup',()=>touch=null);
setInterval(()=>{if(!ws||ws.readyState!==1)return;let dx=0,dy=0;
 if(keys['a']||keys['arrowleft'])dx-=1;if(keys['d']||keys['arrowright'])dx+=1;
 if(keys['w']||keys['arrowup'])dy-=1;if(keys['s']||keys['arrowdown'])dy+=1;
 if(touch&&touch.cx!==undefined){dx=(touch.cx-touch.x)/50;dy=(touch.cy-touch.y)/50;}
 ws.send(JSON.stringify({type:'input',dx,dy}));},50);
function render(){if(!state)return;
 $('players').innerHTML=state.players.map(p=>'<span style="color:'+p.color+'">● '+esc(p.name)+
  (p.role==='cat'?' 🐱貓':p.role==='pigeon'?' 🕊️鴿子':' ⏳等待下一局')+(p.host?'（房主）':'')+
  ' 麵包屑 '+p.score+(p.alive?'':' 💀被抓')+'</span>').join('　');
 if(state.phase==='lobby')$('status').textContent='房間 '+room+'：'+state.players.length+'/4 人'+(host?'，滿 2 人即可按開始':'，等房主開始');
 if(state.phase==='playing')$('status').textContent='⏱ '+state.time+' 秒｜麵包屑 '+(10-state.breads.length)+'/10';
 if(state.phase==='ended')$('status').textContent=state.winner==='pigeons'?'🏆 鴿子隊勝利！收集滿 10 份麵包屑':'🏆 貓勝利！鴿子被抓光或時間到未收集滿';
 ctx.fillStyle='#14532d';ctx.fillRect(0,0,960,540);
 ctx.fillStyle='#166534';for(let i=0;i<12;i++)ctx.fillRect(i*80,0,40,540);
 ctx.font='28px serif';for(const b of state.breads)ctx.fillText('🍞',b.x-14,b.y+10);
 for(const p of state.players){ctx.globalAlpha=p.alive?1:.35;
  ctx.beginPath();ctx.arc(p.x,p.y,24,0,7);ctx.fillStyle=p.color;ctx.fill();
  ctx.font='30px serif';ctx.fillText(p.role==='cat'?'🐱':'🕊️',p.x-16,p.y+11);
  ctx.globalAlpha=1;ctx.font='15px sans-serif';ctx.fillStyle='#fff';ctx.textAlign='center';
  ctx.fillText(p.name+(p.id===myId?'（你）':''),p.x,p.y-32);ctx.textAlign='left';}}
render();
window.__flock={version:'2.5.1',getState:()=>state};
</script></body></html>`;
