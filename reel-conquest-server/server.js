// Reel Conquest online server by Aorila Studios.
// Deterministic lockstep: the server owns lobbies and the tick clock (10 ticks/s), collects player
// intents, validates them against its own copy of the simulation and broadcasts one batch per tick.
// Every client runs the same simulation from the same seed; state hashes are compared every 5 s.
'use strict';
const http=require('http'), crypto=require('crypto');
const { WebSocketServer }=require('ws');
const { SIM_VERSION, PREV_SIM_VERSION, NEXT_SIM_VERSION, LATEST_VERSION, sims }=require('./simhost');
const { monitorEventLoopDelay }=require('perf_hooks');

const PORT=+process.env.PORT||8787;
const HOST=process.env.HOST||'0.0.0.0';
const PROTO=1;
const TICK_MS=100;
const SPAWN_GRACE_MS=+process.env.RC_SPAWN_GRACE_MS||8000; // load grace before tick 1 so the 15 s spawn window is fully usable
const LOBBY_SECS=+process.env.LOBBY_SECS||45;          // public lobby countdown
const MAX_MATCHES=+process.env.MAX_MATCHES||12;
const MAX_CLIENTS=+process.env.MAX_CLIENTS||600;
const HASH_EVERY=50;                                     // ticks between state hash checks
const ORIGINS=(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
const REGION=process.env.REGION||'us-east';
const ADMIN_TOKEN=process.env.ADMIN_TOKEN||'';
const STATS_PUBLIC=process.env.STATS_PUBLIC==='1';
const DRAIN_TIMEOUT=(+process.env.DRAIN_TIMEOUT||1800)*1000;          // POST /admin/drain: max wait for live matches
const SIGTERM_DRAIN_TIMEOUT=(+process.env.SIGTERM_DRAIN_TIMEOUT||280)*1000; // SIGTERM (Render deploy): stay under its max 300 s shutdown delay
const eng=v=>sims.get(v);

// public lobby types; empty human slots are filled with bots when the countdown ends
const PUBLIC={
  public:{label:'Mediterranean',mode:'ffa',map:'med',nations:13,bots:6,tribes:90,max:8,duration:360,diff:'normal'},
  world:{label:'World',mode:'ffa',map:'world',nations:36,bots:11,tribes:280,max:12,duration:360,diff:'normal'},
  team:{label:'3 Teams',mode:'teams',map:'world',nations:18,bots:11,tribes:260,teams:3,max:12,duration:360,diff:'normal'}
};
const PRIVATE_MAPS={ med:{label:'Mediterranean',nations:13,bots:6,tribes:90,max:8}, world:{label:'World',nations:30,bots:8,tribes:260,max:12} };
const COLORS={default:[0,62,74],gold:[45,85,62],mint:[155,55,70],violet:[268,60,74],sky:[200,70,70],rose:[335,70,76],lime:[90,60,66],coral:[14,80,70],ice:[190,40,85],crimson:[352,70,58]};
const CODE_ABC='ABCDEFGHJKLMNPQRSTUVWXYZ';

const stats={ started:Date.now(), matchesPlayed:0, desyncs:0, resyncs:0, rejoins:0, intents:0, rejected:0, connections:0, versionRejects:0, forcedEnds:0, drainRefusals:0 };
const drain={ on:false, since:0, deadline:0, reason:'' };
const TICK_BUCKETS=400;  // lifetime tick-time histogram, 0.25 ms per bucket
const clients=new Set();       // live sockets
const seats=new Map();         // token -> seat {token,hid,name,color,ws,lobby,match,pid,connected,lost}
const lobbies=new Map();       // id -> lobby
const matches=new Map();       // id -> match
let nextHid=1;

const rid=n=>crypto.randomBytes(n).toString('hex');
const now=()=>Date.now();
function send(ws,o){ if(ws&&ws.readyState===1) ws.send(JSON.stringify(o)); }
function cleanName(s){ s=String(s||'').replace(/[^\w .\-]/g,'').trim().slice(0,20); return s||'Player'; }
function cleanText(s){ return String(s||'').replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,140); }
function newCode(){ for(;;){ let c=''; for(let i=0;i<6;i++) c+=CODE_ABC[crypto.randomInt(CODE_ABC.length)]; if(![...lobbies.values()].some(l=>l.code===c)) return c; } }
function pickColor(lobby,key){
  const base=(COLORS[key]||COLORS.default).slice(); const used=[...lobby.members.values()].map(s=>s.color[0]);
  for(let k=0;k<24;k++){ const h=(base[0]+k*137.5)%360; if(!used.some(u=>Math.abs(((h-u)%360+540)%360-180)<22)) return [Math.round(h),base[1],base[2]]; }
  return base;
}

