// Headless test client: runs its own copy of the simulation like a browser would.
const fs=require('fs'), path=require('path'), vm=require('vm'), WebSocket=require('ws');
const FILES=['dmath.js','maps.js','data.js','ai.js','ai-weights.js','engine.js'];
const cache={};
function engine(dir){ dir=dir||path.join(__dirname,'..','game'); const srcs=cache[dir]||(cache[dir]=FILES.map(f=>[f,fs.readFileSync(path.join(dir,f),'utf8')])); const ctx={console}; ctx.window=ctx; vm.createContext(ctx); for(const [f,s] of srcs) vm.runInContext(s,ctx,{filename:f}); return ctx.RWE; }
class SimClient{
  constructor(url,name,opts){ this.url=url; this.name=name; this.opts=opts||{}; this.E=engine(this.opts.gameDir); this.G=null; this.token=null; this.hid=0; this.log=[]; this.hashes=new Map(); this.desyncs=0; this.rejects=0; this.lobby=null; this.handlers={}; this.ticks=0; this.seq=0; this.lastTickAt=0; this.gaps=[]; }
  on(t,f){ this.handlers[t]=f; }
  connect(){ return new Promise(res=>{ this.ws=new WebSocket(this.url); this.ws.on('open',()=>{ this.ws.send(JSON.stringify({t:'hello',proto:1,sim:this.opts.sim,name:this.name,color:'default',token:this.token})); });
    this.ws.on('message',d=>this.onMsg(JSON.parse(d),res)); this.ws.on('close',()=>{ this.closed=true; }); }); }
  send(o){ if(this.ws.readyState===1) this.ws.send(JSON.stringify(o)); }
  build(m){ const E=this.E; E.seed(m.seed); this.G=E.newGame(Object.assign({},m.cfg,{humans:m.humans.map(h=>({id:h.id,name:h.name})),unitsInStep:true,assign:E.mpAssign(m.cfg.diff)})); this.pidOf={}; for(const p of this.G.players) if(p&&p.hid!=null) this.pidOf[p.hid]=p.id; this.me=this.pidOf[this.hid]; this.G.me=this.me; }
  applyTick(n,entries){ const E=this.E,G=this.G; if(n!==G.tick+1) throw new Error(this.name+' tick gap '+G.tick+'->'+n);
    for(const [hid,it] of entries) E.applyIntent(this.pidOf[hid],it); E.step(0.1); G.events.length=0;
    if(n%50===0){ const h=E.hash(); this.hashes.set(n,h); if(!this.replaying) this.send({t:'hash',n,h}); } }
  onMsg(m,res){
    const f=this.handlers[m.t]; 
    switch(m.t){
      case 'welcome': this.hid=m.hid; this.token=m.token; this.welcome=m; res&&res(); break;
      case 'lobby': this.lobby=m.lobby; break;
      case 'start': this.build(m.m); break;
      case 'catchup': { this.build(m.m); const byTick=new Map(m.log.map(([n,e])=>[n,e])); this.replaying=true; for(let n=1;n<=m.m.tick;n++) this.applyTick(n,byTick.get(n)||[]); this.replaying=false; this.caughtUp=m.m.tick; break; }
      case 'tick': { const t=Date.now(); if(this.lastTickAt) this.gaps.push(t-this.lastTickAt); this.lastTickAt=t; this.ticks++; if(this.G) this.applyTick(m.n,m.i); break; }
      case 'desync': this.desyncs++; break;
      case 'reject': this.rejects++; break;
      case 'error': if(res&&!this.hid) res(); this.lastError=m; (this.errors=this.errors||[]).push(m); break;
      case 'draining': this.drainMsg=m; break;
      case 'end': this.endMsg=m; break;
    }
    if(f) f(m);
  }
  intent(i){ this.send({t:'intent',c:++this.seq,i}); }
  randomAction(rng){ const G=this.G,E=this.E; if(!G) return; const me=G.players[this.me]; if(!me) return; const M=G.M;
    if(G.phase==='spawn'){ for(let k=0;k<50;k++){ const t=(rng()*M.N)|0; if(M.land[t]&&!G.owner[t]){ this.intent({k:'spawn',x:t%M.W,y:(t/M.W)|0}); return; } } return; }
    if(!me.alive) return; const r=rng();
    if(r<0.6){ let tgt=-1; let k=0; for(const b of me.border){ for(const nb of E.neighborsOf(b)){ if(nb>=0&&M.land[nb]&&G.owner[nb]!==this.me){ tgt=nb; break; } } if(tgt>=0||++k>200) break; } if(tgt>=0) this.intent({k:'atk',t:tgt,r:0.2+rng()*0.4}); }
    else if(r<0.8){ const t=[...me.border][(rng()*me.border.size)|0]; const keys=['city','port','factory','post','fish','silo']; this.intent({k:'build',b:keys[(rng()*keys.length)|0],t:t==null?-1:t}); }
    else if(r<0.9){ const o=1+((rng()*(G.players.length-1))|0); this.intent({k:'ally',o}); }
    else this.intent({k:'atk',t:(rng()*M.N)|0,r:0.1}); }
}
module.exports={SimClient};
