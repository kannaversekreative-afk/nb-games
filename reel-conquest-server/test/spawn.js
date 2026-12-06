// Spawn-guarantee + incoming-attack event tests (Labs playtest findings, Dec 6).
// Runs against game_next (the incoming sim).
//  1. Clicking a free pocket inside an empire must relocate to open land nearby
//     (claimed disk >= 25 free tiles), never a tiny enclave.
//  2. Clicking open land places the capital at the click.
//  3. A fully crowded click (no >=10 free tiles within 24) is rejected and an
//     existing spawn is preserved.
//  4. A new land attack on a human emits one 'attacked' event; merges don't re-emit.
//  5. Auto-spawn (Brian's report): roomy disk far from capitals on an open map;
//     guaranteed >=1 tile even when exactly one land tile is free.
const fs=require('fs'), path=require('path'), vm=require('vm');
const FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
function loadEngine(dir){ dir=dir||path.join(__dirname,'..','game_next'); const ctx={console:{log(){},warn(){},error(){}}}; ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx); for(const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f}); return ctx.RWE; }
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };

function setup(){
  const E=loadEngine(); E.seed(12345);
  const G=E.newGame({map:'med',humans:[{id:0,name:'H'},{id:1,name:'Emp'}],nations:0,bots:0,tribes:0,duration:3600,diff:'normal',unitsInStep:true});
  const M=G.M,W=M.W,Hh=M.H;
  const H=G.players[1], D=G.players[2];
  for(let t=0;t<M.N;t++) if(G.owner[t]) E.setOwner(t,0);
  // largest mass; empire owns its west 60%, east stays open
  const masses=new Map(); for(let t=0;t<M.N;t++){ if(M.land[t]) masses.set(M.mass[t],(masses.get(M.mass[t])||0)+1); }
  const big=[...masses.entries()].sort((a,b)=>b[1]-a[1])[0][0];
  let mnX=1e9,mxX=-1; for(let t=0;t<M.N;t++) if(M.land[t]&&M.mass[t]===big){ const x=t%W; if(x<mnX)mnX=x; if(x>mxX)mxX=x; }
  const splitX=mnX+(mxX-mnX)*0.6;
  for(let t=0;t<M.N;t++) if(M.land[t]&&M.mass[t]===big&&(t%W)<splitX) E.setOwner(t,D.id);
  D.capX=mnX+5; D.capY=10; D.spawned=true;
  // pocket: free disk radius 2 deep inside empire territory
  let pocket=-1;
  outer: for(let t=0;t<M.N;t++){ if(!M.land[t]||M.mass[t]!==big) continue; const x=t%W,y=(t/W)|0; if(x>splitX-12||x<splitX-30||y<30||y>Hh-30) continue;
    let ok=true; for(let dy=-6;dy<=6&&ok;dy++) for(let dx=-6;dx<=6;dx++){ const n=(y+dy)*W+(x+dx); if(M.land[n]&&G.owner[n]!==D.id&&Math.abs(dx)+Math.abs(dy)>2){ ok=false; break; } }
    if(ok){ pocket=t; break outer; } }
  const px=pocket%W, py=(pocket/W)|0;
  for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++){ const n=(py+dy)*W+(px+dx); if(M.land[n]) E.setOwner(n,0); }
  // open click: free tile in the open east with a full free disk
  let open=-1;
  for(let t=0;t<M.N;t++){ if(!M.land[t]||M.mass[t]!==big||G.owner[t]) continue; const x=t%W,y=(t/W)|0; if(x<splitX+15||y<10||y>Hh-10) continue;
    let free=0; for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++){ const n=(y+dy)*W+(x+dx); if(M.land[n]&&!G.owner[n]&&M.mass[n]===big) free++; }
    if(free>=50){ open=t; break; } }
  return {E,G,M,H,D,pocket,open,big,splitX};
}
function tilesOf(G,pid){ let n=0; for(let t=0;t<G.M.N;t++) if(G.owner[t]===pid) n++; return n; }

