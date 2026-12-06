// Reel Conquest online server by Aorila Studios.
// Deterministic lockstep: the server owns lobbies and the tick clock (10 ticks/s), collects player
// intents, validates them against its own copy of the simulation and broadcasts one batch per tick.
// Every client runs the same simulation from the same seed; state hashes are compared every 5 s.
'use strict';
const http=require('http'), crypto=require('crypto');
const { WebSocketServer }=require('ws');
const { E, SIM_VERSION }=require('./simhost');

const PORT=+process.env.PORT||8787;
const HOST=process.env.HOST||'0.0.0.0';
const PROTO=1;
const TICK_MS=100;
const LOBBY_SECS=+process.env.LOBBY_SECS||45;          // public lobby countdown
const MAX_MATCHES=+process.env.MAX_MATCHES||12;
const MAX_CLIENTS=+process.env.MAX_CLIENTS||600;
const HASH_EVERY=50;                                     // ticks between state hash checks
const ORIGINS=(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
const REGION=process.env.REGION||'us-east';

// public lobby types; empty human slots are filled with bots when the countdown ends
const PUBLIC={
  public:{label:'Mediterranean',mode:'ffa',map:'med',nations:13,bots:6,tribes:90,max:8,duration:360,diff:'normal'},
  world:{label:'World',mode:'ffa',map:'world',nations:36,bots:11,tribes:280,max:12,duration:360,diff:'normal'},
  team:{label:'3 Teams',mode:'teams',map:'world',nations:18,bots:11,tribes:260,teams:3,max:12,duration:360,diff:'normal'}
};
const PRIVATE_MAPS={ med:{label:'Mediterranean',nations:13,bots:6,tribes:90,max:8}, world:{label:'World',nations:30,bots:8,tribes:260,max:12} };
const COLORS={default:[0,62,74],gold:[45,85,62],mint:[155,55,70],violet:[268,60,74],sky:[200,70,70],rose:[335,70,76],lime:[90,60,66],coral:[14,80,70],ice:[190,40,85],crimson:[352,70,58]};
const CODE_ABC='ABCDEFGHJKLMNPQRSTUVWXYZ';

const stats={ started:Date.now(), matchesPlayed:0, desyncs:0, resyncs:0, rejoins:0, intents:0, rejected:0, maxTickMs:0 };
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
function makeLobby(kind,opts){
  const id=rid(6);
  const L={id,kind,private:kind==='private',code:kind==='private'?newCode():null,host:null,members:new Map(),created:now(),
    startsAt:kind==='private'?0:now()+LOBBY_SECS*1000,cfg:opts};
  lobbies.set(id,L); return L;
}
function lobbyInfo(L){
  return {id:L.id,kind:L.kind,private:L.private,code:L.code,label:L.cfg.label,mode:L.cfg.mode,map:L.cfg.map,max:L.cfg.max,duration:L.cfg.duration,diff:L.cfg.diff,
    host:L.host,startsIn:L.startsAt?Math.max(0,Math.ceil((L.startsAt-now())/1000)):null,
    players:[...L.members.values()].map(s=>({id:s.hid,name:s.name,color:s.color,on:s.connected}))};
}
function publicList(){
  return [...lobbies.values()].filter(L=>!L.private).map(L=>({id:L.id,kind:L.kind,label:L.cfg.label,mode:L.cfg.mode,map:L.cfg.map,max:L.cfg.max,
    count:L.members.size,startsIn:Math.max(0,Math.ceil((L.startsAt-now())/1000))}));
}
function pushLobby(L){ const info=lobbyInfo(L); for(const s of L.members.values()) send(s.ws,{t:'lobby',lobby:info,you:s.hid}); }
function joinLobby(seat,L){
  if(seat.match) return send(seat.ws,{t:'error',code:'inmatch',msg:'You are already in a match'});
  if(seat.lobby&&seat.lobby!==L) leaveLobby(seat);
  if(!L.members.has(seat.token)){
    if(L.members.size>=L.cfg.max) return send(seat.ws,{t:'error',code:'full',msg:'That lobby is full'});
    let nm=seat.name, k=2; while([...L.members.values()].some(s=>s.name===nm)) nm=seat.name.slice(0,17)+' '+(k++);
    seat.lobbyName=nm; seat.color=pickColor(L,seat.colorKey); L.members.set(seat.token,seat);
  }
  seat.lobby=L; if(L.private&&!L.host) L.host=seat.hid;
  pushLobby(L);
}
function leaveLobby(seat){
  const L=seat.lobby; if(!L) return; L.members.delete(seat.token); seat.lobby=null;
  if(L.private){ if(L.host===seat.hid){ const n=L.members.values().next().value; L.host=n?n.hid:null; } if(!L.members.size) lobbies.delete(L.id); }
  send(seat.ws,{t:'left'}); pushLobby(L);
}
function ensurePublic(){ for(const k of Object.keys(PUBLIC)) if(![...lobbies.values()].some(L=>L.kind===k)) makeLobby(k,Object.assign({},PUBLIC[k])); }

/* ---------------- matches ---------------- */
function startMatch(L){
  lobbies.delete(L.id);
  const members=[...L.members.values()];
  if(!members.length) return;
  if(matches.size>=MAX_MATCHES){ for(const s of members){ s.lobby=null; send(s.ws,{t:'error',code:'busy',msg:'The server is full right now. Try again in a minute.'}); } return; }
  const c=L.cfg; const empty=Math.max(0,c.max-members.length);
  const cfg={map:c.map,nations:c.nations,bots:c.bots+empty,tribes:c.tribes,teams:c.teams||0,duration:c.duration,diff:c.diff,
    tfSpan:c.duration,nukeAfter:Math.round(c.duration*0.4),spawnTime:15,label:c.label,mode:c.mode};
  const seed=crypto.randomInt(1,2**31-1);
  const humans=members.map(s=>({id:s.hid,name:s.lobbyName||s.name,color:s.color}));
  const M={id:rid(6),seed,cfg,humans,tick:0,log:[],pending:[],hashes:new Map(),seats:new Map(),created:now(),next:now()+TICK_MS,
    desyncs:0,G:null,rs:0,over:false,endAt:0,label:c.label,private:L.private};
  E.seed(seed);
  M.G=E.newGame(Object.assign({},cfg,{humans:humans.map(h=>({id:h.id,name:h.name})),unitsInStep:true,assign:E.mpAssign(cfg.diff)}));
  M.rs=E.rngState();
  for(const p of M.G.players) if(p&&p.hid!=null) M.pidOf=Object.assign(M.pidOf||{},{[p.hid]:p.id});
  for(const s of members){ s.lobby=null; s.match=M; s.pid=M.pidOf[s.hid]; M.seats.set(s.hid,s); }
  matches.set(M.id,M); stats.matchesPlayed++;
  const start={t:'start',m:matchInfo(M)};
  for(const s of members) send(s.ws,Object.assign({you:s.hid},start));
  console.log(`[match ${M.id}] start ${c.label} humans=${humans.length} bots=${cfg.bots} seed=${seed}`);
}
function matchInfo(M){ return {id:M.id,seed:M.seed,cfg:M.cfg,humans:M.humans,sim:SIM_VERSION,tick:M.tick}; }
function tickMatch(M){
  const t0=process.hrtime.bigint();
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
  const ms=Number(process.hrtime.bigint()-t0)/1e6; if(ms>stats.maxTickMs) stats.maxTickMs=ms; stats.tickCount=(stats.tickCount||0)+1; stats.tickMsTotal=(stats.tickMsTotal||0)+ms;
  if(M.G.over&&!M.over){ M.over=true; M.endAt=now()+120000; console.log(`[match ${M.id}] over at tick ${n}`); }
}
function endMatch(M,reason){
  matches.delete(M.id);
  for(const s of M.seats.values()){ if(s.match===M){ s.match=null; send(s.ws,{t:'end',reason}); } if(!s.connected) seats.delete(s.token); }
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
    if(m.proto!==PROTO||m.sim!==SIM_VERSION) return send(ws,{t:'error',code:'version',msg:'This game version does not match the server. Reload the page to update.',sim:SIM_VERSION});
    if(m.token&&seats.has(m.token)){ seat=seats.get(m.token); if(seat.ws&&seat.ws!==ws){ try{ seat.ws.close(4000,'replaced'); }catch(e){} } }
    else { seat={token:rid(16),hid:nextHid++,lobby:null,match:null,pid:0,catching:false}; seats.set(seat.token,seat); }
    seat.name=cleanName(m.name); seat.colorKey=COLORS[m.color]?m.color:'default'; if(!seat.color) seat.color=(COLORS[seat.colorKey]).slice();
    seat.ws=ws; seat.connected=true; seat.lost=0; ws.seat=seat;
    send(ws,{t:'welcome',hid:seat.hid,token:seat.token,sim:SIM_VERSION,region:REGION,lobbies:publicList()});
    if(seat.match) catchup(seat); else if(seat.lobby) pushLobby(seat.lobby);
    return;
  }
  if(!seat) return;
  switch(m.t){
    case 'ping': return send(ws,{t:'pong',n:m.n});
    case 'list': return send(ws,{t:'lobbies',list:publicList()});
    case 'join': {
      let L=null;
      if(m.code){ const code=String(m.code).toUpperCase().replace(/[^A-Z]/g,''); L=[...lobbies.values()].find(x=>x.code===code); if(!L) return send(ws,{t:'error',code:'nocode',msg:'No lobby with that code'}); }
      else if(m.kind&&PUBLIC[m.kind]){ ensurePublic(); L=[...lobbies.values()].find(x=>x.kind===m.kind); }
      else if(m.id) L=lobbies.get(m.id);
      if(!L) return send(ws,{t:'error',code:'nolobby',msg:'That lobby is gone'});
      return joinLobby(seat,L);
    }
    case 'create': {
      const mp=PRIVATE_MAPS[m.map]?m.map:'med'; const base=PRIVATE_MAPS[mp];
      const dur=[360,600,900,1200,1800].includes(m.duration)||(process.env.ALLOW_SHORT&&m.duration===120)?m.duration:600;
      const diff=['easy','normal','hard','insane'].includes(m.diff)?m.diff:'normal';
      const teams=m.mode==='teams'?3:0;
      const L=makeLobby('private',{label:base.label+(teams?' • 3 Teams':''),mode:teams?'teams':'ffa',map:mp,nations:base.nations,bots:m.bots===false?0:base.bots,tribes:base.tribes,teams,max:base.max,duration:dur,diff,fill:m.bots!==false});
      if(m.bots===false) L.cfg.fillBots=false;
      return joinLobby(seat,L);
    }
    case 'start': { const L=seat.lobby; if(!L||!L.private||L.host!==seat.hid) return; if(L.cfg.fillBots===false) L.cfg.max=L.members.size; return startMatch(L); }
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
function onClose(ws){
  clients.delete(ws); const seat=ws.seat; if(!seat||seat.ws!==ws) return;
  seat.connected=false; seat.lost=now(); seat.ws=null;
  if(seat.lobby) pushLobby(seat.lobby);
}

/* ---------------- http + ws ---------------- */
const server=http.createServer((req,res)=>{
  const url=(req.url||'/').split('?')[0];
  const head={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'};
  if(url==='/health'||url==='/'){ res.writeHead(200,head); return res.end(JSON.stringify({ok:true,name:'reel-conquest-server',sim:SIM_VERSION,proto:PROTO,region:REGION,
    clients:clients.size,lobbies:lobbies.size,matches:matches.size,uptime:Math.round((now()-stats.started)/1000)})); }
  if(url==='/stats'){ res.writeHead(200,head); return res.end(JSON.stringify(Object.assign({clients:clients.size,lobbies:lobbies.size,matches:matches.size,
    avgTickMs:stats.tickCount?+(stats.tickMsTotal/stats.tickCount).toFixed(3):0,cpu:process.cpuUsage(),rssMB:Math.round(process.memoryUsage().rss/1048576),
    perMatch:[...matches.values()].map(M=>({id:M.id,label:M.label,tick:M.tick,humans:M.humans.length,connected:[...M.seats.values()].filter(s=>s.connected).length,desyncs:M.desyncs}))},stats))); }
  res.writeHead(404,head); res.end('{"ok":false}');
});
const wss=new WebSocketServer({server,maxPayload:8*1024,perMessageDeflate:false});
wss.on('connection',(ws,req)=>{
  const origin=req.headers.origin||'';
  if(ORIGINS.length&&!ORIGINS.includes(origin)){ ws.close(4003,'origin'); return; }
  if(clients.size>=MAX_CLIENTS){ send(ws,{t:'error',code:'busy',msg:'The server is full right now.'}); ws.close(); return; }
  clients.add(ws); ws.alive=true; ws.rl={t:0,n:0};
  ws.on('pong',()=>{ ws.alive=true; });
  ws.on('message',d=>onMessage(ws,d));
  ws.on('close',()=>onClose(ws));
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
  const list=JSON.stringify({t:'lobbies',list:publicList()});
  for(const ws of clients){ const s=ws.seat; if(s&&!s.match&&ws.readyState===1) ws.send(list); }
  for(const [tok,s] of seats) if(!s.connected&&!s.lobby&&!s.match&&t-s.lost>60000) seats.delete(tok);
},1000);
// dead socket sweep
setInterval(()=>{ for(const ws of clients){ if(!ws.alive){ ws.terminate(); continue; } ws.alive=false; try{ ws.ping(); }catch(e){} } },15000);

ensurePublic();
server.listen(PORT,HOST,()=>console.log(`Reel Conquest server on ${HOST}:${PORT} sim=${SIM_VERSION} region=${REGION}`));
process.on('SIGTERM',()=>{ console.log('shutting down'); for(const ws of clients){ try{ ws.close(1001,'restart'); }catch(e){} } server.close(()=>process.exit(0)); setTimeout(()=>process.exit(0),3000); });