/* ---------------- lobbies ---------------- */
function makeLobby(kind,opts,sim){
  const id=rid(6);
  const L={id,kind,sim:sim||SIM_VERSION,private:kind==='private',code:kind==='private'?newCode():null,host:null,members:new Map(),created:now(),
    startsAt:kind==='private'?0:now()+LOBBY_SECS*1000,cfg:opts};
  lobbies.set(id,L); return L;
}
function lobbyInfo(L){
  return {id:L.id,kind:L.kind,private:L.private,code:L.code,label:L.cfg.label,mode:L.cfg.mode,map:L.cfg.map,max:L.cfg.max,duration:L.cfg.duration,diff:L.cfg.diff,
    host:L.host,startsIn:L.startsAt?Math.max(0,Math.ceil((L.startsAt-now())/1000)):null,
    players:[...L.members.values()].map(s=>({id:s.hid,name:s.lobbyName||s.name,color:s.color,on:s.connected}))};
}
function publicList(sim){
  if(drain.on) return [];
  return [...lobbies.values()].filter(L=>!L.private&&L.sim===(sim||SIM_VERSION)).map(L=>({id:L.id,kind:L.kind,label:L.cfg.label,mode:L.cfg.mode,map:L.cfg.map,max:L.cfg.max,
    count:L.members.size,startsIn:Math.max(0,Math.ceil((L.startsAt-now())/1000))}));
}
function pushLobby(L){ const info=lobbyInfo(L); for(const s of L.members.values()) send(s.ws,{t:'lobby',lobby:info,you:s.hid}); }
function dedupeName(L,seat){
  let nm=seat.name, k=2; while([...L.members.values()].some(s=>s!==seat&&(s.lobbyName||s.name)===nm)) nm=seat.name.slice(0,17)+' '+(k++);
  return nm;
}
function joinLobby(seat,L){
  if(seat.match) return send(seat.ws,{t:'error',code:'inmatch',msg:'You are already in a match'});
  if(seat.lobby&&seat.lobby!==L) leaveLobby(seat);
  if(!L.members.has(seat.token)){
    if(L.members.size>=L.cfg.max) return send(seat.ws,{t:'error',code:'full',msg:'That lobby is full'});
    seat.lobbyName=dedupeName(L,seat); seat.color=pickColor(L,seat.colorKey); L.members.set(seat.token,seat);
  }
  seat.lobby=L; if(L.private&&!L.host) L.host=seat.hid;
  pushLobby(L);
}
function leaveLobby(seat){
  const L=seat.lobby; if(!L) return; L.members.delete(seat.token); seat.lobby=null;
  if(L.private){ if(L.host===seat.hid){ const n=L.members.values().next().value; L.host=n?n.hid:null; } if(!L.members.size) lobbies.delete(L.id); }
  send(seat.ws,{t:'left'}); pushLobby(L);
}
// one set of public lobbies per sim version that has someone connected (the current version always)
function activeSims(){ const v=new Set([SIM_VERSION]); for(const ws of clients) if(ws.seat&&ws.seat.sim) v.add(ws.seat.sim); return v; }
function ensurePublic(){
  if(drain.on) return;
  const want=activeSims();
  for(const v of want) for(const k of Object.keys(PUBLIC)) if(![...lobbies.values()].some(L=>L.kind===k&&L.sim===v)) makeLobby(k,Object.assign({},PUBLIC[k]),v);
  for(const L of [...lobbies.values()]) if(!L.private&&!want.has(L.sim)&&!L.members.size) lobbies.delete(L.id);
}

