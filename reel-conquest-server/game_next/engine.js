(function(){
'use strict';
const ROOT=(typeof window!=='undefined')?window:globalThis;
const D = ROOT.RWDATA;
const E = ROOT.RWE = {};
const Math = ROOT.DMATH || ROOT.Math; // deterministic math (js/dmath.js)
const sq = v => v*v;
let rs = 0, seeded = false;
function mrand(){ rs|=0; rs=rs+0x6D2B79F5|0; let t=Math.imul(rs^rs>>>15,1|rs); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }
let rnd = Math.random;
E.seed=function(s){ if(s==null){ seeded=false; rnd=Math.random; } else { seeded=true; rs=s|0; rnd=mrand; } };
E.rngState=()=>rs;
const ri = n => (rnd()*n)|0;
const clamp = (v,a,b) => v<a?a:v>b?b:v;
E.clamp = clamp;

/* ---------- number format ---------- */
function fmt(n){
  n = Math.max(0, n);
  if (n < 1000) return String(Math.floor(n));
  const u = n < 1e6 ? ['K',1e3] : n < 1e9 ? ['M',1e6] : ['B',1e9];
  const v = n / u[1];
  let s = v >= 100 ? Math.floor(v).toString() : v >= 10 ? (Math.floor(v*10)/10).toFixed(1) : (Math.floor(v*100)/100).toFixed(2);
  if (s.indexOf('.') >= 0) s = s.replace(/0+$/,'').replace(/\.$/,'');
  return s + u[0];
}
E.fmt = fmt;

/* ---------- map ---------- */
const mapCache = {};
function loadMap(key){
  if (mapCache[key]) return mapCache[key];
  const m = ROOT.MAPS[key];
  const W = m.w, H = m.h, N = W*H;
  const land = new Uint8Array(N), terr = new Uint8Array(N);
  if (m.t){ let i=0; const runs=m.t.split(','); for(let k=0;k<runs.length;k++){ const r=runs[k]; const v=r.charCodeAt(0)-48; const n=parseInt(r.slice(1),36); terr.fill(v,i,i+n); i+=n; } for(let t=0;t<N;t++) land[t]=terr[t]?1:0; }
  else { const runs = m.rle.split(','); let i = 0, v = 0; for (let k=0;k<runs.length;k++){ const n = parseInt(runs[k],36); if (v) { land.fill(1,i,i+n); terr.fill(2,i,i+n);} i+=n; v^=1; } }
  // coast + landmass ids + distances
  const coast = new Uint8Array(N);
  const wdist = new Uint8Array(N); // water distance to land (0 = land/far)
  const ldist = new Uint8Array(N); // land distance to sea
  const q = new Int32Array(N);
  let qh=0, qt=0;
  for (let t=0;t<N;t++){
    if (!land[t]) continue;
    const x=t%W, y=(t/W)|0;
    if ((x>0&&!land[t-1])||(x<W-1&&!land[t+1])||(y>0&&!land[t-W])||(y<H-1&&!land[t+W])) { coast[t]=1; }
  }
  // water distance
  for (let t=0;t<N;t++) if (coast[t]) { q[qt++]=t; }
  const seen = new Uint8Array(N);
  for (let k=0;k<qt;k++) seen[q[k]]=1;
  while(qh<qt){
    const t=q[qh++]; const d = land[t]?0:wdist[t]; if (d>=8) continue;
    const x=t%W;
    const nb=[x>0?t-1:-1,x<W-1?t+1:-1,t-W,t+W];
    for (const n of nb){ if(n<0||n>=N||seen[n]||land[n]) continue; seen[n]=1; wdist[n]=d+1; q[qt++]=n; }
  }
  // land distance inland
  qh=0;qt=0; seen.fill(0);
  for (let t=0;t<N;t++) if (coast[t]) { q[qt++]=t; seen[t]=1; ldist[t]=1; }
  while(qh<qt){
    const t=q[qh++]; const d=ldist[t]; if(d>=60) continue; const x=t%W;
    const nb=[x>0?t-1:-1,x<W-1?t+1:-1,t-W,t+W];
    for (const n of nb){ if(n<0||n>=N||seen[n]||!land[n]) continue; seen[n]=1; ldist[n]=d+1; q[qt++]=n; }
  }
  // landmass
  const mass = new Int32Array(N).fill(-1);
  let mid=0;
  for (let s=0;s<N;s++){
    if(!land[s]||mass[s]>=0) continue;
    qh=0;qt=0;q[qt++]=s;mass[s]=mid;
    while(qh<qt){ const t=q[qh++]; const x=t%W;
      const nb=[x>0?t-1:-1,x<W-1?t+1:-1,t-W,t+W];
      for (const n of nb){ if(n<0||n>=N||!land[n]||mass[n]>=0) continue; mass[n]=mid; q[qt++]=n; } }
    mid++;
  }
  let totalLand=0; for (let t=0;t<N;t++) totalLand+=land[t];
  // coarse water grid for boats
  const CS=4, cw=Math.ceil(W/CS), ch=Math.ceil(H/CS);
  const cwater=new Uint8Array(cw*ch);
  for (let t=0;t<N;t++) if(!land[t]){ cwater[((t/W|0)/CS|0)*cw + ((t%W)/CS|0)] = 1; }
  const M = {key,W,H,N,land,terr,coast,wdist,ldist,mass,totalLand,CS,cw,ch,cwater,
    lon0:m.lon0,lon1:m.lon1,lat0:m.lat0,lat1:m.lat1};
  M.toTile = (lon,lat)=>[Math.round((lon-M.lon0)/(M.lon1-M.lon0)*W), Math.round((M.lat1-lat)/(M.lat1-M.lat0)*H)];
  M.bg = (typeof document!=='undefined') ? makeBg(M) : null;
  mapCache[key]=M;
  return M;
}
E.loadMap = loadMap;

function makeBg(M){
  const {W,H,N,land,wdist,terr}=M;
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  const g=c.getContext('2d'); const img=g.createImageData(W,H); const d=img.data;
  const oc=[58,103,144], gl=[132,166,176];
  const PAL=[null,[181,203,170],[228,216,198],[223,227,231],[96,142,178]];
  for (let t=0;t<N;t++){
    const i=t*4;
    if(!land[t]){
      const w=wdist[t]; let f = w? Math.pow(Math.max(0,(9-w)/8),1.6)*0.75 : 0;
      d[i]=oc[0]+(gl[0]-oc[0])*f; d[i+1]=oc[1]+(gl[1]-oc[1])*f; d[i+2]=oc[2]+(gl[2]-oc[2])*f; d[i+3]=255;
    } else {
      const p=PAL[terr[t]]||PAL[2]; const nz=((t*2654435761)>>>0)%5-2;
      d[i]=p[0]+nz; d[i+1]=p[1]+nz; d[i+2]=p[2]+nz; d[i+3]=255;
    }
  }
  g.putImageData(img,0,0);
  M.bgImg = img; M.bgCtx = g;
  return c;
}

/* ---------- colours ---------- */
function hsl(h,s,l){ s/=100;l/=100; const k=n=>(n+h/30)%12, a=s*Math.min(l,1-l), f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1))); return [Math.round(f(0)*255),Math.round(f(8)*255),Math.round(f(4)*255)]; }
const PASTEL_HUES=[52,330,275,175,210,30,100,0,190,300,140,15,245,75,350,160,225,40,290,120];
let hueIdx=0;
let avoidHue=-1;
function pastel(){ let h; for(let k=0;k<30;k++){ h=(PASTEL_HUES[hueIdx%PASTEL_HUES.length] + Math.floor(hueIdx/PASTEL_HUES.length)*9)%360; hueIdx++; const dh=Math.abs(((h-avoidHue)%360+540)%360-180); if(avoidHue<0||dh>22) break; } const s=55+ri(20), l=72+ri(8); return h*1000+s*10+l/10; }
function colorSet(h,s,l){ const c=hsl(h,Math.min(75,s),62), e=hsl(h,Math.min(70,s+4),45), lab=hsl(h,Math.min(65,s),36); return {c,e,css:`rgb(${c})`,ecss:`rgb(${e})`,lcss:`rgb(${lab})`}; }
const TRIBE_CS={c:[196,196,196],e:[160,160,160],css:'rgb(196,196,196)',ecss:'rgb(150,150,150)',lcss:'rgb(110,110,110)'};
const TA=['Ember','Walrus','River','Moon','Hail','Stone','Frost','Sun','Iron','Ash','Wolf','Raven','Oak','Salt','Thunder','Mist','Bear','Elk','Copper','Storm','Willow','Dune','Fern','Pine','Coral','Night','Dawn','Red','Bramble','Cinder','Flint','Owl','Heron','Badger','Lynx','Marsh','Cliff','Amber','Thorn','Gale'];
const TB=[a=>a+'crest Hearth',a=>a+' Tribe',a=>a+'hold Circle',a=>a+' Swallow',a=>a+'hearth',a=>a+' Clan',a=>a+'wood Kin',a=>a+'fall Band',a=>a+' Lodge',a=>a+'stone Circle',a=>a+' Hollow'];
function tribeName(used){ for(let k=0;k<30;k++){ const n=TB[ri(TB.length)](TA[ri(TA.length)]); if(!used.has(n)){used.add(n);return n;} } return 'Tribe '+used.size; }
E.TRIBE_CS=TRIBE_CS;
E.colorSet=colorSet;

/* ---------- game ---------- */
const TEAM_HUES=[[0,'Red'],[212,'Blue'],[130,'Green']];
let G=null;
E.get=()=>G;

function newGame(opts){
  const M=loadMap(opts.map);
  hueIdx=ri(20); avoidHue=opts.hue!=null?opts.hue:-1;
  G={M,opts,owner:new Uint16Array(M.N),players:[null],attacks:[],boats:[],trade:[],warships:[],missiles:[],buildings:[],bAt:new Map(),
    effects:[],allies:new Set(),proposals:[],tick:0,time:0,phase:'spawn',spawnLeft:30,deploy:null,timeLeft:opts.duration||360,me:0,paused:false,
    dirty:[1e9,1e9,-1,-1],events:[],fallout:new Map(),fishers:[],allyExp:new Map(),mirvs:0,playT:0,pathCache:new Map(),flash:new Map(),flashOn:false,over:null,teams:opts.teams||0,popCount:0,uid:0};
  if(typeof document!=='undefined'){ const c=document.createElement('canvas'); c.width=M.W;c.height=M.H; G.tc=c; G.tctx=c.getContext('2d'); G.timg=G.tctx.createImageData(M.W,M.H); }
  else G.timg={data:new Uint8ClampedArray(M.N*4)};
  // human
  if(opts.humans){ for(const h of opts.humans){ const p=addPlayer({name:h.name,kind:'human',color:h.color||TRIBE_CS}); p.hid=h.id; } G.me=0; if(opts.spawnTime) G.spawnLeft=opts.spawnTime; }
  else if(!opts.headless){ const me=addPlayer({name:opts.name||'Player',kind:'human',color:opts.color}); G.me=me.id; if (G.teams) me.team=0; }
  // nations & bots
  const nat=(D.NATIONS[opts.map]||[]).slice();
  shuffle(nat);
  const nNat=Math.min(nat.length,opts.nations||0);
  const names=shuffle(D.USERNAMES.slice());
  for(let i=0;i<nNat;i++){ const [n,lon,lat]=nat[i]; addPlayer({name:n,kind:'nation',lon,lat}); }
  for(let i=0;i<(opts.bots||0);i++){ addPlayer({name:names[i%names.length],kind:'bot'}); }
  const used=new Set(); for(let i=0;i<(opts.tribes||0);i++){ const p=addPlayer({name:tribeName(used),kind:'tribe'}); p.w=ROOT.RWAI.TRIBE; }
  if (G.teams){
    const ps=G.players.filter(p=>p&&p.kind!=='tribe'); const order=shuffle((opts.headless||opts.humans)?ps.slice():ps.slice(1));
    order.forEach((p,i)=>{p.team=(opts.humans?i:i+1)%G.teams;});
    for (const p of ps){ const th=TEAM_HUES[p.team][0]; const cs=colorSet((th+ri(18)-9+360)%360,55+ri(20),66+ri(14)); p.color=cs.c;p.edge=cs.e;p.css=cs.css;p.ecss=cs.ecss; }
    for (const a of ps) for (const b of ps) if(a.id<b.id && a.team===b.team) G.allies.add(a.id*4096+b.id);
  }
  // policies
  let bi=0; for (const p of G.players) if(p && p.kind!=='human' && p.kind!=='tribe'){ if(opts.assign) opts.assign(p,bi); bi++; }
  // bots pick spawn now
  for (const p of G.players) if(p && p.kind!=='human') spawnBot(p);
  return G;
}
E.newGame=newGame;

function shuffle(a){ for(let i=a.length-1;i>0;i--){const j=ri(i+1);[a[i],a[j]]=[a[j],a[i]];} return a; }

