// Loads game simulations (the same files the browser runs) into isolated VM contexts.
// One engine instance per sim version; E.swap() switches between the matches running on it.
//   game/       current simulation (must match the client currently deployed)
//   game_prev/  optional: the previous simulation, kept loaded during a client changeover
const fs=require('fs'), path=require('path'), vm=require('vm'), crypto=require('crypto');
const SIM_FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
function loadSim(dir){
  const ctx={ console:{log(){},warn(){},error(){}} };
  ctx.window=ctx; ctx.globalThis=ctx;
  vm.createContext(ctx);
  const h=crypto.createHash('sha256');
  for(const f of SIM_FILES){ const b=fs.readFileSync(path.join(dir,f)); h.update(f); h.update(b); vm.runInContext(b.toString('utf8'),ctx,{filename:f}); }
  return { E:ctx.RWE, AI:ctx.RWAI, MAPS:ctx.MAPS, version:h.digest('hex').slice(0,12), dir };
}
const cur=loadSim(path.join(__dirname,'game'));
let prev=null;
const prevDir=path.join(__dirname,'game_prev');
if(fs.existsSync(path.join(prevDir,'engine.js'))){ try{ prev=loadSim(prevDir); if(prev.version===cur.version) prev=null; }catch(e){ console.error('game_prev failed to load:',e.message); prev=null; } }
// SIM_VERSION / PREV_SIM_VERSION env vars are optional sanity checks against the bundled folders
if(process.env.SIM_VERSION&&process.env.SIM_VERSION!==cur.version){ console.error(`SIM_VERSION=${process.env.SIM_VERSION} but server/game is ${cur.version}`); process.exit(1); }
if(process.env.PREV_SIM_VERSION&&(!prev||process.env.PREV_SIM_VERSION!==prev.version)){ console.error(`PREV_SIM_VERSION=${process.env.PREV_SIM_VERSION} but server/game_prev is ${prev?prev.version:'missing'}`); process.exit(1); }
const sims=new Map([[cur.version,cur]]); if(prev) sims.set(prev.version,prev);
module.exports={ E:cur.E, AI:cur.AI, MAPS:cur.MAPS, SIM_VERSION:cur.version, PREV_SIM_VERSION:prev?prev.version:null, sims, loadSim };