/* ---------------- matches ---------------- */
function startMatch(L){
  lobbies.delete(L.id);
  const members=[...L.members.values()];
  if(!members.length) return;
  const X=eng(L.sim); const E=X.E;
  if(matches.size>=MAX_MATCHES){ for(const s of members){ s.lobby=null; send(s.ws,{t:'error',code:'busy',msg:'The server is full right now. Try again in a minute.'}); } return; }
  const c=L.cfg; const empty=Math.max(0,c.max-members.length);
  const cfg={map:c.map,nations:c.nations,bots:c.bots+empty,tribes:c.tribes,teams:c.teams||0,duration:c.duration,diff:c.diff,
    tfSpan:c.duration,nukeAfter:Math.round(c.duration*0.4),spawnTime:15,label:c.label,mode:c.mode};
  const seed=crypto.randomInt(1,2**31-1);
  const humans=members.map(s=>({id:s.hid,name:s.lobbyName||s.name,color:s.color}));
  const M={id:rid(6),seed,cfg,humans,tick:0,log:[],pending:[],hashes:new Map(),seats:new Map(),created:now(),next:now()+SPAWN_GRACE_MS,
    desyncs:0,G:null,rs:0,over:false,endAt:0,label:c.label,private:L.private,sim:L.sim,E,bots:cfg.bots,tickN:0,tickSum:0,tickMax:0,hist:new Uint32Array(TICK_BUCKETS),ring:new Float32Array(600),ringT:new Float64Array(600),ringI:0};
  E.seed(seed);
  M.G=E.newGame(Object.assign({},cfg,{humans:humans.map(h=>({id:h.id,name:h.name})),unitsInStep:true,assign:E.mpAssign(cfg.diff)}));
  M.rs=E.rngState();
  for(const p of M.G.players) if(p&&p.hid!=null) M.pidOf=Object.assign(M.pidOf||{},{[p.hid]:p.id});
  for(const s of members){ s.lobby=null; s.match=M; s.pid=M.pidOf[s.hid]; M.seats.set(s.hid,s); }
  matches.set(M.id,M); stats.matchesPlayed++;
  const start={t:'start',m:matchInfo(M)};
  for(const s of members) send(s.ws,Object.assign({you:s.hid},start));
  console.log(`[match ${M.id}] start ${c.label} sim=${L.sim} humans=${humans.length} bots=${cfg.bots} seed=${seed}`);
}
function matchInfo(M){ return {id:M.id,seed:M.seed,cfg:M.cfg,humans:M.humans,sim:M.sim,tick:M.tick}; }
function tickMatch(M){
  const t0=process.hrtime.bigint(); const E=M.E;
  E.swap(M.G,M.rs);
  const entries=[];
  for(const [s,c,it] of M.pending){
    const err=E.validate(s.pid,it);
    if(err){ stats.rejected++; send(s.ws,{t:'reject',c,reason:err}); continue; }
    entries.push([s.hid,it,c]);
  }
  M.pending=[];
  const n=M.tick+1;
  const msg=JSON.stringify({t:'tick',n,i:entries});
  for(const s of M.seats.values()) if(s.ws&&s.ws.readyState===1&&!s.catching) s.ws.send(msg);
  for(const [hid,it] of entries) E.applyIntent(M.pidOf[hid],it);
  E.step(0.1); M.G.events.length=0; M.tick=n;
  if(entries.length) M.log.push([n,entries]);
  if(n%HASH_EVERY===0){ M.hashes.set(n,E.hash()); if(M.hashes.size>40){ const k=M.hashes.keys().next().value; M.hashes.delete(k); } }
  M.rs=E.rngState();
  const ms=Number(process.hrtime.bigint()-t0)/1e6; M.tickN++; M.tickSum+=ms; if(ms>M.tickMax) M.tickMax=ms; M.hist[Math.min(TICK_BUCKETS-1,(ms*4)|0)]++; M.ring[M.ringI]=ms; M.ringT[M.ringI]=now(); M.ringI=(M.ringI+1)%600;
  if(M.G.over&&!M.over){ M.over=true; M.endAt=now()+(drain.on?15000:120000); console.log(`[match ${M.id}] over at tick ${n}`); }
}
function endMatch(M,reason){
  matches.delete(M.id);
  const msg=reason==='update'?'This match was ended by a server update. Sorry about that!':undefined;
  for(const s of M.seats.values()){ if(s.match===M){ s.match=null; send(s.ws,{t:'end',reason,msg}); } if(!s.connected) seats.delete(s.token); }
  console.log(`[match ${M.id}] closed (${reason}) ticks=${M.tick} desyncs=${M.desyncs}`);
}
function catchup(seat){
  const M=seat.match; if(!M) return;
  stats.rejoins++;
  seat.catching=true;
  send(seat.ws,{t:'catchup',you:seat.hid,m:matchInfo(M),log:M.log});
  seat.catching=false; // later ticks follow in order on the same socket
}

