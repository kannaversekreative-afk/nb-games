// Load test: LOBBIES private lobbies x PER clients each. One full sim client per lobby verifies hashes against the server;
// the rest are light clients (no sim) that spawn and send random attack intents like real players would.
const {SimClient}=require('./simclient'); const WebSocket=require('ws');
const URL=process.env.SERVER||'ws://127.0.0.1:8787', HTTP=URL.replace(/^ws/,'http'), SECS=+process.env.SECS||120, LOBBIES=+process.env.LOBBIES||8, PER=+process.env.PER||10, MAP=process.env.MAP||'world';
const HDR=process.env.ADMIN_TOKEN?{'X-Admin-Token':process.env.ADMIN_TOKEN}:{};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let s=11; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
class Light{ constructor(name,sim){ this.name=name; this.sim=sim; this.gaps=[]; this.last=0; this.ticks=0; this.rejects=0; this.seq=0; }
  connect(){ return new Promise(res=>{ this.ws=new WebSocket(URL); this.ws.on('open',()=>this.ws.send(JSON.stringify({t:'hello',proto:1,sim:this.sim,name:this.name,color:'default'})));
    this.ws.on('message',d=>{ const m=JSON.parse(d); if(m.t==='welcome') res(); else if(m.t==='lobby') this.lobby=m.lobby; else if(m.t==='start') this.m=m.m;
      else if(m.t==='tick'){ const t=Date.now(); if(this.last) this.gaps.push(t-this.last); this.last=t; this.ticks++; this.tick=m.n; } else if(m.t==='reject') this.rejects++; }); }); }
  send(o){ if(this.ws.readyState===1) this.ws.send(JSON.stringify(o)); }
  act(W,H){ if(!this.m) return; const x=(rng()*W)|0, y=(rng()*H)|0; if(this.tick<140) this.send({t:'intent',c:++this.seq,i:{k:'spawn',x,y}}); else this.send({t:'intent',c:++this.seq,i:{k:'atk',t:y*W+x,r:0.15}}); } }
(async()=>{
  const sim=require('../simhost').SIM_VERSION, MAPS=require('../simhost').MAPS;
  const lobbies=[];
  for(let L=0;L<LOBBIES;L++){
    const host=new SimClient(URL,'Host'+L,{sim}); await host.connect();
    host.send({t:'create',map:MAP,mode:L%2?'teams':'ffa',duration:600,diff:'normal'});
    for(let w=0;w<40&&!host.lobby;w++) await sleep(250);
    if(!host.lobby){ console.error('lobby create failed for Host'+L, JSON.stringify(host.lastError||host.msgs&&host.msgs.slice(-2)||'no lobby after 10s')); process.exit(2); }
    const code=host.lobby.code; const lights=[];
    for(let i=1;i<PER;i++){ const c=new Light('P'+L+'_'+i,sim); await c.connect(); c.send({t:'join',code}); lights.push(c); }
    await sleep(200); lobbies.push({host,lights,code,players:host.lobby.players.length});
  }
  console.log('lobbies',lobbies.map(l=>l.code+':'+l.players).join(' '));
  for(const l of lobbies) l.host.send({t:'start'});
  for(const l of lobbies){ for(let w=0;w<40&&!l.host.G;w++) await sleep(250); if(!l.host.G){ console.error('match start failed for lobby '+l.code, JSON.stringify(l.host.errors||'no start after 10s (server at MAX_MATCHES?)')); process.exit(2); } }
  await sleep(1000);
  const W=lobbies[0].host.G.M.W, H=lobbies[0].host.G.M.H;
  const t0=Date.now(); const stats=[];
  while(Date.now()-t0<SECS*1000){
    for(const l of lobbies){ if(rng()<0.5) l.host.randomAction(rng); for(const c of l.lights) if(rng()<0.25) c.act(W,H); }
    if((Date.now()-t0)%10000<250){ try{ const j=await (await fetch(HTTP+'/stats',{headers:HDR})).json(); j._t=Date.now(); stats.push(j); }catch(e){} }
    await sleep(250);
  }
  await sleep(1000);
  const st=await (await fetch(HTTP+'/stats',{headers:HDR})).json();
  if(!st||!st.totals||!st.process){ console.error('stats unavailable:',JSON.stringify(st).slice(0,200),'— set ADMIN_TOKEN to the server token'); process.exit(2); }
  const all=[]; for(const l of lobbies){ all.push(...l.host.gaps.slice(20)); for(const c of l.lights) all.push(...c.gaps.slice(20)); }
  all.sort((a,b)=>a-b); const p=q=>all[Math.floor(all.length*q)];
  const res={lobbies:LOBBIES,clientsPerLobby:PER,clients:LOBBIES*PER,map:MAP,seconds:SECS,ticks:lobbies.map(l=>l.host.G.tick),
    hashChecks:lobbies.reduce((a,l)=>a+l.host.hashes.size,0),serverDesyncs:lobbies.reduce((a,l)=>a+l.host.desyncs,0),
    tickGapMs:{p50:p(.5),p95:p(.95),p99:p(.99),max:all[all.length-1]},
    server:{matches:st.totals.matchesActive,clients:st.totals.connections,desyncs:st.totals.desyncs,rssMB:st.process.rssMB,cpuPct60s:st.process.cpuPct60s,eventLoopLagMs:st.process.eventLoopLagMs,
      perMatchAvgTickMs:+(st.matches.reduce((a,m)=>a+m.avgTickMs,0)/Math.max(1,st.matches.length)).toFixed(2),worstMatchP95TickMs:Math.max(0,...st.matches.map(m=>m.p95TickMs)),worstMatchMaxTickMs:Math.max(0,...st.matches.map(m=>m.maxTickMs)),
      worstMatchLast60s:st.matches.reduce((a,m)=>m.last60sTickMs.p95>a.p95?m.last60sTickMs:a,{p95:0})},
    cpuPctSamples:stats.slice(1).map(x=>x.process.cpuPct)};
  console.log(JSON.stringify(res,null,1));
  process.exit(res.serverDesyncs?1:0);
})().catch(e=>{ console.error(e); process.exit(2); });
