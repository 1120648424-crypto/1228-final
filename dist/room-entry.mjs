import {VENUE_THEMES, DEFAULT_THEME} from './venue-themes.mjs';
import {ROOM_CAPACITIES} from './venue-layout.mjs';

const platformHosts = {
  cctv: 'tv.cctv.com',
  huya: 'www.huya.com',
  bili: 'live.bilibili.com',
  douyin: 'live.douyin.com',
  douyu: 'www.douyu.com',
};

// The player extracts these IDs from official links. Room URLs and scopes
// accept only the identifier, never the original URL or its query string.
const channelIds = {
  youtube: /^[A-Za-z0-9_-]{11}$/,
  twitch: /^[A-Za-z0-9_]{1,32}$/,
  bvideo: /^BV[A-Za-z0-9]{10}$/,
};

// A local film is selected independently on each device. This marker is only
// a size/duration check, never a file name, path, content hash or launch URL.
export function localFilmId(bytes, seconds) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 2 ** 40 ||
      !Number.isFinite(seconds) || seconds <= 0 || seconds > 7 * 24 * 3600) return null;
  const millis = Math.round(seconds * 1000);
  return millis ? 'local-' + bytes + '-' + millis : null;
}

export function localFilmInfo(roomId) {
  if (typeof roomId !== 'string') return null;
  const match = /^local-([1-9]\d{0,12})-([1-9]\d{0,8})$/.exec(roomId);
  if (!match) return null;
  const bytes = Number(match[1]), duration = Number(match[2]) / 1000;
  return localFilmId(bytes, duration) === roomId ? {bytes, duration} : null;
}

// Only switch platforms for a complete, recognized official link.
export function livePlatform(value) {
  try {
    const url = new URL(value);
    const platform = Object.keys(platformHosts).find(key => platformHosts[key] === url.hostname);
    return platform && normalizeLiveRoom(platform, value) ? platform : null;
  } catch { return null; }
}

export function normalizeLiveRoom(platform, value) {
  if (typeof platform !== 'string') return null;
  if (Object.hasOwn(channelIds, platform)) {
    if (typeof value !== 'string') return null;
    const id = value.trim();
    if (!channelIds[platform].test(id)) return null;
    return platform === 'twitch' ? id.toLowerCase() : id;
  }
  if (platform === 'stand') {
    const id = typeof value === 'string' ? value.trim() : null;
    return id === 'arena' || id === 'lobby' ? id : null;
  }
  if (!Object.hasOwn(platformHosts, platform)) return null;
  let roomId = String(value ?? '').trim();
  if (!/^[\w-]{1,64}$/.test(roomId)) {
    try {
      const url = new URL(roomId);
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname !== platformHosts[platform]) return null;
      const parts = url.pathname.split('/').filter(Boolean);
      if(platform==='cctv'&&parts[0]==='live')parts.shift();
      if (parts.length !== 1) return null;
      roomId = parts[0];
    } catch { return null; }
  }
  if(platform==='cctv')return ['cctv5','cctv5plus'].includes(roomId)?roomId:null;
  return /^[\w-]{1,64}$/.test(roomId) ? roomId : null;
}

// Only for joining a room. Local file markers are reserved for a later
// command from the host and must never become a public room identifier.
export function validPublicSource(scope, platform, roomId) {
  if (typeof scope !== 'string') return false;
  const isPublic = scope.startsWith('public:');
  const scopedPlatform = isPublic ? scope.split(':', 2)[1] : '';
  const protectedScope = scopedPlatform === 'stand' || Object.hasOwn(channelIds, scopedPlatform);
  if ((platform == null || platform === '') && (roomId == null || roomId === '')) {
    // Older clients joined the built-in replay by scope alone.
    return !protectedScope || scope === 'public:stand:arena';
  }
  if (typeof roomId !== 'string' || !roomId || normalizeLiveRoom(platform, roomId) !== roomId) return false;
  if (protectedScope || (isPublic && (platform === 'stand' || Object.hasOwn(channelIds, platform)))) {
    return scope === 'public:' + platform + ':' + roomId;
  }
  return true;
}

export function parseRoomEntry(value) {
  if (!value || !['host', 'guest', 'public'].includes(value.mode)) return null;
  const entry = {mode: value.mode};
  if (entry.mode !== 'public') {
    entry.room = String(value.room ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,16}$/.test(entry.room)) return null;
  }
  if (entry.mode !== 'guest') {
    entry.platform = value.platform;
    entry.roomId = normalizeLiveRoom(entry.platform, value.roomId);
    if (!entry.roomId) return null;
  }
  entry.theme = Object.hasOwn(VENUE_THEMES, value.theme) ? value.theme : DEFAULT_THEME;
  entry.capacity = ROOM_CAPACITIES.includes(Number(value.capacity)) ? Number(value.capacity) : ROOM_CAPACITIES[0];
  return entry;
}