function addPlayer(o){
  const id=G.players.length;
  let cs;
  if (o.color) cs=o.color; else if(o.kind==='tribe') cs=TRIBE_CS; else { const v=pastel(); cs=colorSet(Math.floor(v/1000),Math.floor(v%1000/10),Math.round((v%10)*10)); }
  const p={id,name:o.name,kind:o.kind,color:cs.c,edge:cs.e,css:cs.css,ecss:cs.ecss,troops:startTroops(o.kind),gold:0,
    tiles:0,sx:0,sy:0,border:new Set(),alive:true,team:-1,capX:-1,capY:-1,lx:0,ly:0,lt:-1,traitor:0,boats:0,lon:o.lon,lat:o.lat,
    ai:{t:2+rnd()*3,agg:0.6+rnd()*0.8},cd:{strike:0,shell:0},growth:0,cap:0,spawned:false,lastAttackedBy:0,lastAttackT:-99,eliminatedAt:0};
  G.players.push(p);
  return p;
}

/* ---------- tiles ---------- */
function markDirty(x,y){ const d=G.dirty; if(x<d[0])d[0]=x; if(y<d[1])d[1]=y; if(x>d[2])d[2]=x; if(y>d[3])d[3]=y; }
function isEdge(t,o){
  const M=G.M,W=M.W,ow=G.owner; const x=t%W;
  if (x===0||ow[t-1]!==o) return true;
  if (x===W-1||ow[t+1]!==o) return true;
  if (t<W||ow[t-W]!==o) return true;
  if (t>=M.N-W||ow[t+W]!==o) return true;
  return false;
}
function upd(t){
  const o=G.owner[t], d=G.timg.data, i=t*4;
  if(!o){ d[i+3]=0; return; }
  const p=G.players[o]; const e=isEdge(t,o);
  if(e) p.border.add(t); else p.border.delete(t);
  const c=e?p.edge:p.color; d[i]=c[0];d[i+1]=c[1];d[i+2]=c[2];d[i+3]=e?255:(p.kind==='tribe'?95:128);
  if(G.flash && !e && G.flashOn){ const f=G.flash.get(t); if(f!==undefined){ d[i]=Math.min(255,c[0]+60); d[i+1]=Math.min(255,c[1]+60); d[i+2]=Math.min(255,c[2]+60); d[i+3]=200; } }
}
function setOwner(t,o){
  const ow=G.owner, old=ow[t]; if(old===o) return;
  const M=G.M,W=M.W; const x=t%W, y=(t/W)|0;
  if(old){ const p=G.players[old]; p.tiles--; p.sx-=x; p.sy-=y; p.border.delete(t); }
  ow[t]=o;
  if(G.flashOn && o && (o===G.me||old===G.me) && G.flash.size<9000) G.flash.set(t,G.time);
  if(o){ const p=G.players[o]; p.tiles++; p.sx+=x; p.sy+=y; }
  upd(t);
  if(x>0&&M.land[t-1]) upd(t-1);
  if(x<W-1&&M.land[t+1]) upd(t+1);
  if(t>=W&&M.land[t-W]) upd(t-W);
  if(t<M.N-W&&M.land[t+W]) upd(t+W);
  markDirty(x-1,y-1); markDirty(x+1,y+1);
  const b=G.bAt.get(t);
  if(b){ if(!o){ removeBuilding(b); } else b.owner=o; }
  if(o===G.me && old!==G.me) G.popCount++;
}
E.setOwner=setOwner;
function repaintPlayer(p){ for(let t=0;t<G.M.N;t++) if(G.owner[t]===p.id) upd(t); G.dirty=[0,0,G.M.W-1,G.M.H-1]; }
E.repaintPlayer=repaintPlayer;

function nbrs(t){ const W=G.M.W,N=G.M.N,x=t%W; return [x>0?t-1:-1,x<W-1?t+1:-1,t>=W?t-W:-1,t<N-W?t+W:-1]; }

/* ---------- spawning ---------- */
function claimDisk(p,cx,cy,r){
  const M=G.M;
  for(let y=cy-r;y<=cy+r;y++) for(let x=cx-r;x<=cx+r;x++){
    if(x<0||y<0||x>=M.W||y>=M.H) continue; if(sq(x-cx)+sq(y-cy)>r*r+1) continue;
    const t=y*M.W+x; if(M.land[t]&&!G.owner[t]&&M.mass[t]===M.mass[cy*M.W+cx]) setOwner(t,p.id);
  }
  p.capX=cx;p.capY=cy;p.spawned=true;
}
function freeSpot(cx,cy,maxR,minDist){
  const M=G.M;
  for(let r=0;r<=maxR;r+=1){
    for(let k=0;k<Math.max(8,r*6);k++){
      const a=rnd()*Math.PI*2; const x=Math.round(cx+Math.cos(a)*r), y=Math.round(cy+Math.sin(a)*r);
      if(x<2||y<2||x>=M.W-2||y>=M.H-2) continue; const t=y*M.W+x;
      if(!M.land[t]||G.owner[t]) continue;
      if(minDist && G.players.some(p=>p&&p.spawned&&sq(p.capX-x)+sq(p.capY-y)<minDist*minDist)) continue;
      return [x,y];
    }
  }
  return null;
}
function randomLand(){ const M=G.M; for(let i=0;i<5000;i++){ const t=ri(M.N); if(M.land[t]&&!G.owner[t]&&M.ldist[t]>2) return [t%M.W,(t/M.W)|0]; } return null; }
function spawnBot(p){
  let s=null;
  const md=p.kind==='tribe'?11:14;
  if(p.lon!==undefined){ const [x,y]=G.M.toTile(p.lon,p.lat); s=freeSpot(x,y,30,12); }
  for(let i=0;!s&&i<40;i++){ const r=randomLand(); if(r) s=freeSpot(r[0],r[1],3,md); }
  if(!s) s=randomLand();
  if(s) claimDisk(p,s[0],s[1],p.kind==='tribe'?3:4);
}
function diskFree(cx,cy,r,pid){
  const M=G.M; const m=M.mass[cy*M.W+cx]; let n=0;
  for(let y=cy-r;y<=cy+r;y++) for(let x=cx-r;x<=cx+r;x++){
    if(x<0||y<0||x>=M.W||y>=M.H) continue; if(sq(x-cx)+sq(y-cy)>r*r+1) continue;
    const t=y*M.W+x; if(M.land[t]&&M.mass[t]===m&&(!G.owner[t]||G.owner[t]===pid)) n++;
  }
  return n;
}
function placeHuman(x,y,pid){
  if(pid==null) pid=G.me; const M=G.M, me=G.players[pid]; if(!me) return false; x|=0; y|=0; const t=y*M.W+x;
  if(x<0||y<0||x>=M.W||y>=M.H||!M.land[t]) return false;
  if(G.owner[t]&&G.owner[t]!==pid) return false;
  // Spawn guarantee: the claimed disk must have real room. A click on a free
  // tile inside someone else's empire used to yield a tiny enclave; now we
  // relocate to the nearest spot around the click (same land mass) whose
  // radius-4 disk has enough free tiles, preferring distance from other
  // capitals. Deterministic scan (ascending, strict improvement wins).
  const m=M.mass[t]; let best=null;
  for(let pass=0;pass<3&&!best;pass++){
    for(let dy=-40;dy<=40;dy++) for(let dx=-40;dx<=40;dx++){
      const cx=x+dx, cy=y+dy; if(cx<0||cy<0||cx>=M.W||cy>=M.H) continue;
      const c=cy*M.W+cx; if(!M.land[c]||M.mass[c]!==m||(G.owner[c]&&G.owner[c]!==pid)) continue;
      const free=diskFree(cx,cy,4,pid); if(free<(pass<2?25:10)) continue;
      if(pass===0){ let near=false; for(const p of G.players){ if(p&&p!==me&&p.spawned&&sq(p.capX-cx)+sq(p.capY-cy)<100){ near=true; break; } } if(near) continue; }
      const d=sq(dx)+sq(dy);
      if(!best||free>best.free||(free===best.free&&d<best.d)) best={x:cx,y:cy,free,d};
    }
  }
  if(!best) return false;
  // clear old
  if(me.spawned){ for(let k=0;k<M.N;k++) if(G.owner[k]===pid) setOwner(k,0); }
  claimDisk(me,best.x,best.y,4);
  return true;
}
E.placeHuman=placeHuman;
E.respawn=function(p,x,y){ const M=G.M; for(let k=0;k<M.N;k++) if(G.owner[k]===p.id) setOwner(k,0); claimDisk(p,x,y,4); };
function autoSpawnHuman(me){ if(!me) me=G.players[G.me]; if(!me||me.spawned) return; const M=G.M;
  // Fair auto-spawn: prefer roomy disks far from other capitals, relaxing the
  // requirements in passes. A deterministic fallback scan guarantees a tile is
  // always claimed — the old sampler could leave a player with 0 tiles.
  const capDist=(x,y)=>{ let d=1e12; for(const p of G.players){ if(p&&p!==me&&p.spawned){ const q=sq(p.capX-x)+sq(p.capY-y); if(q<d)d=q; } } return d; };
  let best=null;
  const passes=[[60,40],[30,25],[14,10],[0,1]];
  for(const [md,need] of passes){
    for(let i=0;i<60;i++){ const r=randomLand(); if(!r) continue; const s=freeSpot(r[0],r[1],2,md); if(!s) continue;
      const free=diskFree(s[0],s[1],4,me.id); if(free<need) continue;
      const d=capDist(s[0],s[1]);
      if(!best||free>best.free||(free===best.free&&d>best.d)) best={x:s[0],y:s[1],free,d};
      if(free>=40&&d>=3600) break; }
    if(best) break;
  }
  if(!best){ for(let t=0;t<M.N;t++){ if(M.land[t]&&!G.owner[t]){ const x=t%M.W,y=(t/M.W)|0; if(diskFree(x,y,4,me.id)>=1){ best={x,y}; break; } } } }
  if(best) claimDisk(me,best.x,best.y,4); }

/* ---------- alliances ---------- */
function akey(a,b){ return a<b?a*4096+b:b*4096+a; }
function allied(a,b){ return a!==b && G.allies.has(akey(a,b)); }
E.allied=allied;
function makeAlly(a,b){ G.allies.add(akey(a,b)); if(!G.teams) G.allyExp.set(akey(a,b),{t:G.time+RULES.allyDur,warned:false,renew:false}); for(const A of G.attacks){ if((A.a===a&&A.d===b)||(A.a===b&&A.d===a)) A.cancel=true; } }
function breakAlly(a,b){ if(!allied(a,b))return; G.allies.delete(akey(a,b)); G.allyExp.delete(akey(a,b)); G.players[a].traitor=G.time+RULES.traitorDur; emit({type:'traitor',a,b}); }
E.breakAlly=breakAlly;
function propose(a,b){
  const A=G.players[a],B=G.players[b]; if(!B||!B.alive||allied(a,b)) return;
  if(G.proposals.some(p=>p.a===a&&p.b===b)) return;
  G.proposals.push({a,b,t:G.time+1.2+rnd()*1.5});
  if(a===G.me) emit({type:'proposed',b});
  if(b===G.me) emit({type:'request',a});
}
E.propose=propose;
function acceptProposal(pr){
  const A=G.players[pr.a],B=G.players[pr.b];
  makeAlly(pr.a,pr.b); emit({type:'allied',a:pr.a,b:pr.b});
}
function isHum(id){ const p=G.players[id]; return !!p&&p.kind==='human'; }
// difficulty behaviour (tiers[diff].soft): how nations treat human players; formulas stay untouched
const humLike=O=>!!O&&(O.kind==='human'||O.scriptedHuman===true);
function softOf(p){ if(p.soft!==undefined) return p.soft; let s=null; if(p.kind==='nation'){ const T=ROOT.RWAI&&ROOT.RWAI.TRAINED, t=T&&T.tiers&&T.tiers[G.opts.diff||'normal']; s=t&&t.soft||null; } p.soft=s; return s; }
E.acceptFromBot=function(botId,pid){ if(pid==null) pid=G.me; const i=G.proposals.findIndex(p=>p.a===botId&&p.b===pid); if(i>=0){ acceptProposal(G.proposals[i]); G.proposals.splice(i,1);} };
function tickProposals(){
  for(let i=G.proposals.length-1;i>=0;i--){
    const pr=G.proposals[i]; if(G.time<pr.t) continue;
    if(isHum(pr.b)){ if(G.time>pr.t+20){ G.proposals.splice(i,1);} continue; } // wait for the human
    G.proposals.splice(i,1);
    const A=G.players[pr.a],B=G.players[pr.b]; if(!A.alive||!B.alive) continue;
    let ch;
    if(B.w){ ch = A.troops>=B.troops*B.w.allyAcc ? 0.85 : 0.12; if(A.traitor>G.time) ch=0.04; const S=softOf(B); if(S&&S.allyHum!=null&&humLike(A)&&!(A.traitor>G.time)) ch=Math.max(ch,S.allyHum); }
    else { ch = A.troops>=B.troops*0.6 ? 0.8 : 0.35; if(A.traitor>G.time) ch=0.1; }
    const nAllies=countAllies(B.id); if(nAllies>3) ch*=0.4;
    if(B.noAlly) ch=0;
    if(rnd()<ch){ acceptProposal(pr); } else if(pr.a===G.me) emit({type:'rejected',b:pr.b});
  }
}
function tickAlliances(){
  for(const [k,e] of G.allyExp){
    const a=Math.floor(k/4096), b=k%4096; const A=G.players[a],B=G.players[b];
    if(!G.allies.has(k)||!A||!B||!A.alive||!B.alive){ G.allyExp.delete(k); continue; }
    const mine=a===G.me||b===G.me, hum=isHum(a)||isHum(b);
    if(!e.warned && G.time>=e.t-RULES.allyWarn){ e.warned=true; if(mine) emit({type:'allyRenew',o:a===G.me?b:a}); }
    if(G.time>=e.t){
      let keep=false;
      if(hum) keep=e.renew && rnd()<0.85;
      else { const wa=A.w,wb=B.w; keep=rnd()<0.55*((wa?wa.allyP*10:0.5)+(wb?wb.allyP*10:0.5))/2+0.25; if(hostile(a,b)) keep=false; }
      if(keep){ e.t=G.time+RULES.allyDur; e.warned=false; e.renew=false; if(mine) emit({type:'allyRenewed',o:a===G.me?b:a}); }
      else { G.allies.delete(k); G.allyExp.delete(k); if(mine) emit({type:'allyExpired',o:a===G.me?b:a}); }
    }
  }
}
E.renewAlly=function(o,pid){ if(pid==null) pid=G.me; const e=G.allyExp.get(akey(pid,o)); if(e) e.renew=true; };
E.allyLeft=function(o){ const e=G.allyExp.get(akey(G.me,o)); return e?Math.max(0,e.t-G.time):null; };
function countAllies(id){ let n=0; for(const p of G.players) if(p&&p.alive&&allied(id,p.id)) n++; return n; }