/* ---------------- sockets ---------------- */
function onMessage(ws,raw){
  let m; try{ m=JSON.parse(raw); }catch(e){ return; }
  if(!m||typeof m.t!=='string') return;
  const rl=ws.rl; const t=now(); if(t-rl.t>1000){ rl.t=t; rl.n=0; } if(++rl.n>60) return; // flood guard
  let seat=ws.seat;
  if(m.t==='hello'){
    if(m.proto!==PROTO||!sims.has(m.sim)){ stats.versionRejects++; return send(ws,{t:'error',code:'version',msg:'This game version does not match the server. Reload the page to update.',sim:SIM_VERSION}); }
    if(m.token&&seats.has(m.token)){ seat=seats.get(m.token); if(seat.sim!==m.sim){ stats.versionRejects++; return send(ws,{t:'error',code:'version',msg:'This game version does not match your match. Reload the page to update.',sim:SIM_VERSION}); } if(seat.ws&&seat.ws!==ws){ try{ seat.ws.close(4000,'replaced'); }catch(e){} } }
    else { seat={token:rid(16),hid:nextHid++,lobby:null,match:null,pid:0,catching:false,sim:m.sim}; seats.set(seat.token,seat); }
    seat.name=cleanName(m.name); seat.colorKey=COLORS[m.color]?m.color:'default'; if(!seat.color) seat.color=(COLORS[seat.colorKey]).slice();
    if(seat.lobby) seat.lobbyName=dedupeName(seat.lobby,seat); // a rename after joining must reach the match roster
    seat.ws=ws; seat.connected=true; seat.lost=0; ws.seat=seat;
    send(ws,{t:'welcome',hid:seat.hid,token:seat.token,sim:seat.sim,latest:LATEST_VERSION,outdated:seat.sim!==LATEST_VERSION,draining:drain.on,region:REGION,lobbies:publicList(seat.sim)});
    if(seat.match) catchup(seat); else if(seat.lobby) pushLobby(seat.lobby);
    return;
  }
  if(!seat) return;
  switch(m.t){
    case 'ping': return send(ws,{t:'pong',n:m.n});
    case 'list': return send(ws,{t:'lobbies',list:publicList(seat.sim),draining:drain.on});
    case 'join': {
      if(drain.on){ stats.drainRefusals++; return send(ws,DRAIN_ERR); }
      let L=null;
      if(m.code){ const code=String(m.code).toUpperCase().replace(/[^A-Z]/g,''); L=[...lobbies.values()].find(x=>x.code===code); if(!L) return send(ws,{t:'error',code:'nocode',msg:'No lobby with that code'}); if(L.sim!==seat.sim) return send(ws,{t:'error',code:'otherversion',msg:'That lobby runs a different game version. Reload this page to update, or ask them to.'}); }
      else if(m.kind&&PUBLIC[m.kind]){ ensurePublic(); L=[...lobbies.values()].find(x=>x.kind===m.kind&&x.sim===seat.sim); }
      else if(m.id){ L=lobbies.get(m.id); if(L&&L.sim!==seat.sim) L=null; }
      if(!L) return send(ws,{t:'error',code:'nolobby',msg:'That lobby is gone'});
      return joinLobby(seat,L);
    }
    case 'create': {
      if(drain.on){ stats.drainRefusals++; return send(ws,DRAIN_ERR); }
      const mp=PRIVATE_MAPS[m.map]?m.map:'med'; const base=PRIVATE_MAPS[mp];
      const dur=[360,600,900,1200,1800].includes(m.duration)||(process.env.ALLOW_SHORT&&m.duration===120)?m.duration:600;
      const diff=['easy','normal','hard','insane'].includes(m.diff)?m.diff:'normal';
      const teams=m.mode==='teams'?3:0;
      const L=makeLobby('private',{label:base.label+(teams?' • 3 Teams':''),mode:teams?'teams':'ffa',map:mp,nations:base.nations,bots:m.bots===false?0:base.bots,tribes:base.tribes,teams,max:base.max,duration:dur,diff,fill:m.bots!==false},seat.sim);
      if(m.bots===false) L.cfg.fillBots=false;
      return joinLobby(seat,L);
    }
    case 'start': { const L=seat.lobby; if(!L||!L.private||L.host!==seat.hid) return; if(drain.on){ return send(ws,DRAIN_ERR); } if(L.cfg.fillBots===false) L.cfg.max=L.members.size; return startMatch(L); }
    case 'leave': {
      if(seat.lobby) leaveLobby(seat);
      if(seat.match){ const M=seat.match; seat.match=null; M.seats.delete(seat.hid); if(!M.seats.size) endMatch(M,'empty'); send(ws,{t:'left'}); }
      return;
    }
    case 'intent': {
      const M=seat.match; if(!M||M.over) return;
      if(!m.i||typeof m.i!=='object'||JSON.stringify(m.i).length>200) return;
      stats.intents++; M.pending.push([seat,m.c|0,m.i]); return;
    }
    case 'hash': {
      const M=seat.match; if(!M) return; const h=M.hashes.get(m.n);
      if(h!=null&&h!==(m.h>>>0)){ M.desyncs++; stats.desyncs++; console.log(`[match ${M.id}] desync hid=${seat.hid} tick=${m.n}`); send(ws,{t:'desync',n:m.n}); }
      return;
    }
    case 'resync': { if(seat.match){ stats.resyncs++; catchup(seat); } return; }
    case 'chat': {
      const text=cleanText(m.text); if(!text) return; if(t-(seat.lastChat||0)<1200) return; seat.lastChat=t;
      const room=seat.match?[...seat.match.seats.values()]:seat.lobby?[...seat.lobby.members.values()]:[];
      for(const s of room) send(s.ws,{t:'chat',from:seat.hid,name:seat.lobbyName||seat.name,text});
      return;
    }
  }
}
function onClose(ws,code){
  clients.delete(ws); const seat=ws.seat; if(!seat||seat.ws!==ws) return;
  seat.connected=false; seat.lost=now(); seat.ws=null;
  console.log(`[ws] close hid=${seat.hid} code=${code} inMatch=${!!seat.match} ageSec=${Math.round((now()-(ws.born||now()))/1000)}`);
  if(seat.lobby) pushLobby(seat.lobby);
}

