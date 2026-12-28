import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {staticServer,byteRange} from '../static-media.mjs';

test('single byte ranges support probes, suffixes and open ends',()=>{
  assert.deepEqual(byteRange('bytes=0-1',40),{start:0,end:1});
  assert.deepEqual(byteRange('bytes=7-',40),{start:7,end:39});
  assert.deepEqual(byteRange('bytes=-3',40),{start:37,end:39});
  assert.deepEqual(byteRange('bytes=-90',40),{start:0,end:39});
  assert.deepEqual(byteRange('bytes=6-80',40),{start:6,end:39});
  for(const value of ['bytes=-0','bytes=','bytes=-','bytes=9-1','bytes=40-','bytes=0-1,3-4','units=0-1'])assert.equal(byteRange(value,40),false);
  assert.equal(byteRange('bytes=0-',0),false);
  assert.equal(byteRange(null,12),null);
});
test('the actual movie serves the exact requested bytes and supports revalidation',async t=>{
  const base=new URL('../dist/',import.meta.url);
  const serve=staticServer(fileURLToPath(base));
  const s=createServer((req,res)=>serve(req,res,new URL(req.url,'http://localhost')));
  s.listen(0,'127.0.0.1');
  await once(s,'listening');
  t.after(()=>s.close());
  const url='http://127.0.0.1:'+s.address().port;
  const file=url+'/assets/arena.mp4';
  const movie=await readFile(new URL('assets/arena.mp4',base));
  const head=await fetch(file,{method:'HEAD'});
  assert.equal(head.headers.get('Content-Type'),'video/mp4');
  assert.equal(head.headers.get('Accept-Ranges'),'bytes');
  assert.equal(+head.headers.get('Content-Length'),movie.length);
  assert.equal((await head.arrayBuffer()).byteLength,0);
  const tag=head.headers.get('ETag');
  assert.equal((await fetch(file,{headers:{'If-None-Match':tag}})).status,304);
  for(const range of ['0-1','10872-54206','-47',(movie.length-8)+'-']){
    const header='bytes='+range;
    const {start,end}=byteRange(header,movie.length);
    const res=await fetch(file,{headers:{Range:header,'If-Range':tag}});
    assert.equal(res.status,206);
    assert.equal(res.headers.get('Content-Range'),'bytes '+start+'-'+end+'/'+movie.length);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),movie.subarray(start,end+1));
  }
  const err=await fetch(file,{headers:{Range:'bytes='+movie.length+'-'}});
  assert.equal(err.status,416);assert.equal(err.headers.get('Content-Range'),'bytes */'+movie.length);
  assert.equal((await fetch(url+'/missing.mp4')).status,404);
  assert.equal((await fetch(url+'/index.html',{method:'POST'})).status,405);
});