function emit(e){ G.events.push(e); }

/* ---------- stats ---------- */
/* ---------- rules (OpenFront-style economy; own implementation) ---------- */
const DIFF={easy:{cap:0.5,grow:0.9,start:12500},normal:{cap:0.75,grow:0.95,start:18750},hard:{cap:1,grow:1,start:25000},insane:{cap:1.25,grow:1.05,start:31250}};
const RULES=E.RULES={tick:0.1,capCity:250000,humanStart:25000,tribeStart:10000,gold:100,tribeGold:50,win:0.8,immunity:5,allyDur:300,allyWarn:30,traitorDur:30,
  samCd:9,samRange:70,siloCd:9,postRange:30,falloutDur:90,ltMid:150000,ltSteep:2.5,ltAtk:0.7,ltDef:0.3,ltSpd:0.73,botDefLoss:0.7,
  build:{city:2,factory:2,port:5,post:5,silo:10,sam:15,airfield:5,artillery:5,railgun:10},
  tradeRate:0.05,trainEvery:15,trainRange:100,trainStops:10,retreatMalus:0.25,
  wsHp:1000,wsDmg:250,wsRate:2,wsTarget:130,wsPatrol:100};
E.DIFF=DIFF;
function diffOf(){ return DIFF[(G&&G.opts.diff)||'normal']||DIFF.normal; }
function ptype(p){ return p.kind==='tribe'?'bot':(p.kind==='nation'?'nation':'human'); }
E.ptype=ptype;
function startTroops(kind){ return kind==='tribe'?RULES.tribeStart:(kind==='nation'?diffOf().start:RULES.humanStart); }
function cap(p){ let c=2*(Math.pow(Math.max(1,p.tiles),0.6)*1000+50000)+(p.cityL||0)*RULES.capCity; const t=ptype(p); if(t==='bot') c/=3; else if(t==='nation') c*=diffOf().cap; return c; }
E.cap=cap;
function density(p){ return p.troops/Math.max(1,p.tiles); }

/* ---------- attacks ---------- */
const T=E.TUNE={};
function landReachable(a,d,t){
  // can attacker reach defender d around tile t by land? (share border on same landmass)
  const M=G.M, A=G.players[a]; const m=M.mass[t];
  for(const b of A.border){ if(M.mass[b]!==m) continue; for(const n of nbrs(b)){ if(n>=0&&M.land[n]&&G.owner[n]===d) return true; } }
  return false;
}
E.landReachable=landReachable;
function startAttack(a,d,troops,seeds){
  const A=G.players[a]; troops=Math.min(troops,A.troops); if(troops<1) return null;
  if(d&&allied(a,d)) return null;
  if(d&&immune(d)) return null;
  let at=G.attacks.find(x=>x.a===a&&x.d===d&&!x.boat&&!seeds);
  if(at){ at.troops+=troops; A.troops-=troops; refillFront(at); return at; }
  at={id:++G.uid,a,d,troops,front:[],inF:new Set(),boat:!!seeds};
  if(seeds){ for(const s of seeds) for(const n of nbrs(s)) addFront(at,n); }
  else refillFront(at);
  if(!at.front.length) return null;
  A.troops-=troops;
  G.attacks.push(at);
  if(d){ const D=G.players[d]; D.lastAttackedBy=a; D.lastAttackT=G.time; if(D.kind==='human') emit({type:'attacked',a,d}); }
  return at;
}
E.startAttack=startAttack;
function immune(d){ const D=G.players[d]; return !!D&&D.kind!=='tribe'&&(G.playT||0)<RULES.immunity; }
E.immune=immune;
function addFront(at,n){ if(n<0||!G.M.land[n]||G.owner[n]!==at.d||at.inF.has(n)) return; at.inF.add(n); at.front.push(n); }
function refillFront(at){ const A=G.players[at.a]; for(const b of A.border) for(const n of nbrs(b)) addFront(at,n); }
const TMAG=[80,100,120], TCOST=[16.5,20,25];
function terrOf(t){ const v=G.M.terr[t]; return v===3?2:(v===2?1:0); }
function sig(x,k,m){ return 1/(1+Math.exp(-k*(x-m))); }
function ltb(n,depth){ return 1-depth*sig(Math.log(Math.max(1,n)),RULES.ltSteep,Math.log(RULES.ltMid)); }
function postsOf(d){ const r=[]; for(const b of G.buildings) if(b.owner===d&&b.type==='post'&&b.ready<=G.time) r.push(b); return r; }
function nearPost(posts,t){ const W=G.M.W,x=t%W,y=(t/W)|0,R=RULES.postRange*RULES.postRange; for(const b of posts) if(sq(b.x-x)+sq(b.y-y)<=R) return true; return false; }
// returns [attackerLoss, defenderLoss, tickFraction]
function attackLogic(A,D,troops,t,border,post){
  const tr=terrOf(t); let mag=TMAG[tr], cost=TCOST[tr];
  if(D&&post){ mag*=5; cost*=3; }
  const fo=G.fallout.get(t); if(fo!==undefined&&fo>G.time){ const f=5-2*Math.min(1,G.fallout.size/G.M.totalLand); mag*=f; cost*=f; }
  if(!D) return [mag/(ptype(A)==='bot'?10:5),0,clamp(2000*cost/Math.max(1,troops),5,100)/(border*2)];
  if(ptype(A)!=='bot'&&ptype(D)==='bot') mag*=RULES.botDefLoss;
  const ld=ltb(D.tiles,RULES.ltDef), trait=D.traitor>G.time;
  const dl=D.troops/Math.max(1,D.tiles), ratio=D.troops/Math.max(1,troops);
  const loss=mag*(trait?0.5:1)*clamp(ratio,0.6,2)*(0.463*ltb(A.tiles,RULES.ltAtk)*ld+0.0039*dl);
  const sc=clamp(ratio,0.82,7.5)*clamp(ratio/20,1,50)/8.55;
  return [loss,dl,sc*cost*ltb(A.tiles,RULES.ltSpd)*ld*(trait?0.8:1)/border];
}
E.attackLogic=(a,d,troops,t)=>attackLogic(G.players[a],d?G.players[d]:null,troops,t,1,false);
function tickAttacks(){
  for(let i=G.attacks.length-1;i>=0;i--){
    const at=G.attacks[i]; const A=G.players[at.a];
    const Dp=at.d?G.players[at.d]:null;
    if(!A.alive||at.cancel||(Dp&&!Dp.alive&&Dp.tiles===0)){ if(A.alive) A.troops+=at.troops*(at.retreat?1-RULES.retreatMalus:1); G.attacks.splice(i,1); continue; }
    const posts=Dp?postsOf(at.d):null;
    const border=Math.max(1,at.front.length)+ri(5);
    let budget=1, guard=0, end=false, gone=false;
    while(budget>0 && guard++<6000){
      if(at.troops<1){ gone=true; break; }
      if(!at.front.length){ refillFront(at); if(!at.front.length){ end=true; break; } }
      const L=at.front.length; let bi=0,bs=-1e9;
      for(let k=0;k<(L>2?3:L);k++){ const j=L>2?ri(L):k; const t=at.front[j]; let s=0; for(const q of nbrs(t)) if(q>=0&&G.owner[q]===at.a) s++; s=s*0.5-terrOf(t)*0.25+rnd()*0.6; if(s>bs){bs=s;bi=j;} }
      const t=at.front[bi]; at.front[bi]=at.front[L-1]; at.front.pop(); at.inF.delete(t);
      if(G.owner[t]!==at.d) continue;
      let adj=false; for(const q of nbrs(t)) if(q>=0&&G.owner[q]===at.a){adj=true;break;}
      if(!adj) continue;
      const r=attackLogic(A,Dp,at.troops,t,border,posts&&posts.length?nearPost(posts,t):false);
      budget-=r[2]; at.troops-=r[0]; if(Dp) Dp.troops=Math.max(0,Dp.troops-r[1]);
      setOwner(t,at.a);
      for(const q of nbrs(t)) addFront(at,q);
    }
    if(gone){ G.attacks.splice(i,1); continue; }
    if(end){ if(at.troops>=1){ A.troops+=at.troops; if(at.a===G.me) emit({type:'ret',n:at.troops}); } G.attacks.splice(i,1); }
  }
}
E.retreat=function(at){ at.cancel=true; at.retreat=true; };

