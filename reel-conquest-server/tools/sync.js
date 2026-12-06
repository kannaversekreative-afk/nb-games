// Dev tool: copy the simulation files from the game client into server/game and
// stamp the shared simulation version into the client's js/config.js.
const fs=require('fs'), path=require('path'), crypto=require('crypto');
const SIM_FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
const src=path.join(__dirname,'..','..','js'), dst=path.join(__dirname,'..','game');
fs.mkdirSync(dst,{recursive:true});
// KEEP_PREV=1: before overwriting, keep the currently bundled simulation as server/game_prev (changeover support)
if(process.env.KEEP_PREV==='1'&&fs.existsSync(path.join(dst,'engine.js'))){
  const prev=path.join(__dirname,'..','game_prev'); fs.rmSync(prev,{recursive:true,force:true}); fs.mkdirSync(prev,{recursive:true});
  let differs=false; for(const f of SIM_FILES){ const a=fs.readFileSync(path.join(dst,f)), b=fs.readFileSync(path.join(src,f)); if(!a.equals(b)) differs=true; fs.writeFileSync(path.join(prev,f),a); }
  if(!differs){ fs.rmSync(prev,{recursive:true,force:true}); console.log('sim unchanged, no game_prev kept'); } else console.log('previous sim kept in server/game_prev');
}
const h=crypto.createHash('sha256');
for(const f of SIM_FILES){ const b=fs.readFileSync(path.join(src,f)); fs.writeFileSync(path.join(dst,f),b); h.update(f); h.update(b); }
const ver=h.digest('hex').slice(0,12);
const cfgPath=path.join(src,'config.js'); let server='';
try{ const m=/server:'([^']*)'/.exec(fs.readFileSync(cfgPath,'utf8')); if(m) server=m[1]; }catch(e){}
if(process.env.SERVER_URL!=null) server=process.env.SERVER_URL;
fs.writeFileSync(cfgPath,`window.RC_CONFIG={server:'${server.replace(/[^\w.:\/\-]/g,'')}',sim:'${ver}'};\n`);
console.log('sim version',ver,'server',JSON.stringify(server));
