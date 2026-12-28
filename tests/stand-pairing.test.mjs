// Test the read-only launcher / invitation bridge using a loopback server.
// The address in a simulated announcement is data only and is never opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {once} from 'node:events';
process.env.STAND_LOCAL='1';
process.env.STAND_MANAGED='1';
process.env.STAND_ENABLE_AI='0';
const {server}=await import('../server.mjs');
const host='127.0.0.1';
const card='http://192.168.225.38:4288/';
test('only a confirmed launcher announcement can supply a LAN invitation to a local page',async t=>{
  server.listen({host,port:0});
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  const {port}=server.address(),origin='http://'+host+':'+port;
  function check(headers={},method='GET'){
    return new Promise((resolve,reject)=>{
      const req=request({method,host,port,path:'/arena-mode',headers,agent:false},r=>{
        let body='';
        r.on('data',data=>body+=data);
        r.on('error',reject);
        r.on('end',()=>{
          assert.equal(body,'shared');
          assert.equal(r.headers['cache-control'],'no-store');
          resolve([r.headers['x-stand-invite'],r.headers['x-stand-share-url']]);
        });
      });
      req.once('error',reject);req.end();
    });
  }
  const marker={'x-stand-pairing':'1'};
  const none=[undefined,undefined];
  server.emit('stand-sharing',card);
  assert.deepEqual(await check(marker),none);
  for(const mode of ['mac','terminal']){
    server.emit('stand-share-mode',mode);
    assert.deepEqual(await check(marker),[mode,undefined]);
    server.emit('stand-sharing',card);
    assert.deepEqual(await check(marker),[mode,card]);
    assert.deepEqual(await check({...marker,origin,'sec-fetch-site':'same-origin'}),[mode,card]);
    assert.deepEqual(await check(),none);
    assert.deepEqual(await check(marker,'POST'),none);
    assert.deepEqual(await check({...marker,origin:'null'}),none);
    assert.deepEqual(await check({...marker,'sec-fetch-site':'cross-site'}),none);
    assert.deepEqual(await check({...marker,host:'localhost.invalid:'+port}),none);
    server.emit('stand-sharing',null);
    assert.deepEqual(await check(marker),[mode,undefined]);
  }
  for(const invalid of ['http://127.0.0.1:4289/','http://0.0.0.0:4289/','http://example.invalid:4289/',
                       'https://10.0.0.3:4289/',card+'index.html',card+'#other','http://10.0.0.1:80/','bad']){
    server.emit('stand-sharing',card);
    server.emit('stand-sharing',invalid);
    assert.deepEqual(await check(marker),['terminal',undefined]);
  }
  server.emit('stand-share-mode','disabled');
  assert.deepEqual(await check(marker),none);
});
