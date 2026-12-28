import assert from 'node:assert/strict';
import test from 'node:test';
import {livePlatform, normalizeLiveRoom, parseRoomEntry, validPublicSource} from '../dist/room-entry.mjs';

test('normalizes room numbers and official links to the same room', () => {
  for (const [platform, host, id] of [
    ['huya', 'www.huya.com', '660000'],
    ['bili', 'live.bilibili.com', '6'],
    ['douyin', 'live.douyin.com', 'channel_123'],
    ['douyu', 'www.douyu.com', '9999'],
  ]) {
    assert.equal(livePlatform(`https://${host}/${id}?from=share`),platform);
    assert.equal(normalizeLiveRoom(platform, `  ${id}  `), id);
    assert.equal(normalizeLiveRoom(platform, `https://${host}/${id}/?from=share`), id);
  }
});

test('rejects empty, oversized and mismatched live sources before connecting', () => {
  for (const input of ['', 'bad room', 'x'.repeat(65), 'https://www.huya.com/', 'https://www.huya.com/123/456', 'https://evil.test/123', 'http://www.huya.com/123', 'https://live.bilibili.com/123']) {
    assert.equal(normalizeLiveRoom('huya', input), null, input);
  }
  assert.equal(normalizeLiveRoom('unknown', '123'), null);
});

test('restores invitation, theme and capacity while validating URL parameters', () => {
  assert.deepEqual(parseRoomEntry({mode:'guest',room:' abc123 ',theme:'football',capacity:'16'}),
    {mode:'guest',room:'ABC123',theme:'football',capacity:16});
  assert.equal(parseRoomEntry({mode:'guest',room:'bad room'}), null);
  assert.equal(parseRoomEntry({mode:'public',platform:'invalid',roomId:'123'}), null);
  assert.equal(parseRoomEntry({mode:'admin',room:'ABC123'}), null);
  const entry=parseRoomEntry({mode:'public',platform:'huya',roomId:'https://www.huya.com/660000',theme:'invalid',capacity:500});
  assert.deepEqual(entry,{mode:'public',platform:'huya',roomId:'660000',theme:'esports',capacity:6});
});

test('only complete official links can override a platform selection', () => {
  for(const value of ['1234','https://www.huya.com.example.com/123','https://user@live.bilibili.com/1',
    'https://live.douyin.com:8443/1','https://www.douyu.com/','http://www.huya.com/123']){
    assert.equal(livePlatform(value),null,value);
  }
});

test('public and hosted channels use the same canonical ID, preserving video ID case', () => {
  for (const [platform, input, roomId] of [
    ['youtube', ' Ab-Cd_12EFg ', 'Ab-Cd_12EFg'],
    ['bvideo', ' BV1Ab411c7gE ', 'BV1Ab411c7gE'],
    ['twitch', ' Stand_01 ', 'stand_01'],
    ['twitch', 'A'.repeat(32), 'a'.repeat(32)],
  ]) {
    assert.equal(normalizeLiveRoom(platform, input), roomId);
    assert.equal(normalizeLiveRoom(platform, roomId), roomId);
    for (const mode of ['public', 'host']) {
      const entry = parseRoomEntry({mode, platform, roomId:input, room:' abc123 ', theme:'football',
        capacity:'16', url:'https://example.invalid/', signature:'ignore', password:'ignore'});
      assert.deepEqual(entry, {mode, platform, roomId, theme:'football', capacity:16,
        ...(mode === 'host' ? {room:'ABC123'} : {})});
    }
    assert.deepEqual(parseRoomEntry({mode:'guest', room:'ABC123', platform, roomId:input}),
      {mode:'guest', room:'ABC123', theme:'esports', capacity:6});
  }
});

