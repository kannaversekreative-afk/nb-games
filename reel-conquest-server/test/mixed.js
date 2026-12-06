// Mixed-version test: a server bundling game/ (current) and game_prev/ (previous). Old- and new-version clients play at the same
// time in separate public lobbies / matches and never get matched together. Spawns its own server on port 8811.
const {spawn}=require('child_process'); const fs=require('fs'), path=require('path'), os=require('os'); const {SimClient}=require('./simclient');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=path.join(__dirname,'..'); let tmp=root;
if(process.env.REAL_PREV!=='1'){   // default: synthetic previous version (current sim + a comment); REAL_PREV=1: use the bundled server/game_prev
  tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rcmix-'));
  for(const f of ['server.js','simhost.js','package.json']) fs.copyFileSync(path.join(root,f),path.join(tmp,f));
  fs.symlinkSync(path.join(root,'node_modules'),path.join(tmp,'node_modules'));
  fs.cpSync(path.join(root,'game'),path.join(tmp,'game'),{recursive:true});
  fs.cpSync(path.join(root,'game'),path.join(tmp,'game_prev'),{recursive:true});
  fs.appendFileSync(path.join(tmp,'game_prev','engine.js'),'\n/* previous release */\n');   // different bytes => different sim version
}
const {loadSim}=require('../simhost'); const CUR=loadSim(path.join(tmp,'game')).version, PREV=loadSim(path.join(tmp,'game_prev')).version;
console.log('current',CUR,'previous',PREV);
let s=9; const rng=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
const results={}; let failed=false; const check=(n,ok,info)=>{ results[n]=ok?'PASS':'FAIL'; if(!ok) failed=true; console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); };
const srv=spawn('node',['server.js'],{cwd:tmp,env:Object.assign({},process.env,{PORT:8811,ADMIN_TOKEN:'tok',LOBBY_SECS:15,SIM_VERSION:CUR,PREV_SIM_VERSION:PREV}),stdio:['ignore','pipe','pipe']}); let out=''; srv.stdout.on('data',d=>out+=d); srv.stderr.on('data',d=>out+=d);
const URL='ws://127.0.0.1:8811';
const gj=async(p)=>(await fetch('http://127.0.0.1:8811'+p,{headers:{'X-Admin-Token':'tok'}})).json();
(async()=>{
  await sleep(1500);
  const mk=(n,v)=>new SimClient(URL,n,{sim:v===CUR?CUR:PREV,gameDir:path.join(tmp,v===CUR?'game':'game_prev')});
  const newC=[0,1,2].map(i=>mk('New'+i,CUR)), oldC=[0,1,2].map(i=>mk('Old'+i,PREV));
  for(const c of newC.concat(oldC)) await c.connect();
  check('welcome: new clients not outdated',newC.every(c=>c.welcome.outdated===false&&c.welcome.latest===CUR));
  check('welcome: old clients flagged outdated with latest version',oldC.every(c=>c.welcome.outdated===true&&c.welcome.latest===CUR&&c.welcome.sim===PREV));
  const bad=new SimClient(URL,'Bad',{sim:'deadbeef0000'}); await bad.connect(); await sleep(200);
  check('unknown version rejected with reload message',bad.lastError&&bad.lastError.code==='version'&&/Reload/.test(bad.lastError.msg),bad.lastError);
  // private lobby cross-version
  newC[0].send({t:'create',map:'med',mode:'ffa',duration:600,diff:'normal'}); await sleep(300); const code=newC[0].lobby.code;
  oldC[0].send({t:'join',code}); await sleep(300);
  check('old client cannot join a new-version private lobby',oldC[0].lastError&&oldC[0].lastError.code==='otherversion'&&!oldC[0].lobby,oldC[0].lastError);
  newC[1].send({t:'join',code}); await sleep(300); newC[0].send({t:'leave'}); newC[1].send({t:'leave'}); await sleep(200);
  // public lobbies: each version gets its own
  for(const c of newC.concat(oldC)) c.send({t:'join',kind:'public'}); await sleep(600);
  const ids=c=>c.lobby&&c.lobby.id;
  check('new clients share one public lobby',newC.every(c=>ids(c)&&ids(c)===ids(newC[0])),newC.map(ids));
  check('old clients share a different public lobby',oldC.every(c=>ids(c)&&ids(c)===ids(oldC[0]))&&ids(oldC[0])!==ids(newC[0]),oldC.map(ids));
  check('lobby lists are per version',newC[0].lobby.players.length===3&&oldC[0].lobby.players.length===3&&newC[0].lobby.players.every(p=>/^New/.test(p.name))&&oldC[0].lobby.players.every(p=>/^Old/.test(p.name)));
  await sleep(17000); // countdown -> both matches start
  const st=await gj('/stats'); const vs=st.matches.map(m=>m.version).sort();
  check('two matches, one per version, humans never mixed',st.matches.length===2&&vs[0]!==vs[1]&&st.matches.every(m=>m.humans===3),st.matches.map(m=>[m.version,m.humans]));
  check('clients started with their own sim',newC.every(c=>c.G)&&oldC.every(c=>c.G));
  // play 45 s, drop an old-version client and rejoin it
  const t0=Date.now(); let dropped=false, back=false;
  while(Date.now()-t0<45000){
    for(const c of newC.concat(oldC)) if(!c.closed&&rng()<0.4) c.randomAction(rng);
    const el=Date.now()-t0;
    if(!dropped&&el>15000){ dropped=true; oldC[2].ws.terminate(); }
    if(dropped&&!back&&el>20000){ back=true; const c=mk('Old2',PREV); c.token=oldC[2].token; await c.connect(); await sleep(400); oldC[2]=c; }
    await sleep(250);
  }
  await sleep(500);
  const cmp=g=>{ let n=0,m=0; for(const [t,h] of g[0].hashes) for(const c of g.slice(1)) if(c.hashes.has(t)){ n++; if(c.hashes.get(t)!==h) m++; } return {n,m}; };
  const a=cmp(newC), b=cmp(oldC);
  check('new-version group hashes match',a.n>0&&a.m===0,a); check('old-version group hashes match (incl. rejoin)',b.n>0&&b.m===0&&oldC[2].caughtUp>0,b);
  const fin=await gj('/stats'); check('server desyncs 0, version rejects counted',fin.totals.desyncs===0&&fin.totals.versionRejects>=1,fin.totals);
  console.log(JSON.stringify({results,matches:fin.matches.map(m=>({version:m.version,tick:m.tick,humans:m.humans,avgTickMs:m.avgTickMs,p95:m.p95TickMs,desyncs:m.desyncs}))},null,1));
  srv.kill('SIGINT'); process.exit(failed?1:0);
})().catch(e=>{ console.error(e,out); srv.kill(); process.exit(2); });
