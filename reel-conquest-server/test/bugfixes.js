// Regression tests for the Dec 6, 2026 playtest bugs (Mudge report):
//  1. "No beach to land on" when an invade click lands >40 tiles from the target's
//     owned coast on the same land mass (nearestCoastOf radius limit).
//  2. Bots proposing alliances to players they are actively attacking
//     (botThink, botThinkOld, and the periodic human-proposal path).
// Headless: loads the game/ engine directly, no server needed.
const fs=require('fs'), path=require('path'), vm=require('vm');
const FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
function loadEngine(dir){ dir=dir||path.join(__dirname,'..','game'); const ctx={console:{log(){},warn(){},error(){}}}; ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx); for(const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f}); return ctx.RWE; }
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };
const hostile=(G,a,b)=>G.attacks.some(x=>(x.a===a&&x.d===b)||(x.a===b&&x.d===a));

/* ---------- Bug 1: inland invade click must find the target's coast ---------- */
function bug1Setup(E){
  E.seed(12345);
  const G=E.newGame({map:'med',humans:[{id:0,name:'Atk'},{id:1,name:'Def'}],nations:0,bots:0,tribes:0,duration:3600,diff:'normal',unitsInStep:true});
  const M=G.M,W=M.W,H=M.H;
  const A=G.players[1], D=G.players[2];
  // Chebyshev distance from every land tile to the nearest coast tile of its own mass (8-dir BFS per mass)
  const dist=new Int32Array(M.N).fill(-1); const q=[];
  for(let t=0;t<M.N;t++) if(M.land[t]&&M.coast[t]){ dist[t]=0; q.push(t); }
  for(let h=0;h<q.length;h++){ const t=q[h],x=t%W,y=(t/W)|0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ if(!dx&&!dy) continue; const nx=x+dx,ny=y+dy; if(nx<0||ny<0||nx>=W||ny>=H) continue; const n=ny*W+nx; if(M.land[n]&&M.mass[n]===M.mass[t]&&dist[n]<0){ dist[n]=dist[t]+1; q.push(n); } } }
  // masses with an inland tile >40 from their coast, and masses with a coast to attack from
  const masses=new Map();
  for(let t=0;t<M.N;t++){ if(!M.land[t]) continue; const m=M.mass[t]; if(!masses.has(m)) masses.set(m,{tiles:[],coast:0,inland:-1,inlandD:-1}); const e=masses.get(m); e.tiles.push(t); if(M.coast[t]) e.coast++; if(dist[t]>e.inlandD){ e.inlandD=dist[t]; e.inland=t; } }
  const targets=[...masses.entries()].filter(([,e])=>e.inlandD>40).sort((a,b)=>b[1].inlandD-a[1].inlandD);
  const attackers=[...masses.entries()].filter(([,e])=>e.coast>0);
  return {G,M,A,D,targets,attackers};
}
function bug1(){
  const E=loadEngine();
  const {G,M,A,D,targets,attackers}=bug1Setup(E);
  check('bug1 setup: a mass with inland tile >40 from its coast exists', targets.length>0, {targets:targets.map(([m,e])=>m+':'+e.inlandD)});
  let beachFails=0, seaFails=0, success=null;
  outer:
  for(const [tm,te] of targets){
    for(const [am,ae] of attackers){
      if(am===tm) continue;
      for(let t=0;t<M.N;t++) if(G.owner[t]) E.setOwner(t,0);
      for(const t of te.tiles) E.setOwner(t,D.id);
      for(const t of ae.tiles) E.setOwner(t,A.id);
      G.playT=100; A.troops=1e6; D.troops=1e6; A.boats=0; G.boats.length=0;
      const r=E.actOn(te.inland,100000,A.id);
      if(r.ok&&r.boat){ success={tm,am,inland:te.inland,inlandD:te.inlandD,dst:G.boats[0].dst}; break outer; }
      if(r.err==='No beach to land on') beachFails++; else if(r.err==='No sea route') seaFails++;
      else check('bug1: unexpected actOn error', false, r);
    }
  }
  check('bug1: inland invade (>40 from coast) launches a boat', !!success, {beachFails,seaFails});
  if(success){
    const dst=success.dst;
    check('bug1: boat lands on a defender-owned coast tile of the target mass', M.coast[dst]===1&&G.owner[dst]===D.id&&M.mass[dst]===success.tm, {dst});
    // determinism: identical setup -> identical landing tile
    const E2=loadEngine(); const s2=bug1Setup(E2); const G2=s2.G;
    const te=s2.targets.find(([m])=>m===success.tm)[1], ae=s2.attackers.find(([m])=>m===success.am)[1];
    for(const t of te.tiles) E2.setOwner(t,s2.D.id);
    for(const t of ae.tiles) E2.setOwner(t,s2.A.id);
    G2.playT=100; s2.A.troops=1e6; s2.D.troops=1e6;
    const r2=E2.actOn(te.inland,100000,s2.A.id);
    check('bug1: landing choice is deterministic across identical runs', r2.ok&&G2.boats[0].dst===dst, {dst2:G2.boats[0]&&G2.boats[0].dst});
  }
  // coastal click still works (radius path unchanged)
  const E3=loadEngine(); const s3=bug1Setup(E3); const G3=s3.G;
  const [tm3,te3]=s3.targets[0]; const [am3,ae3]=s3.attackers.find(([m])=>m!==tm3);
  for(const t of te3.tiles) E3.setOwner(t,s3.D.id);
  for(const t of ae3.tiles) E3.setOwner(t,s3.A.id);
  G3.playT=100; s3.A.troops=1e6; s3.D.troops=1e6;
  const coastT=te3.tiles.find(t=>s3.M.coast[t]);
  const r3=E3.actOn(coastT,100000,s3.A.id);
  check('bug1: direct coastal invade still launches a boat', !!(r3.ok&&r3.boat), r3);
  // a target whose territory reaches no coast on the clicked mass still errors
  const E4=loadEngine(); const s4=bug1Setup(E4); const G4=s4.G;
  const [tm4,te4]=s4.targets[0]; const [am4,ae4]=s4.attackers.find(([m])=>m!==tm4);
  // defender owns only an inland disk (no coast tiles); attacker owns another mass
  const cx=te4.inland%s4.M.W, cy=(te4.inland/s4.M.W)|0;
  for(let y=cy-5;y<=cy+5;y++) for(let x=cx-5;x<=cx+5;x++){ const t=y*s4.M.W+x; if(s4.M.land[t]&&s4.M.mass[t]===tm4&&!s4.M.coast[t]) E4.setOwner(t,s4.D.id); }
  for(const t of ae4.tiles) E4.setOwner(t,s4.A.id);
  G4.playT=100; s4.A.troops=1e6; s4.D.troops=1e6;
  const r4=E4.actOn(te4.inland,100000,s4.A.id);
  check('bug1: target with no owned coast on the mass still returns "No beach to land on"', r4.err==='No beach to land on', r4);
}

