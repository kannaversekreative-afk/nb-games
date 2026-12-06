// Drain-mode tests. Spawns its own servers (ports 8801-8803).
//  A) graceful: POST /admin/drain mid-match -> new joins refused, lobby list hidden, match plays to the end, process exits 0, rejoin works during drain
//  B) forced: DRAIN_TIMEOUT hit with a live match -> clients get end{reason:'update'} and the process exits 0
//  C) SIGTERM with a live match (SIGTERM_DRAIN_TIMEOUT) -> same as B; SIGTERM when idle exits at once
const {spawn}=require('child_process'); const path=require('path'); const {SimClient}=require('./simclient');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const SIM=require('../simhost').SIM_VERSION;
let s=5; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
const results={}; let failed=false; const check=(name,ok,info)=>{ results[name]=ok?'PASS':'FAIL'+(info?' '+JSON.stringify(info):''); if(!ok) failed=true; console.log((ok?'PASS ':'FAIL ')+name+(ok||!info?'':' '+JSON.stringify(info))); };
function boot(port,env){ const p=spawn('node',['server.js'],{cwd:path.join(__dirname,'..'),env:Object.assign({},process.env,{PORT:port,ADMIN_TOKEN:'tok',LOBBY_SECS:20,ALLOW_SHORT:1},env),stdio:['ignore','pipe','pipe']}); p.out=''; p.stdout.on('data',d=>p.out+=d); p.stderr.on('data',d=>p.out+=d);
  p.exited=new Promise(r=>p.on('exit',(c,sig)=>r({code:c,sig}))); return p; }
const http=async(port,p,method,tok)=>{ const r=await fetch(`http://127.0.0.1:${port}${p}`,{method:method||'GET',headers:tok?{'X-Admin-Token':tok}:{}}); return {status:r.status,body:await r.json().catch(()=>null)}; };
async function match(port,n,dur){ const url='ws://127.0.0.1:'+port; const cs=[]; for(let i=0;i<n;i++){ const c=new SimClient(url,'D'+i,{sim:SIM}); await c.connect(); cs.push(c); }
  cs[0].send({t:'create',map:'med',mode:'ffa',duration:dur||120,diff:'normal'});
  for(let w=0;w<40&&!cs[0].lobby;w++) await sleep(250);
  if(!cs[0].lobby) throw new Error('lobby create failed on port '+port+': '+JSON.stringify(cs[0].errors||'no lobby after 10s'));
  const code=cs[0].lobby.code; for(const c of cs.slice(1)) c.send({t:'join',code}); await sleep(300); cs[0].send({t:'start'});
  for(let w=0;w<40&&!cs[0].G;w++) await sleep(250);
  if(!cs[0].G) throw new Error('match start failed on port '+port);
  return cs; }
const play=async(cs,ms)=>{ const t0=Date.now(); while(Date.now()-t0<ms){ for(const c of cs) if(!c.closed&&rng()<0.4) c.randomAction(rng); await sleep(250); } };
(async()=>{
  // ---- A: graceful drain
  const A=boot(8801,{}); await sleep(1200); const csA=await match(8801,2,120); await play(csA,5000);
  check('A stats needs token',(await http(8801,'/stats')).status===401);
  check('A drain needs token',(await http(8801,'/admin/drain','POST')).status===401&&(await http(8801,'/admin/drain','POST','bad')).status===401);
  check('A drain needs POST',(await http(8801,'/admin/drain','GET','tok')).status===405);
  const d=await http(8801,'/admin/drain','POST','tok'); check('A drain accepted',d.status===200&&d.body.draining&&d.body.matchesLeft===1,d);
  await sleep(500);
  check('A running clients told draining',csA.every(c=>c.drainMsg&&c.drainMsg.t==='draining'));
  const late=new SimClient('ws://127.0.0.1:8801','Late',{sim:SIM}); await late.connect();
  check('A new client sees draining + empty lobby list',late.welcome.draining===true&&late.welcome.lobbies.length===0,late.welcome);
  late.send({t:'create',map:'med',mode:'ffa',duration:120,diff:'normal'}); late.send({t:'join',kind:'public'}); await sleep(400);
  check('A create/join refused with friendly error',(late.errors||[]).filter(e=>e.code==='draining').length===2,late.errors);
  check('A health reports draining',(await http(8801,'/health')).body.draining===true);
  const st=(await http(8801,'/stats','GET','tok')).body; check('A stats draining + match still running',st.draining&&st.drain.matchesLeft===1&&st.matches.length===1&&st.matches[0].tick>0,st.drain);
  // rejoin during drain still works
  const tick0=csA[1].G.tick; csA[1].ws.terminate(); await sleep(1500);
  const back=new SimClient('ws://127.0.0.1:8801','D1',{sim:SIM}); back.token=csA[1].token; await back.connect(); await sleep(600); csA[1]=back;
  check('A rejoin during drain catches up',back.caughtUp>=tick0&&back.G&&back.G.tick>=tick0);
  const t0=Date.now(); let exited=null; A.exited.then(r=>exited=r);
  while(!exited&&Date.now()-t0<200000){ await play(csA,1000); }
  let mism=0,chk=0; for(const [n,h] of csA[0].hashes) if(csA[1].hashes.has(n)){ chk++; if(csA[1].hashes.get(n)!==h) mism++; }
  check('A match ran to the end, process exited 0 on its own',exited&&exited.code===0&&/no matches left|no match/.test(A.out)&&csA[0].G.over,{exited,over:csA[0].G&&csA[0].G.over});
  check('A hashes matched during drain',chk>0&&mism===0&&!csA.some(c=>c.desyncs),{chk,mism});
  for(const c of csA.concat([late])) try{ c.ws.close(); }catch(e){}
  // ---- B: forced by DRAIN_TIMEOUT
  const B=boot(8802,{DRAIN_TIMEOUT:4}); await sleep(1200); const csB=await match(8802,2,120); await play(csB,3000);
  await http(8802,'/admin/drain','POST','tok'); const tb=Date.now(); const rb=await Promise.race([B.exited,sleep(15000).then(()=>null)]);
  check('B forced exit 0 at the deadline',rb&&rb.code===0&&Date.now()-tb<9000,{rb,ms:Date.now()-tb});
  check('B clients got "ended by server update"',csB.every(c=>c.endMsg&&c.endMsg.reason==='update'&&/server update/.test(c.endMsg.msg)),csB.map(c=>c.endMsg));
  // ---- C: SIGTERM with a live match, then idle
  const C=boot(8803,{SIGTERM_DRAIN_TIMEOUT:4}); await sleep(1200); const csC=await match(8803,2,120); await play(csC,3000);
  const tc=Date.now(); C.kill('SIGTERM'); const rc=await Promise.race([C.exited,sleep(15000).then(()=>null)]);
  check('C SIGTERM drains then exits 0 by SIGTERM_DRAIN_TIMEOUT',rc&&rc.code===0&&Date.now()-tc>3000&&Date.now()-tc<9000,{rc,ms:Date.now()-tc});
  check('C clients got update message',csC.every(c=>c.drainMsg&&c.endMsg&&c.endMsg.reason==='update'));
  const C2=boot(8803,{}); await sleep(1200); const t2=Date.now(); C2.kill('SIGTERM'); const r2=await Promise.race([C2.exited,sleep(5000).then(()=>null)]);
  check('C idle SIGTERM exits immediately with 0',r2&&r2.code===0&&Date.now()-t2<2500,r2);
  console.log(JSON.stringify(results,null,1)); process.exit(failed?1:0);
})().catch(e=>{ console.error(e); process.exit(2); });
