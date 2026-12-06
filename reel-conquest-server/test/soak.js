// Soak: long bot-heavy match, twice with the same seed. Asserts determinism
// (identical hash sequences), finite state, and reports tick-time/memory drift.
const fs=require('fs'), path=require('path'), vm=require('vm');
const FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
function loadEngine(dir){ dir=dir||path.join(__dirname,'..','game'); const ctx={console:{log(){},warn(){},error(){}}}; ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx); for(const f of FILES) vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f}); return ctx.RWE; }
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+(ok||!info?n:n+' '+JSON.stringify(info))); if(!ok) failed=true; };

function run(seed,ticks){
  const E=loadEngine(); E.seed(seed);
  const G=E.newGame({map:'world',humans:[{id:0,name:'SoakA'},{id:1,name:'SoakB'}],nations:6,bots:6,tribes:3,duration:3600,diff:'hard',unitsInStep:true,assign:E.mpAssign('hard')});
  const M=G.M;
  let s=seed; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
  const hashes=[]; let tickMs=0, tickMax=0, nan=null;
  const mem0=process.memoryUsage().rss;
  for(let i=0;i<ticks;i++){
    // scripted humans: periodic random valid attacks/builds through the intent path
    if(G.phase==='spawn'){ for(const p of G.players){ if(p&&p.kind==='human'&&!p.spawned){ for(let t=0;t<M.N;t++) if(M.land[t]&&!G.owner[t]&&M.ldist[t]>3){ E.applyIntent(p.id,{k:'spawn',x:t%M.W,y:(t/M.W)|0}); break; } } } }
    else if(G.phase==='play'&&i%7===0){ for(const p of G.players){ if(p&&p.kind==='human'&&p.alive){ const t=(rng()*M.N)|0; const it=rng()<0.7?{k:'atk',t,r:0.1+rng()*0.4}:{k:'build',b:['city','port','post','artillery'][(rng()*4)|0],t}; if(!E.validate(p.id,it)) E.applyIntent(p.id,it); } } }
    const t0=process.hrtime.bigint(); E.step(0.1); const ms=Number(process.hrtime.bigint()-t0)/1e6;
    tickMs+=ms; if(ms>tickMax) tickMax=ms;
    if(G.tick%50===0){ const h=E.hash(); hashes.push(h); if(!Number.isInteger(h)) nan='hash@'+G.tick; }
    if(i%500===499){ for(const p of G.players){ if(p&&(!Number.isFinite(p.troops)||!Number.isFinite(p.gold))) nan='player@'+G.tick; } }
    if(G.over) break;
  }
  return {hashes, ticks:G.tick, over:!!G.over, avgTickMs:+(tickMs/Math.max(1,G.tick)).toFixed(2), maxTickMs:+tickMax.toFixed(1),
    memMB:+((process.memoryUsage().rss-mem0)/1048576).toFixed(1), nan,
    alive:G.players.filter(p=>p&&p.alive).length, logLen:G.attacks.length};
}
const TICKS=+process.env.TICKS||6000;
const a=run(424242,TICKS);
console.log('run A:',JSON.stringify(a));
check('soak: run A finite state throughout', !a.nan, a.nan);
const b=run(424242,TICKS);
console.log('run B:',JSON.stringify(b));
check('soak: determinism — identical hash sequences across two runs', a.hashes.length===b.hashes.length&&a.hashes.every((h,i)=>h===b.hashes[i]), {aLen:a.hashes.length,bLen:b.hashes.length});
check('soak: avg tick under 25ms on this VM', a.avgTickMs<25, a.avgTickMs);
console.log(failed?'SOAK TESTS FAILED':'SOAK TESTS ALL PASS');
process.exit(failed?1:0);