test('channel room IDs reject raw links, credentials, query strings and invalid characters', () => {
  for (const [platform, id, url, invalid] of [
    ['youtube', 'Ab-Cd_12EFg', 'https://www.youtube.com/watch?v=Ab-Cd_12EFg',
      ['https://youtu.be/Ab-Cd_12EFg', 'a'.repeat(10), 'a'.repeat(12), 'ab.cd_12EFg']],
    ['bvideo', 'BV1Ab411c7gE', 'https://www.bilibili.com/video/BV1Ab411c7gE/',
      ['bv1Ab411c7gE', 'BV1Ab411c7g', 'BV1Ab411c7gEE', 'BV1Ab411c7g_']],
    ['twitch', 'stand_01', 'https://www.twitch.tv/stand_01',
      ['a'.repeat(33), 'stand-tv', 'channel/other', 'stand.tv']],
  ]) {
    // Player URL detection is separate from the legacy room-link detector.
    assert.equal(livePlatform(url), null);
    assert.equal(livePlatform(id), null);
    for (const input of [url, '', ' ', null, undefined, 12345, [id], id+'?sig=x', id+'#t=3',
      id+'&key=x', id+'%3Fx', 'name:pass@'+id, 'https://name:pass@example.invalid/'+id, ...invalid]) {
      assert.equal(normalizeLiveRoom(platform, input), null);
      for (const mode of ['public', 'host']) {
        assert.equal(parseRoomEntry({mode, platform, roomId:input, room:'ABC123'}), null);
      }
    }
  }
  assert.equal(normalizeLiveRoom('video', 'https://media.invalid/demo.m3u8'), null);
  assert.equal(normalizeLiveRoom('constructor', '123'), null);
  assert.equal(normalizeLiveRoom(['twitch'], 'stand_01'), null);
});

test('the local lobby is a named waiting screen, never a URL or a file marker', () => {
  assert.equal(normalizeLiveRoom('stand', ' lobby '), 'lobby');
  for (const mode of ['host', 'public']) {
    const entry = parseRoomEntry({mode, room:'ABCD', platform:'stand', roomId:'lobby'});
    assert.equal(entry.roomId, 'lobby');
    assert.equal(entry.platform, 'stand');
  }
  for (const value of ['LOBBY', 'lobby?url=x', 'https://stand/lobby', 'local-10-1000', ['lobby']]) {
    assert.equal(normalizeLiveRoom('stand', value), null);
  }
  assert.equal(livePlatform('https://stand/lobby'), null);
});

test('explicit public channels require an exact canonical source matching the room scope', () => {
  for (const [platform, id, other] of [
    ['stand', 'lobby', 'arena'],
    ['stand', 'arena', 'lobby'],
    ['youtube', 'Ab-Cd_12EFg', 'ab-Cd_12EFg'],
    ['bvideo', 'BV1Ab411c7gE', 'BV1ab411c7gE'],
    ['twitch', 'stand_01', 'stand_02'],
  ]) {
    const scope = 'public:' + platform + ':' + id;
    assert.equal(validPublicSource(scope, platform, id), true);
    assert.equal(validPublicSource('private:ABCD', platform, id), true);
    assert.equal(validPublicSource(scope, platform, other), false);
    assert.equal(validPublicSource(scope, 'huya', '123'), false);
    assert.equal(validPublicSource('public:huya:123', platform, id), false);
    assert.equal(validPublicSource(scope + ':extra', platform, id), false);
    assert.equal(validPublicSource(scope, platform, null), false);
    assert.equal(validPublicSource(scope, undefined, id), false);
    assert.equal(validPublicSource(scope), scope === 'public:stand:arena');
    for (const value of [' ' + id, id + '?signed=x', 'https://media.invalid/' + id, [id]]) {
      assert.equal(validPublicSource(scope, platform, value), false);
      assert.equal(validPublicSource('private:ABCD', platform, value), false);
    }
  }
  assert.equal(validPublicSource('public:twitch:Stand_01', 'twitch', 'Stand_01'), false);
  assert.equal(validPublicSource('public:youtube', null, null), false);
  assert.equal(validPublicSource('public:stand:local-10-1000', 'stand', 'local-10-1000'), false);
  assert.equal(validPublicSource('public:stand:local-10-1000', null, null), false);
  assert.equal(validPublicSource('private:ABCD', 'stand', 'local-10-1000'), false);
  assert.equal(validPublicSource('private:ABCD', 'video', 'https://media.invalid/test.mp4'), false);
});

test('legacy replay joins, ordinary rooms, guest entries and quick matches stay available', () => {
  for (const scope of ['public:stand:arena', 'public:huya:660000', 'default', 'private:ABCD', 'quick:cage']) {
    assert.equal(validPublicSource(scope), true);
    assert.equal(validPublicSource(scope, null, null), true);
    assert.equal(validPublicSource(scope, undefined, ''), true);
  }
  assert.equal(validPublicSource('public:huya:660000', 'huya', '660000'), true);
  assert.equal(validPublicSource('private:ABCD', 'bili', '6'), true);
});
