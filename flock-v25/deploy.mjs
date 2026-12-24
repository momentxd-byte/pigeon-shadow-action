#!/usr/bin/env node
// Guarded deploy: flock-multiplayer only; karina-line modified_on must stay unchanged.
import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';import {fileURLToPath} from 'node:url';
const HERE=dirname(fileURLToPath(import.meta.url)),TARGET='flock-multiplayer';
const toml=readFileSync(join(HERE,'wrangler.toml'),'utf8');
if(!/^name\s*=\s*"flock-multiplayer"/m.test(toml)){console.error('target mismatch');process.exit(1)}
const code=readFileSync(join(HERE,'worker.js'),'utf8');
function cf(js){const out=execFileSync('/opt/hatch/bin/cloudflare',['execute','--arguments-json',JSON.stringify({code:js})],{encoding:'utf8',maxBuffer:16*1024*1024});
 const p=JSON.parse(out);return JSON.parse(p.content[0].text)}
const pre=cf(`async()=>{const s=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/workers/scripts\`});
 const by=Object.fromEntries((s.result||[]).map(x=>[x.id,x.modified_on]));
 const st=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/workers/scripts/${TARGET}/settings\`});
 return{target:by["${TARGET}"]||null,karinaLine:by["karina-line"]||null,compat:st.result?.compatibility_date||"2026-01-01",
 bindings:(st.result?.bindings||[]).map(b=>b.name)}}`);
console.log('pre',JSON.stringify(pre));
if(!pre.target||!pre.karinaLine)process.exit(1);
const b64=Buffer.from(code,'utf8').toString('base64');
const up=cf(`async()=>{const bytes=Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0));
 const metadata={main_module:"worker.js",compatibility_date:${JSON.stringify(pre.compat)},
 bindings:${JSON.stringify(pre.bindings)}.map(name=>({name,type:"inherit"}))};
 const form=new FormData();form.append("metadata",new Blob([JSON.stringify(metadata)],{type:"application/json"}));
 form.append("worker.js",new Blob([bytes],{type:"application/javascript+module"}),"worker.js");
 const res=await cloudflare.request({method:"PUT",path:\`/accounts/\${accountId}/workers/scripts/${TARGET}\`,query:{bindings_inherit:"strict"},body:form});
 return{success:res.success,modified_on:res.result?.modified_on||null}}`);
console.log('upload',JSON.stringify(up));if(!up.success)process.exit(1);
let health=null;for(let i=0;i<10;i++){try{health=await(await fetch('https://flock-multiplayer.momentxd.workers.dev/health')).json()}catch{}
 if(health?.version==='2.6.2')break;await new Promise(r=>setTimeout(r,2000))}
console.log('health',JSON.stringify(health));
const post=cf(`async()=>{const s=await cloudflare.request({method:"GET",path:\`/accounts/\${accountId}/workers/scripts\`});
 const by=Object.fromEntries((s.result||[]).map(x=>[x.id,x.modified_on]));
 return{target:by["${TARGET}"],karinaLine:by["karina-line"]}}`);
console.log('post',JSON.stringify(post));
if(health?.version!=='2.6.2'||post.karinaLine!==pre.karinaLine){console.error('VERIFY FAIL');process.exit(1)}
console.log('DEPLOY OK karina-line unchanged');
