import assert from 'node:assert/strict';
import test from 'node:test';
import {sameNetwork,validHost,wifiAddress,wirelessName} from '../tools/stand-mac/network.mjs';

const record={family:'IPv4',address:'192.168.16.42',netmask:'255.255.255.0',internal:false};
const pick=fields=>wifiAddress({en0:[{...record,...fields}]},['en0']);

test('Wi-Fi sharing only considers an explicitly selected physical adapter and a private IPv4',()=>{
  assert.equal(wirelessName('en0'),true);
  for(const name of ['*','lo0','en0\n','utun2','pdp_ip0','awdl0','bridge100'])assert.equal(wirelessName(name),false);
  assert.equal(wifiAddress({en0:[record]},[]),null);
  assert.equal(wifiAddress({en0:[record]},['en1']),null);
  assert.equal(wifiAddress({utun1:[record]},['utun1']),null);
  assert.equal(wifiAddress({en0:[record]},['en0','bad']),null);
  for(const address of ['127.0.0.1','0.0.0.0','169.254.0.3','172.15.6.3','172.32.6.4','203.0.113.23',
      '192.168.1.0','192.168.1.255','::1','::ffff:192.168.0.1','bad'])assert.equal(pick({address}),null);
  for(const address of ['192.168.7.1','172.16.0.1','172.31.255.1','10.0.2.10'])
    assert.equal(pick({address}).address,address);
  for(const invalid of [{family:'IPv6'},{internal:true},{netmask:'255.255.255.254'},
      {netmask:'255.0.255.0'},{netmask:'0.0.0.0'}])assert.equal(pick(invalid),null);
});

test('a shared listener accepts its own host, port and subnet only',()=>{
  const network=pick({});
  assert.equal(sameNetwork(network,'192.168.16.95'),true);
  assert.equal(sameNetwork(network,'192.168.17.95'),false);
  assert.equal(sameNetwork(network,'10.0.0.8'),false);
  assert.equal(sameNetwork(network,'127.0.0.1'),false);
  assert.equal(sameNetwork(network,'::1'),false);
  const host=network.address+':58319';
  const verify=headers=>validHost({headers},network.address,58319);
  assert.ok(verify({host}));
  assert.ok(verify({host,origin:'http://'+host}));
  for(const headers of [{host:'127.0.0.1:58319'},{host:'localhost'},{host:network.address},
      {host,origin:'null'},{host,origin:'https://'+host},{host,origin:'http://'+host+'.test'}])
    assert.equal(verify(headers),false);
});