/* ---------- boats (coarse water path) ---------- */
function coastTileOf(p,tx,ty){
  // player's coastal border tile closest to (tx,ty); prefer ports
  let best=-1,bd=1e18; const W=G.M.W;
  for(const b of G.buildings){ if(b.owner===p.id&&b.type==='port'){ const d=sq(b.x-tx)+sq(b.y-ty); if(d<bd){bd=d;best=b.y*W+b.x;} } }
  if(best>=0) return best;
  let k=0;
  for(const t of p.border){ if(!G.M.coast[t]) continue; const x=t%W,y=(t/W)|0; const d=sq(x-tx)+sq(y-ty); if(d<bd){bd=d;best=t;} if(++k>6000) break; }
  return best;
}
function nearestCoastOf(o,t,maxR,fallback){
  const M=G.M,W=M.W,x0=t%W,y0=(t/W)|0;
  if(M.coast[t]&&G.owner[t]===o) return t;
  for(let r=1;r<=maxR;r++){
    let best=-1,bd=1e9;
    for(let y=y0-r;y<=y0+r;y++) for(let x=x0-r;x<=x0+r;x++){
      if(x<0||y<0||x>=W||y>=M.H) continue; if(Math.abs(x-x0)!==r&&Math.abs(y-y0)!==r) continue;
      const q=y*W+x; if(M.coast[q]&&G.owner[q]===o&&M.mass[q]===M.mass[t]){ const d=sq(x-x0)+sq(y-y0); if(d<bd){bd=d;best=q;} }
    }
    if(best>=0) return best;
  }
  // fallback (invade path only): nearest coast tile owned by o anywhere on
  // this land mass, so an inland invade click still lands on the target's
  // coast. Ascending scan with strict < keeps the lowest tile index on ties
  // (deterministic). Building placement (canPlace, maxR=6) must NOT use this:
  // an inland port click has to keep failing with "Must be on your coast".
  if(!fallback) return -1;
  let best=-1,bd=1e18; const m=M.mass[t];
  for(let q=0;q<M.N;q++){ if(M.coast[q]&&G.owner[q]===o&&M.mass[q]===m){ const d=sq(q%W-x0)+sq(((q/W)|0)-y0); if(d<bd){bd=d;best=q;} } }
  return best;
}
function waterPath(s,e){
  const M=G.M,W=M.W,CS=M.CS,cw=M.cw,ch=M.ch;
  const sc=((s/W|0)/CS|0)*cw+((s%W)/CS|0), ec=((e/W|0)/CS|0)*cw+((e%W)/CS|0);
  const prev=new Int32Array(cw*ch).fill(-1); const q=new Int32Array(cw*ch); let h=0,tl=0;
  q[tl++]=sc; prev[sc]=sc; let found=false;
  while(h<tl){ const c=q[h++]; if(c===ec){found=true;break;}
    const cx=c%cw;
    const ns=[cx>0?c-1:-1,cx<cw-1?c+1:-1,c-cw,c+cw,(cx>0?c-cw-1:-1),(cx<cw-1?c-cw+1:-1),(cx>0?c+cw-1:-1),(cx<cw-1?c+cw+1:-1)];
    for(const n of ns){ if(n<0||n>=cw*ch||prev[n]>=0) continue; if(!M.cwater[n]&&n!==ec) continue; prev[n]=c; q[tl++]=n; }
  }
  if(!found) return null;
  const cells=[]; for(let c=ec;;c=prev[c]){ cells.push(c); if(c===sc) break; }
  cells.reverse();
  // string-pull
  const pts=[[s%W+0.5,(s/W|0)+0.5]];
  const cp=c=>[(c%cw)*CS+CS/2,((c/cw)|0)*CS+CS/2];
  let i=0;
  while(i<cells.length-1){
    let j=cells.length-1;
    while(j>i+1 && !los(cells[i],cells[j])) j--;
    pts.push(cp(cells[j])); i=j;
  }
  pts.push([e%W+0.5,(e/W|0)+0.5]);
  return pts;
}
function los(a,b){
  const M=G.M,cw=M.cw; let x0=a%cw,y0=(a/cw)|0; const x1=b%cw,y1=(b/cw)|0;
  const n=Math.max(Math.abs(x1-x0),Math.abs(y1-y0)); if(!n) return true;
  for(let k=1;k<n;k++){ const x=Math.round(x0+(x1-x0)*k/n), y=Math.round(y0+(y1-y0)*k/n); if(!M.cwater[y*cw+x]) return false; }
  return true;
}
function pathLen(p){ let L=0; for(let i=1;i<p.length;i++) L+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]); return L; }
function sendBoat(a,t,troops){
  const A=G.players[a], M=G.M, W=M.W;
  if(A.boats>=3) return {err:'Too many boats at sea'};
  const o=G.owner[t]; if(o===a) return {err:'That is your land'};
  if(o&&allied(a,o)) return {err:'You are allied'};
  if(o&&immune(o)) return {err:'Spawn protection'};
  const tx=t%W,ty=(t/W)|0;
  const dst=nearestCoastOf(o,t,40,true); if(dst<0) return {err:'No beach to land on'};
  const src=coastTileOf(A,dst%W,(dst/W)|0); if(src<0) return {err:'You have no coast'};
  const path=waterPath(src,dst); if(!path) return {err:'No sea route'};
  troops=Math.min(troops,A.troops); if(troops<1) return {err:'No troops'};
  A.troops-=troops; A.boats++;
  const air=G.buildings.some(b=>b.owner===a&&b.type==='airfield');
  const bt={a,troops,path,seg:1,x:path[0][0],y:path[0][1],dst,speed:air?26:18,target:o,dead:false};
  G.boats.push(bt);
  return {ok:true,boat:bt};
}
E.sendBoat=sendBoat;
function moveAlong(b,dt){
  let step=b.speed*dt;
  while(step>0&&b.seg<b.path.length){
    const [tx,ty]=b.path[b.seg]; const dx=tx-b.x,dy=ty-b.y,d=Math.hypot(dx,dy);
    if(d<=step){ b.x=tx;b.y=ty;b.seg++;step-=d; } else { b.x+=dx/d*step;b.y+=dy/d*step;b.ang=Math.atan2(dy,dx);step=0; }
    if(d>0.01) b.ang=Math.atan2(dy,dx);
  }
  return b.seg>=b.path.length;
}
function landBoat(b){
  const A=G.players[b.a]; A.boats=Math.max(0,A.boats-1);
  if(!A.alive) return;
  const t=b.dst, o=G.owner[t];
  if(o===b.a){ A.troops+=b.troops; return; }
  if(o&&allied(b.a,o)){ A.troops+=b.troops; return; }
  const O=o?G.players[o]:null; if(o&&immune(o)){ A.troops+=b.troops; return; }
  const lr=attackLogic(A,O,b.troops,t,1,false); const cost=lr[0];
  if(b.troops<cost){ return; }
  b.troops-=cost; if(O) O.troops=Math.max(0,O.troops-lr[1]); setOwner(t,b.a);
  A.troops+=0; const at={a:b.a,d:o,troops:b.troops,front:[],inF:new Set(),boat:true};
  for(const n of nbrs(t)) addFront(at,n);
  if(at.front.length) G.attacks.push(at); else A.troops+=b.troops;
  if(O){ O.lastAttackedBy=b.a; O.lastAttackT=G.time; if(O.kind==='human') emit({type:'attacked',a:b.a,d:o,boat:true}); }
}

/* ---------- buildings ---------- */
function removeBuilding(b){ const i=G.buildings.indexOf(b); if(i>=0)G.buildings.splice(i,1); G.bAt.delete(b.y*G.M.W+b.x); }
function itemOf(key){ for(const row of D.BUILD) for(const it of row) if(it[0]===key) return it; return null; }
function countOf(pid,types){ let n=0; for(const b of G.buildings) if(b.owner===pid&&types.indexOf(b.type)>=0) n+=b.level; if(types.indexOf('warship')>=0) for(const w of G.warships) if(w.a===pid) n++; return n; }
function priceOf(key,pid){
  const it=itemOf(key); const base=it?it[2]:0;
  if(G&&G.opts.infGold&&G.players[pid]&&G.players[pid].kind==='human') return 0;
  switch(key){
    case 'city': return pid==null||!G?125e3:Math.min(1e6,125e3*Math.pow(2,countOf(pid,['city'])));
    case 'port': case 'factory': return pid==null||!G?125e3:Math.min(1e6,125e3*Math.pow(2,countOf(pid,['port','factory'])));
    case 'post': return pid==null||!G?50e3:Math.min(250e3,50e3*(countOf(pid,['post'])+1));
    case 'sam': return pid==null||!G?1.5e6:Math.min(3e6,1.5e6*(countOf(pid,['sam'])+1));
    case 'warship': return pid==null||!G?250e3:Math.min(1e6,250e3*(countOf(pid,['warship'])+1));
    case 'fish': return pid==null||!G?100e3:Math.min(500e3,100e3*(fishCount(pid)+1));
    case 'silo': return 1e6;
    case 'atom': return 750e3;
    case 'hbomb': return 5e6;
    case 'multi': return 25e6+15e6*((G&&G.mirvs)||0);
    default: return base;
  }
}
E.priceOf=priceOf;
function canPlace(p,key,t){
  if(t<0||G.owner[t]!==p.id) return -1;
  const it=itemOf(key); if(it[3]==='coast'){ const c=nearestCoastOf(p.id,t,6); return c; }
  return t;
}
function build(pid,key,t){
  const p=G.players[pid]; const price=priceOf(key,pid);
  if(p.gold<price) return {err:'Not enough gold'};
  const it=itemOf(key);
  if(key==='post'&&p.maxPosts!=null&&countOf(pid,['post'])>=p.maxPosts) return {err:'Post limit'};
  if(G.opts.noPost&&key==='post'&&!p.think&&p.kind==='nation') return {err:'x'};
  if(it[3]==='instant'){ if(key==='reinforce'){ p.gold-=price; const c=cap(p); p.troops=Math.min(Math.max(p.troops,c),p.troops+c*0.2); } return {ok:true}; }
  if(it[3]==='target') return launch(pid,key,t);
  if(key==='fish') return launchFisher(pid,t);
  const tt=canPlace(p,key,t); if(tt<0) return {err: it[3]==='coast'?'Must be on your coast':'Must be on your land'};
  const W=G.M.W, x=tt%W,y=(tt/W)|0;
  if(key==='warship'){
    let wx=-1,wy=-1; for(let r=1;r<4&&wx<0;r++) for(let dy=-r;dy<=r&&wx<0;dy++) for(let dx=-r;dx<=r;dx++){ const xx=x+dx,yy=y+dy; if(xx>=0&&yy>=0&&xx<W&&yy<G.M.H&&!G.M.land[yy*W+xx]){wx=xx;wy=yy;break;} }
    if(wx<0) return {err:'Must be on your coast'};
    p.gold-=price; const w={id:++G.uid,a:pid,x:wx+0.5,y:wy+0.5,px:wx,py:wy,tx:wx,ty:wy,cd:0,hp:RULES.wsHp,ang:0,tgt:null};
    G.warships.push(w); return {ok:true,warship:w};
  }
  const dur=G.opts.instant?0:(RULES.build[key]||5);
  for(const b of G.buildings){ if(b.owner===pid&&b.type===key&&sq(b.x-x)+sq(b.y-y)<=16){ p.gold-=price; b.level++; b.ready=Math.max(b.ready||0,G.time+dur*0.5); return {ok:true,upgraded:true,b}; } }
  if(G.bAt.has(tt)) return {err:'Something is already built here'};
  p.gold-=price; const b={type:key,x,y,owner:pid,level:1,cd:0,ready:G.time+dur,t0:G.time}; G.buildings.push(b); G.bAt.set(tt,b);
  return {ok:true,b};
}
E.build=build;

/* nukes: in = inner radius (all tiles), out = outer radius (half the tiles), spd = tiles/second */
const BOMBS={
  atom:{in:12,out:30,silo:true,spd:100,name:'Atom Bomb'},
  hbomb:{in:80,out:100,silo:true,spd:100,name:'Hydrogen Bomb'},
  mega:{in:30,out:45,silo:true,spd:100,name:'Mega Nuke'},
  multi:{in:12,out:18,silo:true,spd:150,mirv:true,n:120,spread:22,name:'MIRV'},
  scatter:{in:8,out:14,silo:true,spd:120,n:8,spread:40,name:'Scattershot'},
  strike:{in:3,out:4,cd:20,spd:80,name:'Strike'},
  shell:{in:1,out:2,cd:8,spd:80,name:'Shell'}};
E.BOMBS=BOMBS;
function launch(pid,key,t){
  const p=G.players[pid], B=BOMBS[key], W=G.M.W; if(t<0) return {err:'Pick a target'};
  const tx=t%W,ty=(t/W)|0; const o=G.owner[t];
  if(o===pid) return {err:'Pick an enemy target'};
  if(o&&allied(pid,o)) return {err:'You are allied with them'};
  if(B.mirv&&!o) return {err:'Target a player'};
  let sx,sy;
  if(B.silo){
    const s=G.buildings.filter(b=>b.owner===pid&&b.type==='silo'&&b.ready<=G.time);
    if(!s.length) return {err:G.buildings.some(b=>b.owner===pid&&b.type==='silo')?'Silo is still building':'Build a Silo first'};
    const rdy=s.filter(b=>b.cd<=G.time); if(!rdy.length) return {err:'Silo reloading'};
    rdy.sort((a,b)=>(sq(a.x-tx)+sq(a.y-ty))-(sq(b.x-tx)+sq(b.y-ty))); const sl=rdy[0]; sl.cd=G.time+RULES.siloCd/Math.max(1,sl.level); sx=sl.x;sy=sl.y;
  } else { if(p.cd[key]>G.time) return {err:'Ready in '+Math.ceil(p.cd[key]-G.time)+'s'}; p.cd[key]=G.time+B.cd; const c=coastTileOf(p,tx,ty); const ct=c>=0?c:(p.capY*W+p.capX); sx=ct%W; sy=(ct/W)|0; }
  p.gold-=priceOf(key,pid);
  if(key==='multi') G.mirvs++;
  const targets=[];
  if(B.n&&!B.mirv){ targets.push([tx,ty]); for(let i=1;i<B.n;i++){ const a=rnd()*6.283,r=10+rnd()*(B.spread-10); targets.push([Math.round(tx+Math.cos(a)*r),Math.round(ty+Math.sin(a)*r)]); } }
  else targets.push([tx,ty]);
  for(const [x,y] of targets){ const d=Math.hypot(x-sx,y-sy); G.missiles.push({a:pid,key,sx,sy,x,y,inR:B.in,r:B.out,t:0,dur:Math.max(0.8,d/B.spd),mirv:!!B.mirv,tgt:o}); }
  if(o) { const O=G.players[o]; O.lastAttackedBy=pid; O.lastAttackT=G.time; if(o===G.me&&B.silo) emit({type:'incoming',key,a:pid,x:tx,y:ty,eta:Math.max(0.8,Math.hypot(tx-sx,ty-sy)/B.spd)}); }
  return {ok:true,missile:true};
}
function mirvSplit(m){
  const O=G.players[m.tgt]; if(!O||!O.alive) { detonate(Object.assign({},m,{mirv:false})); return; }
  const B=BOMBS.multi, W=G.M.W, pts=[], sp2=B.spread*B.spread;
  // sample the target's territory, keeping a minimum spread between warheads
  const tiles=[]; for(let t=0;t<G.M.N;t+=7) if(G.owner[t]===m.tgt) tiles.push(t);
  for(let k=0;k<tiles.length*2&&pts.length<B.n;k++){ const t=tiles[ri(tiles.length)]; const x=t%W,y=(t/W)|0; let ok=true; for(const q of pts) if(sq(q[0]-x)+sq(q[1]-y)<sp2){ok=false;break;} if(ok) pts.push([x,y]); }
  for(const [x,y] of pts){ const d=Math.hypot(x-m.x,y-m.y); G.missiles.push({a:m.a,key:'warhead',sx:m.x,sy:m.y,x,y,inR:B.in,r:B.out,t:0,dur:Math.max(0.4,d/220),warhead:true,tgt:m.tgt}); }
  if(m.tgt===G.me) emit({type:'incoming',key:'multi',a:m.a,x:m.x,y:m.y,eta:2});
}
function detonate(m){
  if(m.mirv){ mirvSplit(m); return; }
  const M=G.M,W=M.W; const r=m.r, ri2=(m.inR||r)*(m.inR||r); const lost={}, pre={};
  if(!m.warhead && !m.shell && m.key!=='strike' && m.key!=='shell'){
    for(const b of G.buildings){ if(b.type!=='sam'||b.ready>G.time||b.owner===m.a||allied(b.owner,m.a)) continue;
      const R=RULES.samRange; if(sq(b.x-m.x)+sq(b.y-m.y)<R*R && b.cd<=G.time){ b.cd=G.time+RULES.samCd/Math.max(1,b.level); G.effects.push({x:m.x,y:m.y,r:8,t:0,dur:0.6,kind:'intercept',fx:b.x,fy:b.y}); if(b.owner===G.me||m.a===G.me) emit({type:'intercept',own:b.owner===G.me}); return; } }
  }
  const big=r>=14, fall=r>=14&&!m.shell;
  for(let y=Math.max(0,m.y-r);y<=Math.min(M.H-1,m.y+r);y++) for(let x=Math.max(0,m.x-r);x<=Math.min(W-1,m.x+r);x++){
    const dd=sq(x-m.x)+sq(y-m.y); if(dd>r*r) continue;
    const t=y*W+x; if(!M.land[t]) continue;
    if(dd>ri2 && rnd()<0.5) continue;
    const o=G.owner[t];
    if(o){ if(pre[o]===undefined) pre[o]=[G.players[o].troops,G.players[o].tiles]; lost[o]=(lost[o]||0)+1; setOwner(t,0); }
    if(fall){ G.fallout.set(t,G.time+RULES.falloutDur); if(M.bgImg){ const i=t*4,d=M.bgImg.data; d[i]=Math.max(60,d[i]*0.62); d[i+1]=Math.max(55,d[i+1]*0.58); d[i+2]=Math.max(50,d[i+2]*0.55); } }
  }
  if(fall&&M.bgCtx){ const x0=Math.max(0,m.x-r),y0=Math.max(0,m.y-r); M.bgCtx.putImageData(M.bgImg,0,0,x0,y0,r*2+1,r*2+1); }
  for(const o in lost){ const P=G.players[o]; const [tr,ti]=pre[o]; const dens=tr/Math.max(1,ti); P.troops=Math.max(0,P.troops-Math.min(P.troops,(m.shell?1:5)*dens*lost[o])); }
  for(const b of G.boats) if(sq(b.x-m.x)+sq(b.y-m.y)<r*r) b.dead=true;
  for(const w of G.warships) if(sq(w.x-m.x)+sq(w.y-m.y)<r*r) w.hp=0;
  for(const f of G.fishers) if(sq(f.x-m.x)+sq(f.y-m.y)<r*r) f.dead=true;
  G.effects.push({x:m.x,y:m.y,r:r*1.15,t:0,dur:big?1.4:0.6,kind:'blast'});
  emit({type:'blast',x:m.x,y:m.y,big,a:m.a,key:m.key});
}

