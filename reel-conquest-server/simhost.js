// Loads the game simulation (the same files the browser runs) into an isolated VM context.
// One engine instance serves every match; E.swap() switches between their states.
const fs=require('fs'), path=require('path'), vm=require('vm'), crypto=require('crypto');
const SIM_FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
const dir=path.join(__dirname,'game');
const ctx={ console:{log(){},warn(){},error(){}} };
ctx.window=ctx; ctx.globalThis=ctx;
vm.createContext(ctx);
const h=crypto.createHash('sha256');
for(const f of SIM_FILES){ const b=fs.readFileSync(path.join(dir,f)); h.update(f); h.update(b); vm.runInContext(b.toString('utf8'),ctx,{filename:f}); }
module.exports={ E:ctx.RWE, AI:ctx.RWAI, MAPS:ctx.MAPS, SIM_VERSION:h.digest('hex').slice(0,12) };
