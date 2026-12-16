'use strict';

function toInt(value, fallback, min, max) {
  var n = parseInt(value, 10);
  if (!isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function parseUrlList(value) {
  if (typeof value !== 'string') return null;
  var parts = value.split(',');
  var list = [];
  for (var i = 0; i < parts.length && list.length < 12; i++) {
    var item = parts[i].trim();
    if (item.length > 0 && item.length <= 256) list.push(item);
  }
  return list;
}

function loadConfig(env) {
  var source = env || {};
  var stunUrls = parseUrlList(source.STUN_URLS);
  var turnUrls = parseUrlList(source.TURN_URLS);
  return {
    host: typeof source.HOST === 'string' && source.HOST.length > 0 ? source.HOST : '127.0.0.1',
    port: toInt(source.PORT, 3000, 0, 65535),
    heartbeatMs: toInt(source.HEARTBEAT_MS, 15000, 1000, 120000),
    maxRooms: toInt(source.MAX_ROOMS, 500, 1, 100000),
    maxConnections: toInt(source.MAX_CONNECTIONS, 2000, 1, 100000),
    maxConnectionsPerIp: toInt(source.MAX_CONNECTIONS_PER_IP, 20, 1, 10000),
    maxRoomsPerIp: toInt(source.MAX_ROOMS_PER_IP, 5, 1, 1000),
    maxGuests: toInt(source.MAX_GUESTS, 10, 1, 10),
    logLevel: typeof source.LOG_LEVEL === 'string' ? source.LOG_LEVEL : 'info',
    stunUrls: stunUrls !== null ? stunUrls : ['stun:stun.l.google.com:19302'],
    turnUrls: turnUrls !== null ? turnUrls : [],
    turnSecret: typeof source.TURN_SECRET === 'string' ? source.TURN_SECRET : '',
    turnUsername: typeof source.TURN_USERNAME === 'string' ? source.TURN_USERNAME : '',
    turnCredential: typeof source.TURN_CREDENTIAL === 'string' ? source.TURN_CREDENTIAL : '',
    turnTtl: toInt(source.TURN_TTL, 3600, 60, 86400)
  };
}

module.exports = {
  loadConfig: loadConfig,
  parseUrlList: parseUrlList
};
