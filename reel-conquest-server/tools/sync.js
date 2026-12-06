// Dev tool: copy the simulation files from the game client into server/game and
// stamp the shared simulation version into the client's js/config.js.
const fs=require('fs'), path=require('path'), crypto=require('crypto');
const SIM_FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
const src=path.join(__dirname,'..','..','js'), dst=path.join(__dirname,'..','game');
fs.mkdirSync(dst,{recursive:true});
const h=crypto.createHash('sha256');
for(const f of SIM_FILES){ const b=fs.readFileSync(path.join(src,f)); fs.writeFileSync(path.join(dst,f),b); h.update(f); h.update(b); }
const ver=h.digest('hex').slice(0,12);
const cfgPath=path.join(src,'config.js'); let server='';
try{ const m=/server:'([^']*)'/.exec(fs.readFileSync(cfgPath,'utf8')); if(m) server=m[1]; }catch(e){}
if(process.env.SERVER_URL!=null) server=process.env.SERVER_URL;
fs.writeFileSync(cfgPath,`window.RC_CONFIG={server:'${server.replace(/[^\w.:\/\-]/g,'')}',sim:'${ver}'};\n`);
console.log('sim version',ver,'server',JSON.stringify(server));
