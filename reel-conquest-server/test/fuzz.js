// Fuzz: malformed intents must never throw, never poison sim state with NaN.
// Exercises E.validate + E.applyIntent (server path) and E.applyIntent alone
// (defense in depth: a throw inside tickMatch would kill a live match).
const fs=require('fs'), path=require('path'), vm=require('vm');
const FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
function loadEngine(dir){ dir=dir||path.join(__dirname,'..','game'); const ctx={console:{log(){},warn(){},error(){}}}; ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx); for(const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f}); return ctx.RWE; }
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };
let s=20261206; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
const pick=a=>a[(rng()*a.length)|0];

const E=loadEngine(); E.seed(777);
const G=E.newGame({map:'world',humans:[{id:0,name:'Fuzz'}],nations:4,bots:4,tribes:2,duration:3600,diff:'normal',unitsInStep:true,assign:E.mpAssign('normal')});
const H=G.players.find(p=>p&&p.kind==='human');
// drive into play phase with a spawn
E.step(0.1);
const M=G.M; let spawnT=-1; for(let t=0;t<M.N;t++) if(M.land[t]&&!G.owner[t]&&M.ldist[t]>3){ spawnT=t; break; }
const rSpawn=E.applyIntent(H.id,{k:'spawn',x:spawnT%M.W,y:(spawnT/M.W)|0});
for(let i=0;i<3000&&G.phase!=='play';i++) E.step(0.1);
check('fuzz setup: spawn applied and reached play phase', G.phase==='play'&&H.tiles>0, {phase:G.phase,rSpawn,tiles:H.tiles,tick:G.tick});
H.gold=1e9; H.troops=1e6;

const KS=['spawn','atk','build','ally','accept','break','renew','retreat','patrol','fishmove','surrender','bogus','',null,42,undefined];
const VALS=[0,1,-1,0.5,-0.5,NaN,Infinity,-Infinity,1e308,-1e308,2147483647,-2147483648,1e9,'x','',null,undefined,true,[],[1,2],{}, {a:1}, 'atk', 3.7, -3.7];
const BKEYS=['port','city','silo','atom','hbomb','multi','strike','shell','reinforce','fish','warship','sam','bogus','',null,7,undefined];
const REALKS=['spawn','atk','build','ally','accept','break','renew','retreat','patrol','fishmove','surrender'];
const REALB=['port','city','silo','atom','hbomb','multi','mega','scatter','strike','shell','reinforce','fish','warship','sam','post','artillery','airfield','railgun'];
function nearValid(){
  const it={k:pick(REALKS), t:(rng()*M.N)|0, x:(rng()*M.W)|0, y:(rng()*M.H)|0, r:rng(), o:1+((rng()*(G.players.length-1))|0), b:pick(REALB), id:(rng()*50)|0};
  if(rng()<0.3){ const f=pick(['t','x','y','r','o','b','id','k']); it[f]=pick(VALS); } // corrupt one field
  return it;
}
function randIntent(){
  if(rng()<0.5) return nearValid();
  const it={k:pick(KS)};
  if(rng()<0.9) it.t=pick(VALS);
  if(rng()<0.9) it.x=pick(VALS);
  if(rng()<0.9) it.y=pick(VALS);
  if(rng()<0.9) it.r=pick(VALS);
  if(rng()<0.9) it.o=pick(VALS);
  if(rng()<0.9) it.b=pick(BKEYS);
  if(rng()<0.9) it.id=pick(VALS);
  return it;
}
function stateSane(){
  const h=E.hash(); if(!Number.isInteger(h)||h<0||h>4294967295) return 'hash not uint32: '+h;
  for(const p of G.players){ if(!p) continue;
    if(!Number.isFinite(p.troops)) return 'troops NaN pid='+p.id;
    if(!Number.isFinite(p.gold)) return 'gold NaN pid='+p.id;
    if(!Number.isFinite(p.tiles)||p.tiles<0) return 'tiles bad pid='+p.id+' '+p.tiles;
  }
  for(const a of G.attacks){ if(!Number.isFinite(a.troops)) return 'attack troops NaN'; for(const t of a.front) if(!Number.isInteger(t)||t<0||t>=M.N) return 'front tile bad: '+t; }
  return null;
}
let throws=0, firstThrow=null, applied=0, rejected=0;
for(let i=0;i<20000;i++){
  const it=randIntent();
  try{
    const err=E.validate(H.id,it);
    if(err) rejected++; else { E.applyIntent(H.id,it); applied++; }
  }catch(e){ throws++; if(!firstThrow) firstThrow={i,it:String(JSON.stringify(it)).slice(0,200),err:String(e&&e.message||e)}; }
  if(i%100===99){ try{ E.step(0.1); }catch(e){ throws++; if(!firstThrow) firstThrow={i,err:'step: '+String(e&&e.message||e)}; }
    const bad=stateSane(); if(bad){ check('fuzz: state sane at intent '+i, false, bad); break; } }
  if(G.over) break;
}
check('fuzz: validate+apply never throws (20000 malformed intents)', throws===0, firstThrow);
check('fuzz: play-phase paths actually exercised (applied>100)', applied>100, {applied,rejected});
check('fuzz: state sane after fuzz run', !stateSane(), stateSane());
console.log('  applied='+applied+' rejected='+rejected+' ticks='+G.tick);

// defense in depth: applyIntent WITHOUT validate must not throw either
let throws2=0, firstThrow2=null;
for(let i=0;i<5000;i++){
  const it=randIntent();
  try{ E.applyIntent(H.id,it); }catch(e){ throws2++; if(!firstThrow2) firstThrow2={i,it:String(JSON.stringify(it)).slice(0,200),err:String(e&&e.message||e)}; }
  if(i%100===99){ try{ E.step(0.1); }catch(e){ throws2++; if(!firstThrow2) firstThrow2={i,err:'step: '+String(e&&e.message||e)}; } }
  if(G.over) break;
}
check('fuzz: applyIntent alone never throws (5000 malformed intents)', throws2===0, firstThrow2);
check('fuzz: state sane after unvalidated fuzz', !stateSane(), stateSane());

console.log(failed?'FUZZ TESTS FAILED':'FUZZ TESTS ALL PASS');
process.exit(failed?1:0);
