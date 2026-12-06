// Spawn-grace + next-sim routing test (Brian's spawn-window bug, Dec 6).
// The server must hold tick 1 for RC_SPAWN_GRACE_MS after match start so the
// 15 s spawn window is fully usable, spawn intents sent during the grace must
// be accepted, and a client on the game_next sim must be routed to its own
// lobbies while game/ and game_prev/ clients keep working.
const {spawn}=require('child_process'); const path=require('path'); const {SimClient}=require('./simclient');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const NEXT=require('../simhost').NEXT_SIM_VERSION;
const CUR=require('../simhost').SIM_VERSION;
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };
const srv=spawn('node',['server.js'],{cwd:path.join(__dirname,'..'),env:Object.assign({},process.env,{PORT:8832,ADMIN_TOKEN:'tok',LOBBY_SECS:20,RC_SPAWN_GRACE_MS:2000}),stdio:['ignore','pipe','pipe']});
let out=''; srv.stdout.on('data',d=>out+=d); srv.stderr.on('data',d=>out+=d);
(async()=>{
  await sleep(1500);
  check('grace: next sim loaded', !!NEXT, {NEXT});
  const a=new SimClient('ws://127.0.0.1:8832','GraceA',{sim:NEXT,gameDir:path.join(__dirname,'..','game_next')});
  await a.connect();
  check('grace: next-sim client welcomed', !!a.hid, {hid:a.hid});
  a.send({t:'create',map:'med',mode:'ffa',duration:600,diff:'normal'});
  for(let w=0;w<40&&!a.lobby;w++) await sleep(250);
  const t0=Date.now();
  a.send({t:'start'});
  for(let w=0;w<40&&!a.G;w++) await sleep(100);
  check('grace: match started', !!a.G);
  const startAt=Date.now();
  // spawn intent during the grace window
  let s=7; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
  a.randomAction(rng);
  await sleep(1200);
  check('grace: no ticks during load grace', a.G.tick===0&&a.ticks===0, {tick:a.G.tick,ticks:a.ticks,elapsed:Date.now()-startAt});
  for(let w=0;w<40&&a.G.tick<3;w++) await sleep(250);
  check('grace: ticks flow after grace', a.G.tick>=3, {tick:a.G.tick,elapsed:Date.now()-startAt});
  check('grace: spawn intent during grace accepted', a.rejects===0&&a.G.players[a.G.me].spawned, {rejects:a.rejects,spawned:a.G.players[a.G.me].spawned});
  // current-sim client still routes to its own lobbies
  const b=new SimClient('ws://127.0.0.1:8832','GraceB',{sim:CUR});
  await b.connect();
  check('grace: current-sim client welcomed alongside', !!b.hid, {hid:b.hid});
  const h=await (await fetch('http://127.0.0.1:8832/health')).json();
  check('grace: health reports all three sims', h.sim===CUR&&h.nextSim===NEXT&&!!h.prevSim, h);
  srv.kill('SIGTERM');
  console.log(failed?'GRACE TESTS FAILED':'GRACE TESTS ALL PASS');
  process.exit(failed?1:0);
})().catch(e=>{ console.error(e); srv.kill('SIGKILL'); process.exit(1); });
