import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,stat} from 'node:fs/promises';
const root=path.dirname(fileURLToPath(import.meta.url));
const vendor=path.resolve(root,'../../frontend/node_modules/three');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.glb':'model/gltf-binary','.json':'application/json','.png':'image/png','.blend':'application/octet-stream','.zip':'application/zip'};
const server=http.createServer(async(req,res)=>{try{if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}const route=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const isVendor=route.startsWith('/vendor/');const base=isVendor?vendor:root;const rel=isVendor?route.slice(8):route==='/'?'viewer.html':route.slice(1);if(!isVendor&&!/^(viewer\.html$|exports\/|sources\/|renders\/|packages\/)/.test(rel)){res.writeHead(404).end();return;}const file=path.resolve(base,rel),within=path.relative(base,file);if(within.startsWith('..')||path.isAbsolute(within)){res.writeHead(403).end();return;}const info=await stat(file);if(!info.isFile()){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:await readFile(file));}catch{res.writeHead(404).end('Not found');}});
server.listen(Number(process.env.PORT||4190),'127.0.0.1',()=>console.log('Vehicle preview: http://127.0.0.1:'+server.address().port));