/* ---------------- drain mode ---------------- */
// Drain: no new lobbies or joins; running matches finish; then exit 0. Triggered by SIGTERM (host deploy) or POST /admin/drain.
function startDrain(reason,timeoutMs){
  if(drain.on) return false;
  drain.on=true; drain.since=now(); drain.reason=reason; drain.deadline=now()+timeoutMs;
  console.log(`[drain] started (${reason}); ${matches.size} match(es) running, deadline in ${Math.round(timeoutMs/1000)}s`);
  const info={t:'draining',msg:'The server is updating. Your match will finish normally; new matches can start again shortly.',etaSec:Math.round(timeoutMs/1000)};
  for(const L of [...lobbies.values()]){ for(const s of [...L.members.values()]){ L.members.delete(s.token); s.lobby=null; send(s.ws,{t:'left'}); send(s.ws,DRAIN_ERR); } lobbies.delete(L.id); }
  for(const ws of clients) send(ws,info);
  checkDrain(); return true;
}
function cancelDrain(){ if(!drain.on||drain.reason==='SIGTERM') return false; drain.on=false; drain.since=0; drain.deadline=0; console.log('[drain] cancelled'); ensurePublic(); for(const ws of clients) send(ws,{t:'draining',off:true}); return true; }
function shutdown(code){
  for(const ws of clients){ try{ ws.close(1001,'restart'); }catch(e){} }
  server.close(); setTimeout(()=>process.exit(code),400).unref();
}
function checkDrain(){
  if(!drain.on) return;
  if(!matches.size){ console.log('[drain] no matches left, exiting'); shutdown(0); return; }
  if(now()>=drain.deadline){
    console.log(`[drain] deadline reached, ending ${matches.size} match(es) by server update`);
    for(const M of [...matches.values()]){ stats.forcedEnds++; endMatch(M,'update'); }
    shutdown(0);
  }
}
setInterval(checkDrain,500).unref();