/* ---------- units tick ---------- */
function goldTo(pid,g,x,y,why){ const P=G.players[pid]; if(!P||!P.alive) return; P.gold+=g; P.goldEv=(P.goldEv||0)+g; if(pid===G.me) emit({type:'gold',g,x,y,why}); }
E.goldTo=goldTo;
function tradeGold(L){ return 75000/(1+Math.exp(-0.03*(L-300)))+50*L; }
E.tradeGold=tradeGold;
function friendly(a,b){ return a===b||allied(a,b); }
function tickUnits(dt){
  const M=G.M,W=M.W;
  if(G.opts.fxFrame){ for(const arr of [G.boats,G.trade,G.warships,G.fishers]) for(const u of arr){ u._ox=u.x; u._oy=u.y; } for(const m of G.missiles) m._ot=m.t; }
  for(let i=G.boats.length-1;i>=0;i--){ const b=G.boats[i]; if(b.dead){ G.players[b.a].boats=Math.max(0,G.players[b.a].boats-1); G.effects.push({x:b.x,y:b.y,r:3,t:0,dur:0.5,kind:'sink'}); if(b.a===G.me) emit({type:'boatLost'}); G.boats.splice(i,1); continue; }
    if(moveAlong(b,dt)){ G.boats.splice(i,1); landBoat(b); } }
  for(let i=G.trade.length-1;i>=0;i--){ const b=G.trade[i]; if(b.dead){G.trade.splice(i,1);continue;}
    if(moveAlong(b,dt)){ G.trade.splice(i,1); const g=tradeGold(b.len||pathLen(b.path)); goldTo(b.a,g,b.sx0,b.sy0,'trade'); goldTo(b.to,g,b.x,b.y,'trade'); } }
  tickFishers(dt);
  for(let i=G.missiles.length-1;i>=0;i--){ const m=G.missiles[i]; m.t+=dt/m.dur; if(m.t>=1){ G.missiles.splice(i,1); detonate(m); } }
  if(!G.opts.fxFrame) tickFx(dt);
  const ports=G.buildings.filter(b=>b.type==='port'&&b.ready<=G.time);
  for(let i=G.warships.length-1;i>=0;i--){
    const w=G.warships[i]; const A=G.players[w.a];
    if(!A.alive||w.hp<=0){ G.effects.push({x:w.x,y:w.y,r:5,t:0,dur:0.8,kind:'sink'}); if(w.a===G.me&&w.hp<=0) emit({type:'shipLost'}); G.warships.splice(i,1); continue; }
    // heal near own port
    if(w.hp<RULES.wsHp){ let near=false; for(const p of ports) if(p.owner===w.a&&sq(p.x-w.x)+sq(p.y-w.y)<900){near=true;break;} w.hp=Math.min(RULES.wsHp,w.hp+(near?40:3)*dt); }
    // target acquisition
    if(!w.tgt||w.tgt.dead||w.tgt.hp<=0||sq(w.tgt.x-w.x)+sq(w.tgt.y-w.y)>RULES.wsTarget*RULES.wsTarget||(w.tgt.ws&&!G.warships.includes(w.tgt))){
      w.tgt=null; let bd=RULES.wsTarget*RULES.wsTarget;
      if((G.tick+i)%5===0){
        for(const o of G.warships){ if(o===w||friendly(o.a,w.a)) continue; const d=sq(o.x-w.x)+sq(o.y-w.y); if(d<bd){bd=d;w.tgt=o;o.ws=true;} }
        if(!w.tgt) for(const b of G.boats){ if(b.dead||friendly(b.a,w.a)) continue; const d=sq(b.x-w.x)+sq(b.y-w.y); if(d<bd){bd=d;w.tgt=b;} }
        if(!w.tgt) for(const b of G.fishers){ if(b.dead||friendly(b.a,w.a)) continue; const d=sq(b.x-w.x)+sq(b.y-w.y); if(d<bd){bd=d;w.tgt=b;} }
        if(!w.tgt) for(const b of G.trade){ if(b.dead||friendly(b.a,w.a)||friendly(b.to,w.a)) continue; const d=sq(b.x-w.x)+sq(b.y-w.y); if(d<bd&&d<60*60){bd=d;w.tgt=b;} }
      }
    }
    let gx=w.tx,gy=w.ty;
    if(w.tgt){ const T2=w.tgt; const d=Math.hypot(T2.x-w.x,T2.y-w.y);
      if(d>8&&segWater(w.x,w.y,T2.x,T2.y)){ gx=T2.x; gy=T2.y; }
      if(w.cd<=G.time&&d<40){ w.cd=G.time+RULES.wsRate; G.effects.push({x:T2.x,y:T2.y,r:4,t:0,dur:0.5,kind:'shot',fx:w.x,fy:w.y});
        if(G.warships.includes(T2)){ T2.hp-=RULES.wsDmg; if(T2.a===G.me||w.a===G.me) emit({type:'naval',own:w.a===G.me,x:T2.x,y:T2.y}); }
        else if(T2.trade){ if(d<10){ T2.dead=true; const g=tradeGold(T2.len||pathLen(T2.path)); goldTo(w.a,g,T2.x,T2.y,'capture'); } }
        else T2.dead=true;
      }
    }
    const dx=gx-w.x,dy=gy-w.y,d=Math.hypot(dx,dy);
    if(d<0.6&&!w.tgt){ // new patrol leg inside patrol range of the patrol point
      for(let k=0;k<12;k++){ const R=RULES.wsPatrol*0.6; const nx=Math.round(w.px+(rnd()-0.5)*2*R), ny=Math.round(w.py+(rnd()-0.5)*1.4*R); if(nx<0||ny<0||nx>=W||ny>=M.H) continue; if(M.land[ny*W+nx]) continue; if(segWater(w.x,w.y,nx,ny)){ w.tx=nx;w.ty=ny;break; } }
    } else if(d>0.01){ const s=Math.min(d,(w.tgt?12:9)*dt); w.x+=dx/d*s; w.y+=dy/d*s; w.ang=Math.atan2(dy,dx); }
  }
}
function segWater(x0,y0,x1,y1){ const M=G.M,W=M.W; const n=Math.ceil(Math.hypot(x1-x0,y1-y0)); for(let k=0;k<=n;k++){ const x=Math.round(x0+(x1-x0)*k/n),y=Math.round(y0+(y1-y0)*k/n); if(x<0||y<0||x>=W||y>=M.H||M.land[y*W+x]) return false; } return true; }
E.segWater=(a,b,c,d)=>segWater(a,b,c,d);
E.setPatrol=function(w,x,y){ if(!segWater(w.x,w.y,x,y)&&!G.M.cwater[((y/G.M.CS)|0)*G.M.cw+((x/G.M.CS)|0)]) return false; w.px=x; w.py=y; w.tx=x; w.ty=y; w.tgt=null; if(!segWater(w.x,w.y,x,y)){ const p=waterPath(((w.y|0))*G.M.W+(w.x|0),y*G.M.W+x); if(p&&p.length>1){ w.tx=p[1][0]; w.ty=p[1][1]; w.route=p; } } return true; };

function tickBuildings(){
  const W=G.M.W;
  for(const b of G.buildings){
    if(b.type!=='artillery'&&b.type!=='railgun') continue;
    if(b.cd>G.time||b.ready>G.time) continue;
    const R=b.type==='artillery'?35:90; b.cd=G.time+(b.type==='artillery'?3:5)/b.level;
    let tgt=-1;
    for(let k=0;k<40;k++){ const a=rnd()*6.283,r=6+rnd()*R; const x=Math.round(b.x+Math.cos(a)*r),y=Math.round(b.y+Math.sin(a)*r); if(x<0||y<0||x>=W||y>=G.M.H) continue; const t=y*W+x; const o=G.owner[t]; if(o&&o!==b.owner&&!allied(o,b.owner)){ tgt=t; break; } }
    if(tgt<0) continue;
    const x=tgt%W,y=(tgt/W)|0; const O=G.players[G.owner[tgt]]; O.troops=Math.max(0,O.troops-(b.type==='artillery'?600:2500)*b.level);
    G.missiles.push({a:b.owner,key:'shellfire',sx:b.x,sy:b.y,x,y,r:b.type==='artillery'?1:3,inR:0,t:0,dur:b.type==='artillery'?0.8:0.35,shell:true});
  }
  // trade ships between friendly ports (gold to both owners on arrival)
  if(G.tick%10===0){
    const ports=G.buildings.filter(b=>b.type==='port'&&b.ready<=G.time);
    const lim=G.lite?24:50;
    for(const b of ports){
      if(G.trade.length>=lim) break;
      if(rnd()>RULES.tradeRate*b.level) continue;
      let best=null,bl=-1;
      for(let k=0;k<4;k++){ const o=ports[ri(ports.length)]; if(o.owner===b.owner||hostile(o.owner,b.owner)||G.players[o.owner].kind==='tribe') continue;
        const key=(b.y*W+b.x)*7+((o.y*W+o.x)%7)+'_'+(o.y*W+o.x); let path=G.pathCache.get(key);
        if(path===undefined){ path=waterPath(b.y*W+b.x,o.y*W+o.x)||null; if(G.pathCache.size>3000) G.pathCache.clear(); G.pathCache.set(key,path); }
        if(!path) continue; const L=pathLen(path); if(L>1400) continue; if(L>bl){bl=L;best=[o,path];} }
      if(!best) continue;
      const path=best[1];
      G.trade.push({a:b.owner,to:best[0].owner,path,seg:1,x:path[0][0],y:path[0][1],sx0:b.x,sy0:b.y,len:bl,speed:14,trade:true,dead:false});
    }
  }
  // trains: each factory runs a train through nearby stations every few seconds
  if(G.tick%10===5){
    const st=G.buildings.filter(b=>(b.type==='city'||b.type==='port'||b.type==='factory')&&b.ready<=G.time);
    for(const f of st){ if(f.type!=='factory') continue; if((f.tn||0)>G.time) continue; f.tn=G.time+RULES.trainEvery/Math.max(1,f.level);
      const R2=RULES.trainRange*RULES.trainRange; let g=0,n=0;
      for(const s of st){ if(s===f||n>=RULES.trainStops) continue; if(sq(s.x-f.x)+sq(s.y-f.y)>R2) continue;
        if(s.owner===f.owner) g+=10000; else if(allied(s.owner,f.owner)) g+=35000; else if(!hostile(s.owner,f.owner)&&G.players[s.owner].kind!=='tribe') g+=25000; else continue;
        n++; }
      if(n>9) g-=Math.min(g-5000*n,(n-9)*5000);
      if(g>0) goldTo(f.owner,g,f.x,f.y,'train');
    }
  }
  // fallout decay
  if(G.tick%50===0&&G.fallout.size){ for(const [t,e] of G.fallout) if(e<=G.time) G.fallout.delete(t); }
}
/* ---------- fishing boats ---------- */
const FISH=E.FISH={max:10,fishT:20,base:10000,perTile:150,deep:1.5,deepDist:25,cap:40000,speed:14,idle:30};
function fishCount(pid){ let n=0; for(const f of G.fishers) if(f.a===pid) n++; return n; }
E.fishCount=fishCount;
function ownPorts(pid){ return G.buildings.filter(b=>b.owner===pid&&b.type==='port'&&b.ready<=G.time); }
function isDeep(x,y){ const M=G.M,W=M.W,R=FISH.deepDist; for(let r=4;r<=R;r+=3) for(let k=0;k<20;k++){ const a=k/20*6.283; const xx=Math.round(x+Math.cos(a)*r),yy=Math.round(y+Math.sin(a)*r); if(xx<0||yy<0||xx>=W||yy>=M.H) continue; if(M.land[yy*W+xx]) return false; } return true; }
function catchValue(L,deep){ return Math.round(Math.min(FISH.cap,(FISH.base+FISH.perTile*L)*(deep?FISH.deep:1))); }
E.catchValue=catchValue;
// nearest owned port (by straight distance) that has a sea route to (x,y)
function portFor(pid,x,y,skip){ const W=G.M.W; const ps=ownPorts(pid).filter(b=>b!==skip).sort((a,b)=>(sq(a.x-x)+sq(a.y-y))-(sq(b.x-x)+sq(b.y-y)));
  for(const b of ps.slice(0,4)){ const p=waterPath(b.y*W+b.x,y*W+x); if(p) return [b,p]; } return null; }
