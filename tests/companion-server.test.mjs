import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {vault} from '../deepseek.mjs';
import {handleCompanion} from '../companion-server.mjs';

test('only local same-origin clients can submit private chat, with bounded JSON',async t=>{
  // This exercises the real HTTP boundary without consulting a personal
  // keychain, contacting a model or relying on a service at a fixed port.
  t.mock.method(vault,'read',async()=>null);
  const localFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(url,options)=>{
    if(String(url).startsWith('http://127.0.0.1:18187/v1/'))return Promise.resolve(Response.json({data:[]}));
    if(!String(url).startsWith('http://127.0.0.1:'))throw new Error('Unexpected network request');
    return localFetch(url,options);
  });
  const server=createServer(handleCompanion);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const info=await (await fetch(url)).json();
  assert.equal(typeof info.available,'boolean');
  async function post(body,headers={}){
    const response=await fetch(url,{method:'POST',body,headers:{'Content-Type':'application/json',...headers}});
    return response.status;
  }
  assert.equal(await post('{}',{Origin:'https://other.example'}),403);
  assert.equal(await post('{}',{'Content-Type':'text/plain'}),415);
  assert.equal(await post('bad json'),400);
  assert.equal(await post('x'.repeat(8193)),413);
  assert.equal(await post('{"context":"","messages":[]}'),400);
});