/* ---------------- stats ---------------- */
const loop=monitorEventLoopDelay({resolution:10}); loop.enable();
let cpuLast=process.cpuUsage(), cpuT=now(), cpu5=0; const cpuHist=[];
setInterval(()=>{ const u=process.cpuUsage(), t=now(); const d=(u.user-cpuLast.user+u.system-cpuLast.system)/1000/(t-cpuT)*100; cpuLast=u; cpuT=t; cpu5=d; cpuHist.push(d); if(cpuHist.length>12) cpuHist.shift(); },5000).unref();
const r2=x=>+x.toFixed(2);
const lag=ns=>r2(Math.max(0,ns/1e6-10)); // monitorEventLoopDelay reports timer interval + delay; subtract the 10 ms resolution
function histP(h,n,q){ if(!n) return 0; let acc=0; const target=Math.ceil(n*q); for(let i=0;i<h.length;i++){ acc+=h[i]; if(acc>=target) return (i+1)/4; } return h.length/4; }
function matchStats(M){
  const t=now(); const w=[]; for(let i=0;i<600;i++) if(M.ringT[i]&&t-M.ringT[i]<=60000) w.push(M.ring[i]); w.sort((a,b)=>a-b);
  const conn=[...M.seats.values()].filter(s=>s.connected).length;
  return {id:M.id,version:M.sim,label:M.label,private:M.private,humans:M.humans.length,connected:conn,clients:conn,bots:M.bots,tick:M.tick,over:M.over,ageSec:Math.round((t-M.created)/1000),
    avgTickMs:M.tickN?r2(M.tickSum/M.tickN):0,p95TickMs:r2(histP(M.hist,M.tickN,0.95)),maxTickMs:r2(M.tickMax),
    last60sTickMs:{n:w.length,avg:w.length?r2(w.reduce((a,b)=>a+b,0)/w.length):0,p95:w.length?r2(w[Math.min(w.length-1,Math.floor(w.length*0.95))]):0,max:w.length?r2(w[w.length-1]):0},
    desyncs:M.desyncs};
}
function statsDoc(){
  const ms=[...matches.values()].map(matchStats); const mu=process.memoryUsage(), cu=process.cpuUsage();
  return {ok:true,time:new Date().toISOString(),uptimeSec:Math.round((now()-stats.started)/1000),draining:drain.on,
    drain:drain.on?{reason:drain.reason,sinceSec:Math.round((now()-drain.since)/1000),deadlineInSec:Math.max(0,Math.round((drain.deadline-now())/1000)),matchesLeft:matches.size}:null,
    region:REGION,proto:PROTO,sim:{current:SIM_VERSION,previous:PREV_SIM_VERSION,next:NEXT_SIM_VERSION},limits:{maxMatches:MAX_MATCHES,maxClients:MAX_CLIENTS},
    matches:ms,
    totals:{connections:clients.size,connectionsTotal:stats.connections,lobbies:lobbies.size,matchesActive:matches.size,matchesPlayed:stats.matchesPlayed,
      desyncs:stats.desyncs,resyncs:stats.resyncs,rejoins:stats.rejoins,intents:stats.intents,rejectedIntents:stats.rejected,versionRejects:stats.versionRejects,forcedEnds:stats.forcedEnds,drainRefusals:stats.drainRefusals},
    process:{cpuPct:r2(cpu5),cpuPct60s:cpuHist.length?r2(cpuHist.reduce((a,b)=>a+b,0)/cpuHist.length):0,cpuUserMs:Math.round(cu.user/1000),cpuSystemMs:Math.round(cu.system/1000),
      rssMB:Math.round(mu.rss/1048576),heapUsedMB:Math.round(mu.heapUsed/1048576),node:process.version,
      eventLoopLagMs:{mean:lag(loop.mean),p99:lag(loop.percentile(99)),max:lag(loop.max)}}};
}
setInterval(()=>loop.reset(),60000).unref();
function authed(req){
  if(!ADMIN_TOKEN) return false;
  let tok=req.headers['x-admin-token']||''; const a=req.headers['authorization']||''; if(!tok&&/^Bearer /i.test(a)) tok=a.slice(7);
  const A=Buffer.from(String(tok)), B=Buffer.from(ADMIN_TOKEN); return A.length===B.length&&crypto.timingSafeEqual(A,B);
}

