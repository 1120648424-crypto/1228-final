import path from 'node:path';
import {createReadStream} from 'node:fs';
import {stat,realpath} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';

const types={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.bin':'application/octet-stream',
  '.mp4':'video/mp4','.webm':'video/webm','.mp3':'audio/mpeg','.wav':'audio/wav','.png':'image/png','.jpg':'image/jpeg',
  '.svg':'image/svg+xml','.ico':'image/x-icon','.webp':'image/webp','.json':'application/json','.txt':'text/plain; charset=utf-8',
  '.woff2':'font/woff2','.webmanifest':'application/manifest+json'
};

export function byteRange(header,size){
  if(!header)return null;
  const m=/^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if(!m||(!m[1]&&!m[2])||size<1)return false;
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;
  if(start>end||start>=size||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return false;
  return {start,end};
}

export function staticServer(root){
  const base=realpath(root);
  return async(req,res,url)=>{
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405,{'Allow':'GET, HEAD'}).end();
    try{
      const filename=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
      if(filename.includes('\\')||filename.split('/').some(part=>part.startsWith('.')))throw Error();
      const dir=await base, target=path.resolve(dir,'.'+filename);
      if(!target.startsWith(dir+path.sep))throw Error();
      const file=await realpath(target);
      if(!file.startsWith(dir+path.sep))throw Error();
      const info=await stat(file);
      const ext=path.extname(file).toLowerCase();
      if(!info.isFile()||!Object.hasOwn(types,ext))throw Error();
      const tag='"'+info.size.toString(16)+'-'+Math.trunc(info.mtimeMs).toString(16)+'"';
      const h={'Content-Type':types[ext],'Accept-Ranges':'bytes','ETag':tag,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'};
      if(req.headers['if-none-match']===tag)return res.writeHead(304,h).end();
      const range=byteRange(!req.headers['if-range']||req.headers['if-range']===tag?req.headers.range:null,info.size);
      if(range===false)return res.writeHead(416,{...h,'Content-Range':'bytes */'+info.size}).end();
      if(range)h['Content-Range']='bytes '+range.start+'-'+range.end+'/'+info.size;
      h['Content-Length']=range?range.end-range.start+1:info.size;
      res.writeHead(range?206:200,h);
      if(req.method==='HEAD'||!info.size)return res.end();
      await pipeline(createReadStream(file,range||{}),res);
    }catch{
      if(!res.headersSent)res.writeHead(404).end();
      else if(!res.destroyed)res.destroy();
    }
  };
}

