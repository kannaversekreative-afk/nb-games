const http=require('http'),fs=require('fs'),path=require('path');
const root=__dirname; const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg','.ico':'image/x-icon'};
const home=`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>NB Games</title><body style="background:#0b1220;color:#eef3fb;font-family:system-ui;padding:24px"><h1>NB Games</h1><p><a style="color:#ffc83d;font-size:22px" href="/gridiron-legends/">Gridiron Legends III</a></p><p><a style="color:#ffc83d;font-size:22px" href="/retro-ball/">Retro Ball</a></p><p><a style="color:#ffc83d;font-size:22px" href="/endzone/">Endzone</a></p><p><a style="color:#ffc83d;font-size:22px" href="/espresso-empire/">Espresso Empire</a></p><p><a style="color:#ffc83d;font-size:22px" href="/brain-rot/">Brain Rot 2</a></p><p><a style="color:#ffc83d;font-size:22px" href="https://grand-command-mp.onrender.com/">Grand Command v7</a></p></body>`;
http.createServer((req,res)=>{
  let p=decodeURIComponent(req.url.split('?')[0]);
  if(p==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(home);}
  if(p.endsWith('/'))p+='index.html';
  const f=path.join(root,p);
  if(!f.startsWith(root)){res.writeHead(403);return res.end();}
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('not found');}res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});res.end(d);});
}).listen(process.env.PORT||3000);
