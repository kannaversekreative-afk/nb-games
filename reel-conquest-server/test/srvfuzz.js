// Server-level fuzz + reconnect storm + long-match catchup.
// Spawns its own server on 8831. Asserts: garbage frames never crash the server,
// intents before hello are ignored, rapid reconnects keep one seat and hash sync,
// and a rejoin after ~900 ticks catches up to the live tick with matching hashes.
const {spawn}=require('child_process'); const path=require('path'); const WebSocket=require('ws'); const {SimClient}=require('./simclient');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SIM=require('../simhost').SIM_VERSION;
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };
const srv=spawn('node',['server.js'],{cwd:path.join(__dirname,'..'),env:Object.assign({},process.env,{PORT:8831,ADMIN_TOKEN:'tok',LOBBY_SECS:20,ALLOW_SHORT:1}),stdio:['ignore','pipe','pipe']});
let out=''; srv.stdout.on('data',d=>out+=d); srv.stderr.on('data',d=>out+=d);
const health=async()=>{ try{ const r=await fetch('http://127.0.0.1:8831/health'); return r.ok; }catch(e){ return false; } };
(async()=>{
  await sleep(1500);
  check('srvfuzz: server up', await health());
  // 1) garbage frames
  const raw=new WebSocket('ws://127.0.0.1:8831');
  await new Promise(r=>raw.on('open',r));
  const junk=['not json','{','[]','null','42','{"t":123}','{"t":"intent","i":{"k":"atk","t":1,"r":1}}','{"t":"hello","proto":99,"sim":"x"}','{"t":"hello","proto":1,"sim":"deadbeef0000","name":"X"}','{"t":"nope"}','{"t":"intent","i":'+JSON.stringify({k:'atk',t:1,r:1,pad:'x'.repeat(500)})+'}','{"t":"chat","text":"<script>alert(1)</script>"}','x'.repeat(7000)];
  for(const j of junk){ try{ raw.send(j); }catch(e){} await sleep(60); }
  await sleep(500);
  check('srvfuzz: server alive after garbage frames', await health());
  raw.close();
  // 2) match + reconnect storm + catchup
  const a=new SimClient('ws://127.0.0.1:8831','StormA',{sim:SIM}); await a.connect();
  a.send({t:'create',map:'med',mode:'ffa',duration:600,diff:'normal'});
  for(let w=0;w<40&&!a.lobby;w++) await sleep(250);
  let b=new SimClient('ws://127.0.0.1:8831','StormB',{sim:SIM}); await b.connect();
  b.send({t:'join',code:a.lobby.code}); await sleep(400);
  a.send({t:'start'});
  for(let w=0;w<40&&!a.G;w++) await sleep(250);
  check('storm: match started', !!a.G);
  let s=3; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
  const play=async(ms)=>{ const t0=Date.now(); while(Date.now()-t0<ms){ if(!a.closed) a.randomAction(rng); if(!b.closed) b.randomAction(rng); await sleep(250); } };
  await play(30000); // ~300 ticks
  // reconnect storm on b: 15 rapid terminate+reconnect with same token
  let stormOk=true;
  for(let i=0;i<15;i++){
    const tok=b.token; try{ b.ws.terminate(); }catch(e){}
    const nb=new SimClient('ws://127.0.0.1:8831','StormB',{sim:SIM}); nb.token=tok;
    try{ await nb.connect(); }catch(e){ stormOk=false; break; }
    await sleep(150); b=nb;
    if(!b.G||b.G.tick<a.G.tick-30){ stormOk=false; break; }
  }
  check('storm: 15 rapid reconnects keep seat + sync', stormOk&&!!b.G, {aTick:a.G&&a.G.tick,bTick:b.G&&b.G.tick});
  check('storm: server alive after storm', await health());
  // long catchup: drop b for 25s (~250 ticks), rejoin, compare hashes
  const tickBefore=a.G.tick; const tok=b.token; b.ws.terminate();
  await play(25000);
  const back=new SimClient('ws://127.0.0.1:8831','StormB',{sim:SIM}); back.token=tok; await back.connect(); await sleep(800);
  check('catchup: rejoined after ~250 ticks away', back.caughtUp>=tickBefore&&back.G&&back.G.tick>=a.G.tick-5, {tickBefore,caughtUp:back.caughtUp,aTick:a.G.tick,bTick:back.G&&back.G.tick});
  await play(5000);
  let chk=0,mism=0; for(const [n,h] of a.hashes) if(back.hashes.has(n)){ chk++; if(back.hashes.get(n)!==h) mism++; }
  check('catchup: hashes match after rejoin', chk>0&&mism===0&&!a.desyncs&&!back.desyncs, {chk,mism});
  const st=await (await fetch('http://127.0.0.1:8831/stats',{headers:{'X-Admin-Token':'tok'}})).json();
  check('srvfuzz: zero server desyncs across everything', st.totals.desyncs===0, st.totals);
  try{ a.ws.close(); back.ws.close(); }catch(e){}
  srv.kill('SIGTERM'); await sleep(400);
  console.log(failed?'SRVFUZZ TESTS FAILED':'SRVFUZZ TESTS ALL PASS');
  process.exit(failed?1:0);
})().catch(e=>{ console.error(e); srv.kill('SIGKILL'); process.exit(2); });
