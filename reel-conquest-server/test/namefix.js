// Bug 3 end-to-end: a name saved after connecting must reach the server seat
// (client re-hello). Spawns its own server on port 8821.
//  1. hello as 'Player', join a private lobby -> lobby shows 'Player'
//  2. re-hello as 'Arthur Mudge' (what the patched client sends) -> lobby shows the new name
//  3. start the match -> match humans carry 'Arthur Mudge', not 'Player'/'Player 2'
//  4. a second seat also named 'Arthur Mudge' dedupes to 'Arthur Mudge 2' in-match
const {spawn}=require('child_process'); const path=require('path'); const WebSocket=require('ws');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SIM=require('../simhost').SIM_VERSION;
let failed=false; const check=(n,ok,info)=>{ console.log((ok?'PASS ':'FAIL ')+n+(ok||!info?'':' '+JSON.stringify(info))); if(!ok) failed=true; };
const srv=spawn('node',['server.js'],{cwd:path.join(__dirname,'..'),env:Object.assign({},process.env,{PORT:8821,ADMIN_TOKEN:'tok',LOBBY_SECS:20,ALLOW_SHORT:1}),stdio:['ignore','pipe','pipe']});
let out=''; srv.stdout.on('data',d=>out+=d); srv.stderr.on('data',d=>out+=d);
class C{
  constructor(){ this.msgs=[]; }
  connect(name,token){ return new Promise(res=>{ this.ws=new WebSocket('ws://127.0.0.1:8821');
    this.ws.on('open',()=>this.ws.send(JSON.stringify({t:'hello',proto:1,sim:SIM,name,color:'default',token:token||null})));
    this.ws.on('message',d=>{ const m=JSON.parse(d); this.msgs.push(m); if(m.t==='welcome'){ this.token=m.token; this.hid=m.hid; res(); } if(m.t==='lobby') this.lobby=m.lobby; if(m.t==='start') this.start=m; }); }); }
  hello(name){ this.ws.send(JSON.stringify({t:'hello',proto:1,sim:SIM,name,color:'default',token:this.token})); }
  send(o){ this.ws.send(JSON.stringify(o)); }
  names(){ return this.lobby?this.lobby.players.map(p=>p.name):[]; }
}
(async()=>{
  await sleep(1200);
  const a=new C(); await a.connect('Player');
  a.send({t:'create',map:'med',mode:'ffa',duration:120,diff:'normal'}); await sleep(400);
  check('namefix: lobby shows hello name Player', a.names().includes('Player'), a.names());
  const code=a.lobby.code;
  a.hello('Arthur Mudge'); await sleep(400);
  check('namefix: re-hello updates lobby name to Arthur Mudge', a.names().includes('Arthur Mudge')&&!a.names().includes('Player'), a.names());
  const b=new C(); await b.connect('Arthur Mudge');
  b.send({t:'join',code}); await sleep(400);
  check('namefix: second Arthur Mudge joins the lobby', b.lobby&&b.lobby.players.length===2, b.names());
  a.send({t:'start'}); await sleep(800);
  const humans=a.start&&a.start.m.humans.map(h=>h.name);
  check('namefix: match humans are Arthur Mudge + Arthur Mudge 2', !!humans&&humans.includes('Arthur Mudge')&&humans.includes('Arthur Mudge 2'), humans);
  check('namefix: no Player/Player 2 labels in match', !!humans&&!humans.some(n=>/^Player/.test(n)), humans);
  a.ws.close(); b.ws.close(); srv.kill('SIGTERM'); await sleep(300);
  console.log(failed?'NAMEFIX TESTS FAILED':'NAMEFIX TESTS ALL PASS');
  process.exit(failed?1:0);
})().catch(e=>{ console.error(e); srv.kill('SIGKILL'); process.exit(2); });