/* ---------------- http + ws ---------------- */
const DRAIN_ERR={t:'error',code:'draining',msg:'The server is updating. Try again shortly.'};
const server=http.createServer((req,res)=>{
  const url=(req.url||'/').split('?')[0];
  const head={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};
  const out=(code,o)=>{ res.writeHead(code,head); res.end(JSON.stringify(o)); };
  if(url==='/health'||url==='/') return out(200,{ok:true,name:'reel-conquest-server',sim:SIM_VERSION,prevSim:PREV_SIM_VERSION,nextSim:NEXT_SIM_VERSION,proto:PROTO,region:REGION,draining:drain.on,
    clients:clients.size,lobbies:lobbies.size,matches:matches.size,uptime:Math.round((now()-stats.started)/1000)});
  if(url==='/stats'){
    if(!STATS_PUBLIC&&!authed(req)) return out(ADMIN_TOKEN?401:403,{ok:false,error:ADMIN_TOKEN?'unauthorized':'stats disabled: set ADMIN_TOKEN (send it as X-Admin-Token or Authorization: Bearer) or STATS_PUBLIC=1'});
    return out(200,statsDoc());
  }
  if(url==='/admin/drain'||url==='/admin/undrain'){
    if(req.method!=='POST') return out(405,{ok:false,error:'use POST'});
    if(!authed(req)) return out(ADMIN_TOKEN?401:403,{ok:false,error:ADMIN_TOKEN?'unauthorized':'admin disabled: set ADMIN_TOKEN'});
    if(url==='/admin/drain'){ const started=startDrain('admin',DRAIN_TIMEOUT); return out(200,{ok:true,draining:true,started,matchesLeft:matches.size,deadlineInSec:Math.max(0,Math.round((drain.deadline-now())/1000))}); }
    return out(200,{ok:true,cancelled:cancelDrain(),draining:drain.on});
  }
  out(404,{ok:false});
});
const wss=new WebSocketServer({server,maxPayload:8*1024,perMessageDeflate:false});
wss.on('connection',(ws,req)=>{
  const origin=req.headers.origin||'';
  if(ORIGINS.length&&!ORIGINS.includes(origin)){ ws.close(4003,'origin'); return; }
  if(clients.size>=MAX_CLIENTS){ send(ws,{t:'error',code:'busy',msg:'The server is full right now.'}); ws.close(); return; }
  clients.add(ws); stats.connections++; ws.alive=true; ws.rl={t:0,n:0}; ws.born=now();
  ws.on('pong',()=>{ ws.alive=true; });
  ws.on('message',d=>onMessage(ws,d));
  ws.on('close',code=>onClose(ws,code));
  ws.on('error',()=>{});
});

