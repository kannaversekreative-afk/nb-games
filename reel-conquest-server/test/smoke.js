// Starts nothing: expects a server on SERVER (default ws://127.0.0.1:8787).
// 3 simulated players join a private lobby by code, play with random intents, one drops and reconnects.
const {SimClient}=require('./simclient');
const URL=process.env.SERVER||'ws://127.0.0.1:8787', SECS=+process.env.SECS||60;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let s=7; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
(async()=>{
  const sim=require('../simhost').SIM_VERSION;
  const cs=[0,1,2].map(i=>new SimClient(URL,'Tester'+i,{sim}));
  for(const c of cs) await c.connect();
  cs[0].send({t:'create',map:process.env.MAP||'med',mode:'ffa',duration:600,diff:'normal'});
  for(let w=0;w<40&&!cs[0].lobby;w++) await sleep(250);
  if(!cs[0].lobby){ console.error('lobby create failed:',JSON.stringify(cs[0].errors||'no lobby after 10s')); process.exit(2); }
  const code=cs[0].lobby.code; console.log('code',code);
  cs[1].send({t:'join',code}); cs[2].send({t:'join',code:code.toLowerCase()}); await sleep(400);
  console.log('lobby players',cs[0].lobby.players.map(p=>p.name).join(','));
  cs[0].send({t:'start'}); await sleep(500);
  const t0=Date.now(); let dropped=false, back=false;
  while(Date.now()-t0<SECS*1000){
    for(const c of cs) if(!c.closed&&rng()<0.5) c.randomAction(rng);
    const el=(Date.now()-t0)/1000;
    if(!dropped&&el>SECS*0.4){ dropped=true; cs[2].ws.terminate(); console.log('client 2 dropped at tick',cs[0].G.tick); }
    if(dropped&&!back&&el>SECS*0.4+5){ back=true; const tok=cs[2].token; const c=new SimClient(URL,'Tester2',{sim}); c.token=tok; await c.connect(); await sleep(300); cs[2]=c; console.log('client 2 rejoined, caught up to tick',c.caughtUp,'now',cs[0].G.tick); }
    await sleep(250);
  }
  await sleep(800);
  // compare every client's hashes at shared ticks
  let checked=0, mism=0; for(const [n,h] of cs[0].hashes){ for(const c of cs.slice(1)){ if(c.hashes.has(n)){ checked++; if(c.hashes.get(n)!==h) mism++; } } }
  const gaps=cs[0].gaps.slice(20).sort((a,b)=>a-b); const p=q=>gaps[Math.floor(gaps.length*q)];
  console.log(JSON.stringify({ticks:cs[0].G.tick,phase:cs[0].G.phase,clientHashChecks:checked,clientMismatch:mism,serverDesyncs:cs.map(c=>c.desyncs),rejects:cs.map(c=>c.rejects),
    tiles:cs[0].G.players.filter(p=>p&&p.kind==='human').map(p=>p.name+':'+p.tiles),tickGapMs:{p50:p(.5),p95:p(.95),max:gaps[gaps.length-1]}}));
  for(const c of cs) c.ws.close(); process.exit(mism||cs.some(c=>c.desyncs)?1:0);
})().catch(e=>{ console.error(e); process.exit(2); });