function fishSpot(pid){ const M=G.M,W=M.W; const ps=ownPorts(pid); if(!ps.length) return -1; const b=ps[ri(ps.length)];
  for(let k=0;k<12;k++){ const a=rnd()*6.283,r=15+rnd()*55; const x=Math.round(b.x+Math.cos(a)*r),y=Math.round(b.y+Math.sin(a)*r); if(x<0||y<0||x>=W||y>=M.H) continue; const t=y*W+x; if(!M.land[t]) return t; } return -1; }
E.fishSpot=fishSpot;
function launchFisher(pid,t){
  const p=G.players[pid], M=G.M, W=M.W; if(t<0||M.land[t]) return {err:'Tap open water'};
  if(fishCount(pid)>=FISH.max) return {err:'Max '+FISH.max+' fishing boats'};
  if(!ownPorts(pid).length) return {err:G.buildings.some(b=>b.owner===pid&&b.type==='port')?'Port is still building':'Build a Port first'};
  const x=t%W,y=(t/W)|0; const pr=portFor(pid,x,y); if(!pr) return {err:'No sea route from your ports'};
  const price=priceOf('fish',pid); if(p.gold<price) return {err:'Not enough gold'};
  p.gold-=price;
  const [port,path]=pr; const L=pathLen(path);
  const f={id:++G.uid,a:pid,x:path[0][0],y:path[0][1],sx:x,sy:y,port,path,seg:1,speed:FISH.speed,state:'out',ft:0,earned:0,catches:0,cargo:0,L,deep:isDeep(x,y),ang:0,dead:false,idleT:0,fish:true};
  f.value=catchValue(L,f.deep);
  G.fishers.push(f); return {ok:true,fisher:f};
}
E.moveFisher=function(f,x,y){ const M=G.M,W=M.W; if(x<0||y<0||x>=W||y>=M.H||M.land[y*W+x]) return {err:'Tap open water'};
  f.sx=x; f.sy=y; f.deep=isDeep(x,y);
  const pr=f.port&&ownPorts(f.a).includes(f.port)?[f.port,waterPath(f.port.y*W+f.port.x,y*W+x)]:portFor(f.a,x,y);
  if(!pr||!pr[1]) return {err:'No sea route there'};
  f.port=pr[0]; f.L=pathLen(pr[1]); f.value=catchValue(f.L,f.deep);
  if(f.state!=='home'){ const p=waterPath(((f.y)|0)*W+(f.x|0),y*W+x); if(!p) return {err:'No sea route there'}; f.path=p; f.seg=1; f.state='out'; }
  return {ok:true}; };
function fisherHome(f){ // route back to its port, rerouting if the port was lost
  const W=G.M.W;
  if(!f.port||f.port.owner!==f.a||!G.buildings.includes(f.port)||f.port.type!=='port'){ const pr=portFor(f.a,f.x|0,f.y|0); if(!pr){ f.state='idle'; f.idleT=G.time+FISH.idle; return; } f.port=pr[0]; }
  const p=waterPath(((f.y)|0)*W+(f.x|0),f.port.y*W+f.port.x); if(!p){ f.state='idle'; f.idleT=G.time+FISH.idle; return; }
  f.path=p; f.seg=1; f.state='home';
}
function tickFishers(dt){
  const W=G.M.W;
  for(let i=G.fishers.length-1;i>=0;i--){ const f=G.fishers[i]; const A=G.players[f.a];
    if(f.dead||!A||!A.alive){ if(f.dead){ G.effects.push({x:f.x,y:f.y,r:2.5,t:0,dur:0.5,kind:'sink'}); if(f.a===G.me) emit({type:'fishLost'}); } G.fishers.splice(i,1); continue; }
    if(f.state==='out'){ if(moveAlong(f,dt)){ f.state='fish'; f.ft=G.time+FISH.fishT; } }
    else if(f.state==='fish'){ if(G.time>=f.ft){ f.cargo=f.value; fisherHome(f); } }
    else if(f.state==='home'){
      if(G.tick%10===0&&(!G.buildings.includes(f.port)||f.port.owner!==f.a)) fisherHome(f);
      else if(f.state==='home'&&moveAlong(f,dt)){ if(f.port&&f.port.owner===f.a&&G.buildings.includes(f.port)){ goldTo(f.a,f.cargo,f.port.x,f.port.y,'fish'); f.earned+=f.cargo; f.catches++; f.cargo=0;
          const p=waterPath(f.port.y*W+f.port.x,f.sy*W+f.sx); if(p){ f.path=p; f.seg=1; f.L=pathLen(p); f.value=catchValue(f.L,f.deep); f.state='out'; } else { f.state='idle'; f.idleT=G.time+FISH.idle; } }
        else fisherHome(f); }
    }
    else if(f.state==='idle'){ if(G.tick%10===0&&ownPorts(f.a).length){ if(f.cargo) fisherHome(f); else { const pr=portFor(f.a,f.sx,f.sy); if(pr){ f.port=pr[0]; const p=waterPath(((f.y)|0)*W+(f.x|0),f.sy*W+f.sx); if(p){ f.path=p; f.seg=1; f.state='out'; } } } }
      if(f.state==='idle'&&G.time>=f.idleT){ if(f.a===G.me) emit({type:'fishGone'}); G.fishers.splice(i,1); } }
  }
}
function hostile(a,b){ return G.attacks.some(x=>(x.a===a&&x.d===b)||(x.a===b&&x.d===a)); }

/* ---------- economy (per 0.1s tick) ---------- */
function tickEconomy(dt){
  const ticks=dt/RULES.tick, df=diffOf();
  for(const p of G.players) if(p){ p.cityL=0; }
  for(const b of G.buildings){ if(b.type!=='city'||b.ready>G.time) continue; const o=G.players[b.owner]; if(o) o.cityL+=b.level; }
  for(const p of G.players){ if(!p||!p.alive) continue;
    const c=G.opts.infTroops&&p.kind==='human'?1e9:cap(p); p.cap=c;
    const t=ptype(p);
    let add=(10+Math.pow(Math.max(0,p.troops),0.73)/4)*(1-p.troops/c);
    if(t==='bot') add*=0.5; else if(t==='nation') add*=df.grow;
    if(p.gm!=null) add*=p.gm;
    add=Math.min(p.troops+add,c)-p.troops;
    p.growth=add*10; p.troops=Math.max(0,p.troops+add*ticks);
    let gold=(t==='bot'?RULES.tribeGold:RULES.gold)*(G.opts.goldMul||1);
    if(p.goldM!=null) gold*=p.goldM;
    p.gold+=gold*ticks;
    // displayed gold rate = base + smoothed event income
    p.goldEvR=(p.goldEvR||0)*0.98+(p.goldEv||0)*0.02*10; p.goldEv=0;
    p.goldRate=gold*10+p.goldEvR;
  }
}

/* ---------- bots ---------- */
function botThinkOld(p){
  const M=G.M,W=M.W;
  p.ai.t=G.time+1+rnd()*1.8;
  const c=p.cap||cap(p);
  // build
  if(rnd()<0.25) botBuildOld(p);
  if(p.troops<c*0.22) return;
  // neighbours
  const cnt={}; let coastal=false,k=0;
  for(const b of p.border){ if(M.coast[b]) coastal=true; for(const n of nbrs(b)){ if(n<0||!M.land[n]) continue; const o=G.owner[n]; if(o!==p.id) cnt[o]=(cnt[o]||0)+1; } if(++k>2500) break; }
  const ratio=0.2+rnd()*0.25*p.ai.agg;
  if(cnt[0]){ if(!G.attacks.some(a=>a.a===p.id&&a.d===0)||p.troops>c*0.4) startAttack(p.id,0,p.troops*(0.3+rnd()*0.2)); return; }
  if(p.troops<c*(0.2+0.1/p.ai.agg)) return;
  if(coastal && p.boats<2 && rnd()<0.12){ for(let i=0;i<6;i++){ const t=ri(M.N); if(!M.coast[t]||G.owner[t]) continue; const tx=t%W,ty=(t/W)|0; if(sq(tx-p.capX)+sq(ty-p.capY)>sq(W*0.3)) continue; if(sendBoat(p.id,t,p.troops*0.25).ok) return; } }
  const opts=Object.keys(cnt).map(Number).filter(o=>o&&!allied(p.id,o));
  if(opts.length){
    let best=null,bs=-1e9;
    for(const o of opts){ const O=G.players[o]; let s=-density(O)*1.5+cnt[o]*0.02+rnd()*20; if(O.lastAttackedBy===p.id) s+=10; if(p.lastAttackedBy===o&&G.time-p.lastAttackT<30) s+=40; if(O.traitor>G.time) s+=15; if(o===G.me) s+=8*p.ai.agg; s+=O.tiles>p.tiles*2?-20:0; if(s>bs){bs=s;best=o;} }
    const O=G.players[best];
    if(p.troops*ratio>O.troops*0.2 || p.troops>c*0.75){ startAttack(p.id,best,p.troops*(p.troops>c*0.75?0.5:ratio+0.1)); return; }
    // ask alliance sometimes (never while fighting them)
    if(rnd()<0.05&&!hostile(p.id,best)) propose(p.id,best);
    return;
  }
  // enclosed: boat
  if(coastal && p.boats<2 && rnd()<0.6){
    for(let i=0;i<8;i++){
      const t=ri(M.N); if(!M.coast[t]) continue; const o=G.owner[t]; if(o===p.id||(o&&allied(p.id,o))) continue;
      if(o&&G.players[o].tiles>p.tiles*1.5) continue;
      const tx=t%W,ty=(t/W)|0; if(p.capX>=0&&sq(tx-p.capX)+sq(ty-p.capY)>sq(G.M.W*0.35)) continue;
      const r=sendBoat(p.id,t,p.troops*0.35); if(r.ok) return;
    }
  }
}
function botBuildOld(p){
  const M=G.M,W=M.W; if(p.tiles<60) return;
  const arr=[...p.border]; if(!arr.length) return;
  const mine=G.buildings.filter(b=>b.owner===p.id);
  const n=t=>mine.filter(b=>b.type===t).length;
  let key=null;
  if(n('port')<2 && p.gold>priceOf('port',p.id) && arr.some(t=>M.coast[t])) key='port';
  else if(n('city')<1+p.tiles/2500 && p.gold>priceOf('city',p.id)) key='city';
  else if(n('factory')<1+p.tiles/4000 && p.gold>priceOf('factory',p.id)) key='factory';
  else if(n('post')<3 && p.gold>priceOf('post',p.id) && rnd()<0.4) key='post';
  else if(G.opts.nukes!==false && p.tiles>4000 && n('silo')<1 && p.gold>1e6 && rnd()<0.3) key='silo';
  else if(n('silo') && p.gold>5e6 && G.time>120 && rnd()<0.35){
    // nuke the leader (not ally)
    const lead=G.players.filter(q=>q&&q.alive&&q.id!==p.id&&!allied(q.id,p.id)).sort((a,b)=>b.tiles-a.tiles)[0];
    if(lead&&lead.tiles>p.tiles*0.8){ const bs=[...lead.border]; const t=bs[ri(bs.length)]; launch(p.id,'hbomb',t); }
    return;
  } else if(n('port')&&G.warships.filter(x=>x.a===p.id).length<1&&p.gold>priceOf('warship',p.id)&&rnd()<0.2) key='warship';
  if(!key) return;
  let t;
  if(key==='port'||key==='warship'){ const cs=arr.filter(t=>M.coast[t]); t=cs[ri(cs.length)]; }
  else if(key==='post'){ t=arr[ri(arr.length)]; }
  else { // interior near capital
    for(let i=0;i<20;i++){ const x=p.capX+ri(30)-15,y=p.capY+ri(30)-15; const q=y*W+x; if(q>=0&&q<M.N&&G.owner[q]===p.id){t=q;break;} }
    if(t===undefined) t=arr[ri(arr.length)];
  }
  if(key==='warship'){ G.buildings; }
  build(p.id,key,t);
}