// tick clock: 10 ticks per second per match, drift-corrected
setInterval(()=>{
  const t=now();
  for(const M of matches.values()){
    if(M.over){ if(t>=M.endAt) endMatch(M,'over'); continue; }
    let guard=0; while(t>=M.next&&guard++<5){ tickMatch(M); M.next+=TICK_MS; if(M.over) break; }
    if(t-M.next>1000) M.next=t+TICK_MS;
    // close matches nobody is connected to
    const live=[...M.seats.values()].some(s=>s.connected);
    if(!live){ M.idle=M.idle||t; if(t-M.idle>90000) endMatch(M,'abandoned'); } else M.idle=0;
  }
},5);
// lobby clock: countdowns, public lobby starts, clean-ups, lobby list push
setInterval(()=>{
  const t=now(); ensurePublic();
  for(const L of [...lobbies.values()]){
    for(const s of [...L.members.values()]) if(!s.connected&&t-s.lost>20000){ leaveLobby(s); seats.delete(s.token); }
    if(!L.private&&t>=L.startsAt){ if(L.members.size) startMatch(L); else L.startsAt=t+LOBBY_SECS*1000; continue; }
    if(L.private&&t-L.created>30*60000){ for(const s of [...L.members.values()]){ leaveLobby(s); send(s.ws,{t:'error',code:'expired',msg:'The private lobby expired'}); } lobbies.delete(L.id); continue; }
    if(L.members.size) pushLobby(L);
  }
  const lists=new Map();
  for(const ws of clients){ const s=ws.seat; if(!s||s.match||ws.readyState!==1) continue; let l=lists.get(s.sim); if(!l){ l=JSON.stringify({t:'lobbies',list:publicList(s.sim),draining:drain.on}); lists.set(s.sim,l); } ws.send(l); }
  for(const [tok,s] of seats) if(!s.connected&&!s.lobby&&!s.match&&t-s.lost>60000) seats.delete(tok);
},1000);
// dead socket sweep
setInterval(()=>{ for(const ws of clients){ if(!ws.alive){ ws.terminate(); continue; } ws.alive=false; try{ ws.ping(); }catch(e){} } },15000);

ensurePublic();
server.listen(PORT,HOST,()=>console.log(`Reel Conquest server on ${HOST}:${PORT} sim=${SIM_VERSION} prev=${PREV_SIM_VERSION||'-'} region=${REGION} maxMatches=${MAX_MATCHES} stats=${STATS_PUBLIC?'public':ADMIN_TOKEN?'token':'off'}`));
let sigs=0;
process.on('SIGTERM',()=>{ if(++sigs>1){ console.log('second SIGTERM, exiting now'); for(const M of [...matches.values()]) endMatch(M,'update'); shutdown(0); return; } console.log('SIGTERM: draining'); if(!startDrain('SIGTERM',SIGTERM_DRAIN_TIMEOUT)) { /* already draining (admin): keep the shorter deadline */ drain.deadline=Math.min(drain.deadline,now()+SIGTERM_DRAIN_TIMEOUT); } });
process.on('SIGINT',()=>{ console.log('SIGINT: exiting now'); for(const M of [...matches.values()]) endMatch(M,'update'); shutdown(0); });
