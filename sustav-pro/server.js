'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ROOT = __dirname;
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
const recent = new Map();
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg' };
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));}
function allowedOrigin(origin){if(!origin)return true;try{const u=new URL(origin);return u.protocol==='http:'&&(u.hostname==='127.0.0.1'||u.hostname==='localhost')&&Number(u.port||80)===PORT;}catch{return false;}}
function limited(ip){const now=Date.now(),times=(recent.get(ip)||[]).filter(t=>now-t<60000);if(times.length>=5)return true;times.push(now);recent.set(ip,times);return false;}
async function handleOrder(req,res){
 if(req.method!=='POST')return json(res,405,{ok:false});
 if(!allowedOrigin(req.headers.origin))return json(res,403,{ok:false});
 if(limited(req.socket.remoteAddress||'local'))return json(res,429,{ok:false});
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4000){json(res,413,{ok:false});req.destroy();return;}}
 let body;try{body=JSON.parse(raw);}catch{return json(res,400,{ok:false});}
 const text=typeof body.text==='string'?body.text.trim():'';if(text.length<40||text.length>1800)return json(res,400,{ok:false});
 if(!token||!chatId)return json(res,503,{ok:false,error:'telegram_not_configured'});
 try{const reply=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text}),signal:AbortSignal.timeout(10000)});const data=await reply.json().catch(()=>null);if(!reply.ok||!data||!data.ok)return json(res,502,{ok:false});return json(res,200,{ok:true});}catch{return json(res,502,{ok:false});}
}
async function serve(req,res,pathname){
 if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{ok:false});
 let decoded;try{decoded=decodeURIComponent(pathname);}catch{return json(res,400,{ok:false});}
 let file=path.resolve(ROOT,'.'+decoded);if(file!==ROOT&&!file.startsWith(ROOT+path.sep))return json(res,403,{ok:false});
 const rel=path.relative(ROOT,file);if(rel.split(path.sep).some(part=>part.startsWith('.'))||['server.js','package.json'].includes(path.basename(file)))return json(res,404,{ok:false});
 try{if((await fs.promises.stat(file)).isDirectory())file=path.join(file,'index.html');const st=await fs.promises.stat(file);if(!st.isFile())return json(res,404,{ok:false});res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'});if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);}catch{return json(res,404,{ok:false});}
}
http.createServer(async(req,res)=>{let u;try{u=new URL(req.url,'http://localhost');}catch{return json(res,400,{ok:false});}if(u.pathname==='/api/order')return handleOrder(req,res);return serve(req,res,u.pathname);}).listen(PORT,HOST,()=>console.log('Sustav Pro: http://'+HOST+':'+PORT));