/* ---------- Bug 2: bots must not propose alliances to hostile targets ---------- */
function rigBotGame(seed){
  const E=loadEngine(); E.seed(seed);
  const G=E.newGame({map:'world',humans:[{id:0,name:'Human'}],nations:0,bots:1,tribes:0,duration:3600,diff:'normal',unitsInStep:true,assign:E.mpAssign('normal')});
  const M=G.M,W=M.W,Hh=M.H;
  const H=G.players.find(p=>p&&p.kind==='human'), B=G.players.find(p=>p&&p.kind==='bot');
  for(let t=0;t<M.N;t++) if(G.owner[t]) E.setOwner(t,0);
  // human owns the largest mass; the bot holds a compact inland disk inside it,
  // so the bot's only neighbour is the human and the attack front stays short.
  const masses=new Map(); for(let t=0;t<M.N;t++){ if(!M.land[t]) continue; const m=M.mass[t]; masses.set(m,(masses.get(m)||0)+1); }
  const big=[...masses.entries()].sort((a,b)=>b[1]-a[1])[0][0];
  // Chebyshev distance to coast (same-mass BFS) to place the disk well inland
  const dist=new Int32Array(M.N).fill(-1); const q=[];
  for(let t=0;t<M.N;t++) if(M.land[t]&&M.coast[t]){ dist[t]=0; q.push(t); }
  for(let h=0;h<q.length;h++){ const t=q[h],x=t%W,y=(t/W)|0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ if(!dx&&!dy) continue; const nx=x+dx,ny=y+dy; if(nx<0||ny<0||nx>=W||ny>=Hh) continue; const n=ny*W+nx; if(M.land[n]&&M.mass[n]===M.mass[t]&&dist[n]<0){ dist[n]=dist[t]+1; q.push(n); } } }
  let center=-1,cd=-1; for(let t=0;t<M.N;t++) if(M.land[t]&&M.mass[t]===big&&dist[t]>cd){ cd=dist[t]; center=t; }
  const cx=center%W, cy=(center/W)|0, R=12;
  // human region: mass tiles within a Chebyshev radius of the centre, grown to ~45% of
  // total land (below the 80% win line); the bot disk sits deep inside it.
  let HR=60, hTiles=0;
  const countRegion=r=>{ let n=0; for(let t=0;t<M.N;t++){ if(!M.land[t]||M.mass[t]!==big) continue; const x=t%W,y=(t/W)|0; if(Math.max(Math.abs(x-cx),Math.abs(y-cy))<=r) n++; } return n; };
  while(HR<Math.max(W,Hh)&&countRegion(HR)<M.totalLand*0.45) HR+=20;
  for(let t=0;t<M.N;t++){ if(!M.land[t]||M.mass[t]!==big) continue; const x=t%W,y=(t/W)|0; if(Math.max(Math.abs(x-cx),Math.abs(y-cy))<=HR){ E.setOwner(t,H.id); hTiles++; } }
  let bn=0; for(let y=cy-R;y<=cy+R;y++) for(let x=cx-R;x<=cx+R;x++){ if((x-cx)*(x-cx)+(y-cy)*(y-cy)>R*R+1) continue; const t=y*W+x; if(M.land[t]&&M.mass[t]===big){ E.setOwner(t,B.id); bn++; } }
  B.capX=cx; B.capY=cy; H.capX=cx; H.capY=cy;
  B.spawned=true; H.spawned=true; G.phase='play'; G.playT=100; G.timeLeft=1e9;
  H.seenB=new Set([B.id]); // the human borders the bot; seenB is the engine's "has seen" cache
  E.step(0.1); G.events.length=0; // populate p.cap
  const diskSet=new Set(); for(let y=cy-R;y<=cy+R;y++) for(let x=cx-R;x<=cx+R;x++){ const t=y*W+x; if(G.owner[t]===B.id) diskSet.add(t); }
  // restore any tiles the bot ate outside its disk, keeping geometry (and the
  // attack front) stable for thousands of ticks
  const restore=()=>{ for(let y=cy-90;y<=cy+90;y++) for(let x=cx-90;x<=cx+90;x++){ if(x<0||y<0||x>=W||y>=Hh) continue; const t=y*W+x; if(G.owner[t]===B.id&&!diskSet.has(t)) E.setOwner(t,H.id); } };
  return {E,G,H,B,diskTiles:bn,restore};
}
function runTicks(E,G,n,maintain){
  const seen=new Set(G.proposals.map(p=>p.a+','+p.b+','+p.t));
  let violations=0, botProposals=0, firstViolation=null;
  for(let i=0;i<n;i++){
    E.step(0.1); G.events.length=0;
    for(const pr of G.proposals){ const k=pr.a+','+pr.b+','+pr.t; if(seen.has(k)) continue; seen.add(k);
      const A=G.players[pr.a]; if(A&&A.kind!=='human'){ botProposals++; if(hostile(G,pr.a,pr.b)){ violations++; if(!firstViolation) firstViolation={tick:G.tick,a:pr.a,b:pr.b}; } } }
    if(maintain) maintain(i);
    if(G.over) break;
  }
  return {violations,botProposals,firstViolation,ticks:G.tick,over:!!G.over};
}
function makeHostile(E,G,B,H){
  B.troops=2e6; H.troops=1e9;
  return E.startAttack(B.id,H.id,1e6);
}
// keep the bot->human attack alive (pool topped up) and troop levels rigged,
// so hostility is continuous and the bot's think reaches the proposal branch.
function hostileMaintain(E,G,B,H,restore){
  return i=>{
    const at=G.attacks.find(x=>x.a===B.id&&x.d===H.id);
    if(!at){ B.troops=2e6; E.startAttack(B.id,H.id,1e6); } else at.troops=Math.max(at.troops,1e6);
    B.troops=B.cap*0.5; H.troops=1e9;
    if(i%10===9) restore(); };
}
function calmMaintain(E,G,B,H,restore){
  return i=>{ B.troops=B.cap*0.5; H.troops=1e9; if(i%10===9) restore(); };
}
function bug2a(){ // trained botThink path, allyP forced to 1, attack branches rigged off
  const {E,G,H,B,restore}=rigBotGame(999);
  B.w.allyP=1; B.w.aThr=2; B.w.bigThr=2; B.w.nThr=0.1;
  const at=makeHostile(E,G,B,H);
  check('bug2a setup: bot attack on human is active', !!at&&hostile(G,B.id,H.id));
  const r1=runTicks(E,G,2000,hostileMaintain(E,G,B,H,restore));
  check('bug2a: trained bot never proposes to a hostile target (2000 ticks)', r1.violations===0&&!r1.over, r1);
  for(const a of G.attacks) a.cancel=true;
  runTicks(E,G,10,null);
  check('bug2a setup: hostility cleared', !hostile(G,B.id,H.id));
  const r2=runTicks(E,G,600,calmMaintain(E,G,B,H,restore));
  check('bug2a: bot still proposes when NOT hostile (fix does not break proposals)', r2.botProposals>0&&r2.violations===0&&!r2.over, r2);
}
function bug2b(){ // legacy botThinkOld path (p.w = null)
  const {E,G,H,B,restore}=rigBotGame(4242);
  B.w=null;
  const at=makeHostile(E,G,B,H);
  check('bug2b setup: bot attack on human is active', !!at&&hostile(G,B.id,H.id));
  const r1=runTicks(E,G,3000,hostileMaintain(E,G,B,H,restore));
  check('bug2b: legacy bot never proposes to a hostile target (3000 ticks)', r1.violations===0&&!r1.over, r1);
  for(const a of G.attacks) a.cancel=true;
  runTicks(E,G,10,null);
  const r2=runTicks(E,G,3000,calmMaintain(E,G,B,H,restore));
  check('bug2b: legacy bot still proposes when NOT hostile', r2.botProposals>0&&r2.violations===0&&!r2.over, r2);
}
function bug2c(){ // periodic human-proposal path only (allyP=0 + attack branches rigged off)
  const {E,G,H,B,restore}=rigBotGame(777);
  B.w.allyP=0; B.w.aThr=2; B.w.bigThr=2; B.w.nThr=0.1;
  const at=makeHostile(E,G,B,H);
  check('bug2c setup: bot attack on human is active', !!at&&hostile(G,B.id,H.id));
  const r1=runTicks(E,G,9000,hostileMaintain(E,G,B,H,restore));
  check('bug2c: periodic path never proposes to a hostile target (9000 ticks)', r1.violations===0&&!r1.over, r1);
  for(const a of G.attacks) a.cancel=true;
  runTicks(E,G,10,null);
  const r2=runTicks(E,G,9000,calmMaintain(E,G,B,H,restore));
  check('bug2c: periodic path still proposes when NOT hostile', r2.botProposals>0&&r2.violations===0&&!r2.over, r2);
}