// 1) pocket click relocates
{
  const {E,G,M,H,pocket}=setup();
  check('spawn setup: pocket + open tiles found', pocket>0);
  const ok=E.placeHuman(pocket%M.W,(pocket/M.W)|0,H.id);
  const claimed=tilesOf(G,H.id);
  const capDist=Math.abs(H.capX-(pocket%M.W))+Math.abs(H.capY-((pocket/M.W)|0));
  check('spawn: pocket click relocates to open land (disk >= 25 claimed)', ok&&claimed>=25&&capDist>4, {ok,claimed,capDist,cap:[H.capX,H.capY]});
}
// 2) open click places at the click
{
  const {E,G,M,H,open}=setup();
  const ok=E.placeHuman(open%M.W,(open/M.W)|0,H.id);
  check('spawn: open click places capital at the click', ok&&H.capX===open%M.W&&H.capY===((open/M.W)|0)&&tilesOf(G,H.id)>=25, {ok,cap:[H.capX,H.capY],click:[open%M.W,(open/M.W)|0]});
}
// 3) fully crowded click rejected, existing spawn preserved
{
  const {E,G,M,H,D,pocket}=setup();
  // H spawns in the open east first
  const s2=setup(); // fresh geometry reference for open tile
  E.placeHuman(s2.open%M.W,(s2.open/M.W)|0,H.id);
  const before=tilesOf(G,H.id), capBefore=[H.capX,H.capY];
  // now wall off the pocket completely: empire owns everything within 45 except radius-1 pocket
  const px=pocket%M.W, py=(pocket/M.W)|0;
  for(let dy=-45;dy<=45;dy++) for(let dx=-45;dx<=45;dx++){ const n=(py+dy)*M.W+(px+dx); if(M.land[n]&&G.owner[n]!==H.id) E.setOwner(n,D.id); }
  for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const n=(py+dy)*M.W+(px+dx); if(M.land[n]) E.setOwner(n,0); }
  const ok=E.placeHuman(px,py,H.id);
  check('spawn: fully crowded click rejected, old spawn preserved', ok===false&&tilesOf(G,H.id)===before&&H.capX===capBefore[0]&&H.capY===capBefore[1], {ok,before,after:tilesOf(G,H.id)});
}
// 4) attacked event
{
  const {E,G,M,H,D,open}=setup();
  E.placeHuman(open%M.W,(open/M.W)|0,H.id);
  G.phase='play'; G.playT=100; H.troops=1e6; D.troops=1e6;
  // give D a border with H: D owns everything west of H's disk edge
  for(let t=0;t<M.N;t++) if(M.land[t]&&M.mass[t]===M.mass[open]&&!G.owner[t]&&(t%M.W)<H.capX-4) E.setOwner(t,D.id);
  G.events.length=0;
  const at=E.startAttack(D.id,H.id,100000);
  const evs=G.events.filter(e=>e.type==='attacked');
  check('attacked: new attack on human emits one attacked event', !!at&&evs.length===1&&evs[0].a===D.id&&evs[0].d===H.id, {at:!!at,evs});
  E.startAttack(D.id,H.id,50000); // merge into existing attack
  const evs2=G.events.filter(e=>e.type==='attacked');
  check('attacked: merging attack does not re-emit', evs2.length===1, {n:evs2.length});
}
{ // 5. auto-spawn fairness + guarantee (Brian's report)
  const {E,G,M,H,D}=setup();
  G.spawnLeft=0.05; E.step(0.1); // phase flip auto-spawns H
  const d2=(H.capX-D.capX)**2+(H.capY-D.capY)**2;
  check('autospawn: roomy disk far from the empire capital', H.spawned&&tilesOf(G,H.id)>=25&&d2>=900, {spawned:H.spawned,tiles:tilesOf(G,H.id),dist:Math.round(Math.sqrt(d2))});
}
{ // 5b. exactly one free land tile: auto-spawn must still claim it (no 0-tile entry)
  const {E,G,M,H,D}=setup();
  let lone=-1;
  for(let t=0;t<M.N;t++){ if(M.land[t]&&!G.owner[t]){ lone=t; break; } }
  for(let t=0;t<M.N;t++) if(M.land[t]&&t!==lone) E.setOwner(t,D.id);
  G.spawnLeft=0.05; E.step(0.1);
  check('autospawn: guaranteed tile on a full map', H.spawned&&tilesOf(G,H.id)>=1, {spawned:H.spawned,tiles:tilesOf(G,H.id)});
}
console.log(failed?'SPAWN TESTS FAILED':'SPAWN TESTS ALL PASS');
process.exit(failed?1:0);