/* ---------- trained policy bots ---------- */
const BKEYS=[['city','bCity'],['port','bPort'],['factory','bFactory'],['post','bPost'],['sam','bSam'],['silo','bSilo'],['warship','bWarship'],['artillery','bArtillery']];
function botThink(p){
  const w=p.w, M=G.M, W=M.W, S=softOf(p), rm=S&&S.ratio||1;
  p.ai.t=G.time+(1+rnd()*1.6)*(S&&S.think||1);
  const c=p.cap||cap(p); const frac=p.troops/c; const tf=Math.min(1,G.time/(G.opts.tfSpan||900));
  if(rnd()<w.buildP) botBuild(p,tf);
  if(frac<Math.min(w.nThr,w.aThr,w.bigThr)) return;
  const cnt={}; let coastal=false,k=0,tot=0;
  for(const b of p.border){ if(M.coast[b]) coastal=true; for(const n of nbrs(b)){ if(n<0||!M.land[n]) continue; const o=G.owner[n]; if(o!==p.id){ cnt[o]=(cnt[o]||0)+1; tot++; } } if(++k>2000) break; }
  const isLead=G.leader===p.id; const push=((isLead||landPct(p)>12)?1+w.endPush:1)*rm;
  // betrayal of a weaker allied neighbour late in the match
  if(!G.teams && tf>w.betrayT && rnd()<0.25){
    for(const o in cnt){ const id=+o; if(!id||!allied(p.id,id)) continue; const O=G.players[id]; if(S&&S.noBetrayHum&&humLike(O)) continue; if(p.troops>O.troops*w.betrayR){ breakAlly(p.id,id); startAttack(p.id,id,p.troops*clamp(w.bigRatio*push,0.1,0.9)); return; } }
  }
  if(cnt[0] && frac>=w.nThr){
    if(!G.attacks.some(a=>a.a===p.id&&a.d===0) || frac>Math.min(0.95,w.nThr*1.8)){ startAttack(p.id,0,p.troops*clamp(w.nRatio*push,0.05,0.9)); return; }
  }
  const opts=[]; for(const o in cnt){ const id=+o; if(id&&!allied(p.id,id)) opts.push(id); }
  if(coastal && p.boats<2 && rnd()<w.boatP*(opts.length?1:(cnt[0]?0.6:4))){
    for(let i=0;i<8;i++){ const t=ri(M.N); if(!M.coast[t]) continue; const o=G.owner[t]; if(o===p.id||(o&&allied(p.id,o))) continue;
      if(o){ const O=G.players[o]; if(O.troops>p.troops*w.boatRatio*1.5) continue; }
      const tx=t%W,ty=(t/W)|0; if(sq(tx-p.capX)+sq(ty-p.capY)>sq(W*0.33)) continue;
      if(sendBoat(p.id,t,p.troops*w.boatRatio).ok) return; }
  }
  if(!opts.length) return;
  let best=0,bs=-1e9,stronger=false,strongest=0,stS=-1;
  for(const id of opts){ const O=G.players[id];
    const weak=1-O.troops/(p.troops+O.troops+1), bord=cnt[id]/(tot||1), size=O.tiles/(p.tiles+O.tiles+1);
    const lead=id===G.leader?clamp(landPct(O)/15,0,2):0; const rev=(p.lastAttackedBy===id&&G.time-p.lastAttackT<30)?1:0;
    if(O.troops>p.troops*1.3){ stronger=true; }
    if(O.troops>stS){ stS=O.troops; strongest=id; }
    const s=w.wWeak*weak+w.wBorder*bord+w.wLeader*lead+(humLike(O)?(S&&S.wHum!=null?S.wHum:w.wHuman):0)+w.wRevenge*rev+w.wSize*size+(O.traitor>G.time?0.5:0)+w.noise*rnd()*2;
    if(s>bs){bs=s;best=id;} }
  const O=G.players[best];
  const thr=w.aThr+(stronger?w.defend:0);
  const hS=S&&humLike(O), hold=hS&&S.humGrace&&G.time<S.humGrace, adv=hS&&S.humAdv?S.humAdv:1;
  if(!hold&&frac>=w.bigThr){ const send=p.troops*clamp(w.bigRatio*push,0.05,0.95); if(!hS||!S.humBig||send>O.troops*S.humBig){ startAttack(p.id,best,send); return; } }
  if(!hold&&frac>=thr){ const send=p.troops*clamp(w.aRatio*push,0.05,0.9); if(send>O.troops*w.minAdv*adv){ startAttack(p.id,best,send); return; } }
  if(rnd()<w.allyP){ const tgt=stronger?strongest:best; if(!allied(p.id,tgt)&&!hostile(p.id,tgt)) propose(p.id,tgt); }
}
function botBuild(p,tf){
  const w=p.w, M=G.M, W=M.W; if(p.tiles<60) return;
  const mine=G.buildings.filter(b=>b.owner===p.id); const n=t=>{let c=0; for(const b of mine) if(b.type===t) c++; return c;};
  const silos=n('silo');
  // nuke
  const nk=p.gold>=priceOf('hbomb')*w.nukeMul?'hbomb':(p.gold>=priceOf('atom')*w.nukeMul*1.5?'atom':null);
  const S=softOf(p); const NCD=(S&&S.nukeCD)||{easy:120,normal:75,hard:50,insane:35}[G.opts.diff||'normal']||75;
  if(silos && G.time>(G.opts.nukeAfter!=null?G.opts.nukeAfter:480) && G.time>(p.nukeT||0) && G.time>(G.nukeGate||0) && nk && rnd()<w.nukeP){
    let tgt=null; const L=G.players[G.leader]; const spare=!!(S&&S.nukeSpare&&rnd()<S.nukeSpare);
    if(L&&L.alive&&L.id!==p.id&&!allied(L.id,p.id)&&!(spare&&humLike(L))) tgt=L; else { let bs=-1; for(const q of G.players) if(q&&q.alive&&q.id!==p.id&&!allied(q.id,p.id)&&!(spare&&humLike(q))&&q.tiles>bs){bs=q.tiles;tgt=q;} }
    if(tgt&&tgt.border.size){ const it=tgt.border.values(); let t; const skip=ri(Math.min(200,tgt.border.size)); for(let i=0;i<=skip;i++) t=it.next().value; if(launch(p.id,nk,t).ok){ p.nukeT=G.time+NCD*(0.8+rnd()*0.4); G.nukeGate=G.time+NCD/3; return; } }
  }
  const spend=p.gold*(1-w.reserve);
  if(n('port')&&fishCount(p.id)<Math.min(FISH.max,1+n('port')*2)&&priceOf('fish',p.id)<spend*0.6&&rnd()<0.3){ const t=fishSpot(p.id); if(t>=0&&launchFisher(p.id,t).ok) return; }
  const coastT=()=>{ let k=0; for(const t of p.border){ if(M.coast[t]&&rnd()<0.2) return t; if(++k>400) break; } for(const t of p.border) if(M.coast[t]) return t; return -1; };
  let tot=0; const cand=[];
  for(const [key,g] of BKEYS){
    const price=priceOf(key,p.id); if(price>spend) continue;
    let need=1;
    if(key==='city') need=n('city')<1+p.tiles/2000?1:0.15;
    else if(key==='port') need=n('port')<3?1:0.05;
    else if(key==='factory') need=n('factory')<1+p.tiles/3000?1:0.15;
    else if(key==='post') need=n('post')<4?1:0.1;
    else if(key==='silo') need=silos<1&&p.tiles>2500?1:0;
    else if(key==='sam') need=n('sam')<2&&p.tiles>3000?1:0;
    else if(key==='warship') need=n('port')&&G.warships.filter(x=>x.a===p.id).length<2?1:0;
    else if(key==='artillery') need=n('artillery')<2?1:0;
    const v=w[g]*need; if(v>0){ cand.push([key,v]); tot+=v; }
  }
  if(!tot) return;
  let r=rnd()*tot, key=cand[0][0]; for(const [k2,v] of cand){ r-=v; if(r<=0){key=k2;break;} }
  let t=-1;
  if(key==='port'||key==='warship') t=coastT();
  else if(key==='post'||key==='artillery'){ const it=p.border.values(); const skip=ri(Math.min(300,p.border.size)); for(let i=0;i<=skip;i++) t=it.next().value; }
  else { for(let i=0;i<20;i++){ const x=p.capX+ri(30)-15,y=p.capY+ri(30)-15; const q=y*W+x; if(q>=0&&q<M.N&&G.owner[q]===p.id){t=q;break;} } if(t<0) t=p.border.values().next().value; }
  if(t==null||t<0) return;
  build(p.id,key,t);
}

/* ---------- main tick ---------- */
function updateLabels(){
  const M=G.M,W=M.W;
  for(const p of G.players){ if(!p||!p.alive||!p.tiles) continue;
    let x=Math.round(p.sx/p.tiles), y=Math.round(p.sy/p.tiles);
    let t=y*W+x;
    if(G.owner[t]!==p.id){
      // nearest owned
      let found=false;
      for(let r=1;r<40&&!found;r++){ for(let k=0;k<r*8;k++){ const a=k/(r*8)*6.283; const xx=Math.round(x+Math.cos(a)*r),yy=Math.round(y+Math.sin(a)*r); if(xx<0||yy<0||xx>=W||yy>=M.H) continue; if(G.owner[yy*W+xx]===p.id){x=xx;y=yy;found=true;break;} } }
      if(!found&&p.lt>=0&&G.owner[p.lt]===p.id){ x=p.lt%W; y=(p.lt/W)|0; }
      else if(!found){ const b=p.border.values().next().value; if(b!==undefined){x=b%W;y=(b/W)|0;} }
    }
    p.lt=y*W+x;
    p.lx += (x-p.lx)*(p.lx?0.35:1); p.ly += (y-p.ly)*(p.ly?0.35:1);
  }
}
E.updateLabels=updateLabels;

function ranking(){
  const ps=G.players.filter(p=>p&&(p.alive||p.tiles)).slice().sort((a,b)=>b.tiles-a.tiles||b.troops-a.troops);
  return ps;
}
E.ranking=ranking;
function landPct(p){ return p.tiles/G.M.totalLand*100; }
E.landPct=landPct;