/* ---------- Bug 1 guard: building placement must NOT use the invade fallback ---------- */
function bug1Guard(){
  const E=loadEngine(); const s=bug1Setup(E); const G=s.G;
  const [tm,te]=s.targets[0];
  for(const t of te.tiles) E.setOwner(t,s.A.id);
  G.playT=100; s.A.troops=1e6; s.A.gold=1e9;
  // inland tile >40 from coast: port build must still fail with "Must be on your coast"
  const rIn=E.build(s.A.id,'port',te.inland);
  check('bug1 guard: inland port build still errors (fallback is invade-only)', rIn.err==='Must be on your coast', rIn);
  // coastal tile: port build succeeds
  const coastT=te.tiles.find(t=>s.M.coast[t]);
  const rCoast=E.build(s.A.id,'port',coastT);
  check('bug1 guard: coastal port build still succeeds', rCoast.ok===true, rCoast);
}

/* ---------- hardening: troop sends can never drive troops negative ---------- */
function clampGuard(){
  const E=loadEngine(); const s=bug1Setup(E); const G=s.G;
  const [tm,te]=s.targets[0]; const [am,ae]=s.attackers.find(([m])=>m!==tm);
  for(const t of te.tiles) E.setOwner(t,s.D.id);
  for(const t of ae.tiles) E.setOwner(t,s.A.id);
  G.playT=100; s.A.troops=1000; s.D.troops=1e6;
  const coastT=te.tiles.find(t=>s.M.coast[t]);
  const r=E.sendBoat(s.A.id,coastT,1e9);
  check('clamp: sendBoat with troops>available clamps, troops never negative', r.ok===true&&s.A.troops>=0&&G.boats[0].troops<=1000, {r:r.ok,left:s.A.troops,boat:G.boats[0]&&G.boats[0].troops});
  const E2=loadEngine(); const s2=bug1Setup(E2); const G2=s2.G;
  const [tm2,te2]=s2.targets[0];
  // split the mass: defender west half, attacker east half -> shared land border
  let mnX=1e9,mxX=-1; for(const t of te2.tiles){ const x=t%s2.M.W; if(x<mnX)mnX=x; if(x>mxX)mxX=x; } const midX=(mnX+mxX)/2;
  for(const t of te2.tiles) E2.setOwner(t,(t%s2.M.W)<midX?s2.D.id:s2.A.id);
  G2.playT=100; s2.A.troops=1000; s2.D.troops=1e6;
  const at=E2.startAttack(s2.A.id,s2.D.id,1e9);
  check('clamp: startAttack with troops>available clamps, troops never negative', !!at&&s2.A.troops>=0&&at.troops<=1000, {at:!!at,left:s2.A.troops,pool:at&&at.troops});
}

bug1();
bug1Guard();
clampGuard();
bug2a();
bug2b();
bug2c();
console.log(failed?'BUGFIX TESTS FAILED':'BUGFIX TESTS ALL PASS');
process.exit(failed?1:0);
