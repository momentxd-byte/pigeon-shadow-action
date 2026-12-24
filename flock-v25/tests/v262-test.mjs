// Flock V2.6.2 F261-01..04 simulated tests (not human). node v262-test.mjs [baseUrl]
import fs from 'node:fs';import vm from 'node:vm';
const BASE=process.argv[2];let pass=0,fail=0;
const rec=(n,ok,e)=>{ok?pass++:fail++;console.log(`${ok?'PASS':'FAIL'} ${n} — ${e}`)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
if(!BASE){
 globalThis.WebSocketPair=class{constructor(){this[0]={};this[1]=new MockWS();}};
 class MockWS{constructor(){this.sent=[];this.h={}}accept(){}send(m){this.sent.push(JSON.parse(m))}close(c){this.closed=c}
  addEventListener(t,f){(this.h[t]??=[]).push(f)}emit(t,ev){for(const f of this.h[t]||[])f(ev)}}
 // need pair accessible: monkey patch
 let lastPair;globalThis.WebSocketPair=class{constructor(){this[0]={};this[1]=new MockWS();lastPair=this}};
 const OrigResponse=Response;globalThis.Response=class extends OrigResponse{constructor(b,i={}){super(b,{...i,status:i.status===101?200:i.status});this._status=i.status}};
 const {Room}=await import('../worker.js');
 const room=new Room({},{});
 const join=async(resume)=>{await room.fetch(new Request('http://x/ws?room=T'+(resume?'&resume=1':''),{headers:{Upgrade:'websocket'}}));return lastPair[1]};
 const a=await join(false);const b=await join(false);
 const tok=a.sent.find(m=>m.type==='welcome').resumeToken;
 rec('setup welcome+token',!!tok,'2 players joined');
 // F261-01 concurrent replay same token x2
 const r1=await join(true),r2=await join(true);
 r1.emit('message',{data:JSON.stringify({type:'resume',token:tok})});
 r2.emit('message',{data:JSON.stringify({type:'resume',token:tok})});
 await sleep(300);
 const welcomes=[r1,r2].filter(r=>r.sent.some(m=>m.type==='welcome')).length;
 const fails=[r1,r2].filter(r=>r.sent.some(m=>m.type==='resume_failed')).length;
 rec('F261-01 concurrent token replay single welcome',welcomes===1&&fails===1,`welcome=${welcomes} failed=${fails}`);
 // F261-02 nested dx/dy
 const winner=[r1,r2].find(r=>r.sent.some(m=>m.type==='welcome'));
 const p=[...room.players.values()][0];
 let threw=false;
 try{for(const bad of [{dx:{x:1},dy:[1]},{dx:null,dy:'1'},{dx:1e999,dy:NaN},{dx:true,dy:{}}])
   winner.emit('message',{data:JSON.stringify({type:'input',...bad})});}catch(e){threw=true}
 rec('F261-02 nested/abnormal dxdy no throw, finite state',!threw&&Number.isFinite(p.dx)&&Number.isFinite(p.dy),`dx=${p.dx} dy=${p.dy}`);
 winner.emit('message',{data:JSON.stringify({type:'input',dx:0.5,dy:-2})});
 rec('F261-02 valid input clamped',p.dx===0.5&&p.dy===-1,`dx=${p.dx} dy=${p.dy}`);
 // F261-04 unknown type zero broadcast
 const before=[...room.players.values()].map(q=>q.ws?.sent.length||0).join(',');
 winner.emit('message',{data:JSON.stringify({type:'admin_hack',x:1})});
 winner.emit('message',{data:JSON.stringify({type:'unknown'})});
 await sleep(50);
 const after=[...room.players.values()].map(q=>q.ws?.sent.length||0).join(',');
 rec('F261-04 unknown type zero broadcast',before===after,`sent ${before} -> ${after}`);
 // F261-03 UI clear on freshConnect (mock DOM)
 const src=fs.readFileSync(new URL('../worker.js',import.meta.url),'utf8');
 const js=src.match(/<script>([\s\S]*?)<\/script>/)[1];
 const els=new Map(),sockets=[];
 const elem=id=>{if(!els.has(id))els.set(id,{value:'',disabled:false,textContent:'',innerHTML:'',scrollTop:0,addEventListener(){},getContext:()=>new Proxy({},{get:()=>()=>{},set:()=>true})});return els.get(id)};
 class WS{constructor(u){this.url=u;this.readyState=0;sockets.push(this)}send(){}close(){this.readyState=3}}
 const ctx=vm.createContext({document:{getElementById:elem},WebSocket:WS,location:{protocol:'https:',host:'x.test',search:'',origin:'https://x.test',pathname:'/'},history:{replaceState(){}},navigator:{},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},fetch:async()=>({json:async()=>({full:false})}),URLSearchParams,window:{},addEventListener(){},setInterval:()=>0,setTimeout,clearTimeout,console,Math,JSON,Promise});
 vm.runInContext(js,ctx);
 vm.runInContext("connect('ROOMA')",ctx);await sleep(20);
 const sa=sockets[0];sa.readyState=1;sa.onopen();
 sa.onmessage({data:JSON.stringify({type:'welcome',id:'A',host:true,resumeToken:'tA'})});
 sa.onmessage({data:JSON.stringify({type:'state',phase:'lobby',players:[{id:'A',name:'A',color:'#fff',host:true,score:0,alive:true,connected:true}],breads:[],time:90})});
 sa.onmessage({data:JSON.stringify({type:'chat',name:'A',text:'hi'})});
 vm.runInContext("freshConnect('ROOMB')",ctx);
 rec('F261-03 switch clears players/chat/start/copy',elem('players').innerHTML===''&&elem('chat').innerHTML===''&&elem('start').disabled===true&&elem('copy').disabled===true,
   `players='${elem('players').innerHTML}' chat='${elem('chat').innerHTML}' startDisabled=${elem('start').disabled}`);
} else {
 const h=await(await fetch(BASE+'/health')).json();
 rec('online health 2.6.2',h.version==='2.6.2',JSON.stringify(h));
 const page=await(await fetch(BASE+'/')).text();
 rec('online homepage 2.6.2',page.includes('V2.6.2'),'title check');
}
console.log(`\n${pass} PASS / ${fail} FAIL (simulated)`);
console.log('NOT RUN 真人雙裝置/3-4真人/邀請連結真人開啟/手機觸控實機/90秒真實timeout/線上30秒grace到期');
process.exit(fail?1:0);