function step(dt){
  stepCore(dt);
  if(G.opts.unitsInStep && !G.over && G.phase==='play') tickUnits(dt);
}
function stepCore(dt){
  if(G.over) return;
  G.time+=dt; G.tick++;
  if(G.phase==='spawn'){
    const me=G.players[G.me];
    if(G.opts.headless){ G.phase='play'; return; }
    G.spawnLeft-=dt;
    if(G.opts.humans){ if(G.spawnLeft<=0){ for(const p of G.players) if(p&&p.kind==='human'&&!p.spawned) autoSpawnHuman(p); G.phase='play'; emit({type:'start'}); } if(!G.ff) updateLabels(); return; }
    if(G.spawnLeft<=0&&!me.spawned){ autoSpawnHuman(); }
    if(me.spawned){ G.deploy=(G.deploy==null?5:G.deploy)-dt; if(G.deploy<=0){ G.phase='play'; emit({type:'start'}); } }
    updateLabels();
    return;
  }
  G.timeLeft-=dt; G.playT=(G.playT||0)+dt;
  tickEconomy(dt);
  tickAttacks();
  tickProposals();
  if(G.tick%10===0) tickAlliances();
  tickBuildings();
  for(const p of G.players){ if(!p||!p.alive||p.kind==='human') continue; if(p.think){ if(G.time>=p.ai.t) p.think(p); continue; } if(G.time>=p.ai.t){ if(p.w) botThink(p); else botThinkOld(p); } }
  if(G.tick%10===0){ let L=null; for(const p of G.players) if(p&&p.alive&&(!L||p.tiles>L.tiles)) L=p; G.leader=L?L.id:0; }
  // occasional bot alliance requests to human
  if(!G.opts.headless && G.tick%150===0){ for(const me of G.players){ if(!me||me.kind!=='human'||!(G.time-(me.lastReq||-99)>45&&rnd()<0.25)) continue; const mid=me.id; let cand=G.players.filter(p=>p&&p.alive&&p.kind!=='human'&&p.kind!=='tribe'&&!allied(p.id,mid)&&!hostile(p.id,mid)&&p.tiles>0); cand=cand.filter(p=>me.seenB&&me.seenB.has(p.id)); if(cand.length&&me.alive){ const p=cand[ri(cand.length)]; if(!G.proposals.some(x=>x.a===p.id&&x.b===mid)&&me.traitor<G.time){ G.proposals.push({a:p.id,b:mid,t:G.time}); me.lastReq=G.time; if(mid===G.me) emit({type:'request',a:p.id}); } } } }
  // eliminations
  for(const p of G.players){ if(!p||!p.alive) continue; if(p.tiles===0){ p.alive=false; p.eliminatedAt=G.time; p.troops=0; for(const k of [...G.allies]){ if(Math.floor(k/4096)===p.id||k%4096===p.id) G.allies.delete(k);} for(const b of G.buildings.slice()) if(b.owner===p.id) removeBuilding(b); emit({type:'eliminated',p:p.id}); } }
  if(G.tick%5===0&&!G.ff) updateLabels();
  if(!G.opts.headless && G.tick%10===0){ for(const me of G.players){ if(!me||me.kind!=='human'||!me.alive) continue; const mid=me.id; me.seenB=me.seenB||new Set(); let k=0; for(const b of me.border){ for(const n of nbrs(b)){ if(n<0) continue; const o=G.owner[n]; if(o&&o!==mid&&!me.seenB.has(o)){ me.seenB.add(o); if(mid===G.me) emit({type:'borders',p:o}); } } if(++k>3000) break; } } }
  // win check
  if(G.opts.headless){ let L=null,tl=[0,0,0]; for(const p of G.players) if(p&&p.alive){ if(!L||p.tiles>L.tiles)L=p; if(G.teams) tl[p.team]+=p.tiles; } const top=G.teams?Math.max(...tl):(L?L.tiles:0); if(top/G.M.totalLand>=RULES.win||G.timeLeft<=0) G.over={headless:true,t:G.playT||0,win:top/G.M.totalLand>=RULES.win,leader:L?L.id:0}; return; }
  if(G.opts.humans){ // online: the match only ends on a win or the timer; eliminated players spectate
    if(G.teams){ const tl=[0,0,0]; for(const p of G.players) if(p&&p.alive) tl[p.team]+=p.tiles; const best=tl.indexOf(Math.max(...tl)); if(tl[best]/G.M.totalLand>=RULES.win||G.timeLeft<=0){ G.over={mp:true,team:best,t:G.playT||0}; emit({type:'over'}); } }
    else { const r=ranking(); if(r[0]&&(landPct(r[0])>=RULES.win*100||G.timeLeft<=0)){ G.over={mp:true,winner:r[0].id,t:G.playT||0}; emit({type:'over'}); } }
    return;
  }
  const me=G.players[G.me];
  if(!me.alive){ finish(false); return; }
  if(G.teams){ const tl=[0,0,0]; for(const p of G.players) if(p&&p.alive) tl[p.team]+=p.tiles; const pct=tl.map(v=>v/G.M.totalLand*100); const best=pct.indexOf(Math.max(...pct)); if(pct[best]>=RULES.win*100||G.timeLeft<=0){ finish(best===me.team,best); return; } }
  else { const r=ranking(); if(landPct(r[0])>=RULES.win*100||G.timeLeft<=0){ finish(r[0].id===G.me); return; } }
}
E.step=step;
function finish(win,team){
  const me=G.players[G.me]; const r=ranking(); const rank=r.indexOf(me)+1||r.length;
  const pct=landPct(me);
  const stars=Math.round(pct*800+(win?3000:0)+Math.max(0,(r.length-rank))*40);
  G.over={win,rank,pct,stars,count:r.length,team,t:G.playT||0};
  emit({type:'over'});
}
E.finish=finish;
E.summary=function(pid){ const me=G.players[pid]; const r=ranking(); const rank=r.indexOf(me)+1||r.length; const pct=landPct(me); const o=G.over||{};
  const win=o.mp?(G.teams?me.team===o.team:o.winner===pid):!!o.win;
  return {win,rank,pct,stars:Math.round(pct*800+(win?3000:0)+Math.max(0,(r.length-rank))*40),count:r.length,team:o.team,t:o.t||G.playT||0}; };

/* ---------- player commands ---------- */
E.actOn=function(t,send,pid){
  if(pid==null) pid=G.me; const me=G.players[pid]; const M=G.M; if(!me||!me.alive) return {err:'out'}; if(t<0||t>=M.N||!M.land[t]) return {err:'water'};
  const o=G.owner[t]; if(o===pid) return {err:'own'};
  if(o&&allied(pid,o)) return {err:'ally'};
  if(send<1) return {err:'No troops to send'};
  if(landReachable(pid,o,t)){ const at=startAttack(pid,o,send); return at?{ok:true,land:true}:{err:'Cannot attack there'}; }
  const r=sendBoat(pid,t,send); if(r.ok) return {ok:true,boat:true}; return r;
};
E.neighborsOf=nbrs;
E.flashTick=function(){ if(!G||!G.flash.size) return; const W=G.M.W; const lim=G.time-0.3; for(const [t,tm] of G.flash){ if(tm<lim){ G.flash.delete(t); upd(t); const x=t%W,y=(t/W)|0; markDirty(x,y); } } };
function tickFx(dt){ for(let i=G.effects.length-1;i>=0;i--){ const e=G.effects[i]; e.t+=dt/e.dur; if(e.t>=1) G.effects.splice(i,1); } }
E.fx=function(dt){ if(G) tickFx(dt); };
E.units=function(dt){ if(G&&!G.over&&G.phase==='play') tickUnits(dt); };
E.hostile=function(a,b){ return hostile(a,b); };
E.density=density;

/* ---------- online play: intents, validation, state hash ---------- */
const INTENTS=['spawn','atk','build','ally','accept','break','renew','retreat','patrol','fishmove','surrender'];
const isInt=v=>typeof v==='number'&&v===Math.floor(v)&&isFinite(v);
E.validate=function(pid,it){
  if(!it||typeof it!=='object'||INTENTS.indexOf(it.k)<0) return 'bad intent';
  const p=G.players[pid]; if(!p||p.kind!=='human') return 'no player';
  const M=G.M; const tileOk=t=>isInt(t)&&t>=-1&&t<M.N; const xyOk=()=>isInt(it.x)&&isInt(it.y)&&it.x>=0&&it.y>=0&&it.x<M.W&&it.y<M.H;
  const idOk=()=>isInt(it.o)&&it.o>0&&it.o<G.players.length&&it.o!==pid;
  switch(it.k){
    case 'spawn': return G.phase==='spawn'&&xyOk()?null:'Spawn window closed';
    case 'atk': if(G.phase!=='play'||!p.alive) return 'Not now'; if(!tileOk(it.t)||it.t<0||typeof it.r!=='number'||!(it.r>=0&&it.r<=1)) return 'bad intent'; if(G.owner[it.t]===pid) return 'own'; return null;
    case 'build': { if(G.phase!=='play'||!p.alive) return 'Not now'; const itm=itemOf(it.b); if(!itm||!tileOk(it.t)) return 'bad intent'; if(p.gold<priceOf(it.b,pid)) return 'Not enough gold';
      if(itm[3]!=='target'&&itm[3]!=='instant'&&it.b!=='fish'&&(it.t<0||G.owner[it.t]!==pid)) return 'Must be on your land'; return null; }
    case 'ally': case 'accept': case 'break': case 'renew': return idOk()?null:'bad intent';
    case 'retreat': return G.attacks.some(a=>a.id===it.id&&a.a===pid)?null:'Attack already ended';
    case 'patrol': return xyOk()&&G.warships.some(w=>w.id===it.id&&w.a===pid)?null:'bad intent';
    case 'fishmove': return xyOk()&&G.fishers.some(f=>f.id===it.id&&f.a===pid)?null:'bad intent';
    case 'surrender': return G.phase==='play'&&p.alive?null:'Not now';
  }
  return 'bad intent';
};
E.applyIntent=function(pid,it){
  const p=G.players[pid]; if(!p||!it) return {err:'bad'};
  switch(it.k){
    case 'spawn': if(G.phase!=='spawn') return {err:'Spawn window closed'}; return placeHuman(it.x,it.y,pid)?{ok:true}:{err:'No room there — pick open land'};
    case 'atk': { if(G.phase!=='play') return {err:'phase'}; const r=Math.max(0,Math.min(1,+it.r||0)); return E.actOn(it.t|0,p.troops*r,pid); }
    case 'build': if(G.phase!=='play'||!p.alive||!itemOf(it.b)) return {err:'Not now'}; return build(pid,it.b,it.t|0);
    case 'ally': if(!p.alive||!G.players[it.o|0]||(it.o|0)===pid) return {err:'bad'}; propose(pid,it.o|0); return {ok:true};
    case 'accept': E.acceptFromBot(it.o|0,pid); return {ok:true};
    case 'break': breakAlly(pid,it.o|0); return {ok:true};
    case 'renew': E.renewAlly(it.o|0,pid); return {ok:true};
    case 'retreat': { const a=G.attacks.find(x=>x.id===it.id&&x.a===pid); if(!a) return {err:'Attack already ended'}; E.retreat(a); return {ok:true}; }
    case 'patrol': { const w=G.warships.find(x=>x.id===it.id&&x.a===pid); if(!w) return {err:'gone'}; const M=G.M; const x=Math.max(0,Math.min(M.W-1,it.x|0)), y=Math.max(0,Math.min(M.H-1,it.y|0)); return E.setPatrol(w,x,y)?{ok:true}:{err:'Tap open water for the patrol point'}; }
    case 'fishmove': { const f=G.fishers.find(x=>x.id===it.id&&x.a===pid); if(!f) return {err:'gone'}; return E.moveFisher(f,it.x|0,it.y|0); }
    case 'surrender': { if(G.phase!=='play'||!p.alive) return {err:'Not now'}; for(const a of G.attacks) if(a.a===pid) a.cancel=true; const M=G.M; for(let k=0;k<M.N;k++) if(G.owner[k]===pid) setOwner(k,0); p.troops=0; return {ok:true}; }
  }
  return {err:'bad'};
};
const hf64=new Float64Array(1), hu32=new Uint32Array(hf64.buffer);
E.hash=function(){
  let h=-2128831035; const mix=v=>{ h^=v|0; h=Math.imul(h,16777619); }; const fl=v=>{ hf64[0]=v; mix(hu32[0]); mix(hu32[1]); };
  mix(G.tick); mix(rs); mix(G.phase==='play'?1:0);
  const ow=G.owner; for(let i=0;i<ow.length;i++){ h^=ow[i]; h=Math.imul(h,16777619); }
  for(const p of G.players){ if(!p) continue; fl(p.troops); fl(p.gold); mix(p.tiles); mix(p.alive?1:0); }
  mix(G.attacks.length); for(const a of G.attacks){ mix(a.id); fl(a.troops); mix(a.front.length); for(const t of a.front) mix(t); }
  for(const arr of [G.boats,G.trade,G.warships,G.fishers]){ mix(arr.length); for(const u of arr){ fl(u.x); fl(u.y); } }
  mix(G.buildings.length); for(const b of G.buildings){ mix(b.owner); mix(b.level); mix(b.x); mix(b.y); for(let i=0;i<b.type.length;i++) mix(b.type.charCodeAt(i)); }
  mix(G.missiles.length); mix(G.allies.size); for(const k of G.allies) mix(k); mix(G.proposals.length); for(const pr of G.proposals){ mix(pr.a); mix(pr.b); } mix(G.uid);
  return h>>>0;
};
E.mpAssign=function(diff){
  const AI=ROOT.RWAI, T=AI&&AI.TRAINED; const t=T&&T.tiers&&T.tiers[diff]; const per=T&&T.personas?Object.keys(T.personas):[];
  const tw=t?AI.decode(t.g):null;
  return (p,i)=>{ if(p.kind==='bot'&&per.length){ const k=per[i%per.length]; p.w=AI.decode(T.personas[k].g); p.gm=null; p.goldM=null; p.persona=k; return; }
    p.w=tw; p.gm=t&&t.gm!=null?t.gm:null; p.goldM=t&&t.goldM!=null?t.goldM:null; if(t&&t.posts!=null) p.maxPosts=t.posts; };
};
E.isSeeded=()=>seeded;
// switch the engine between several running matches (server)
E.swap=function(g,state){ G=g; rs=state|0; seeded=true; rnd=mrand; };
})();
