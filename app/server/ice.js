'use strict';

var crypto = require('crypto');

var DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302'];
var DEFAULT_TTL_SECONDS = 3600;

function cleanUrlList(value, fallback) {
  if (!Array.isArray(value)) return fallback ? fallback.slice() : [];
  var list = [];
  for (var i = 0; i < value.length && list.length < 12; i++) {
    if (typeof value[i] !== 'string') continue;
    var url = value[i].trim();
    if (url.length > 0 && url.length <= 256) list.push(url);
  }
  return list;
}

function toPositiveInt(value, fallback) {
  var n = parseInt(value, 10);
  if (!isFinite(n) || n <= 0) return fallback;
  return n;
}

// Short-lived coturn REST API credentials (use-auth-secret / static-auth-secret):
// username = <expiry-unix-seconds>:comsit, credential = base64(HMAC-SHA1(secret, username)).
function buildIceConfig(config, nowMs) {
  var source = config || {};
  var stunUrls = cleanUrlList(source.stunUrls, DEFAULT_STUN_URLS);
  var turnUrls = cleanUrlList(source.turnUrls, []);
  var ttlSeconds = toPositiveInt(source.turnTtl, DEFAULT_TTL_SECONDS);
  if (ttlSeconds < 60) ttlSeconds = 60;
  if (ttlSeconds > 86400) ttlSeconds = 86400;

  var servers = [];
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }

  if (turnUrls.length > 0) {
    var turn = { urls: turnUrls };
    var secret = typeof source.turnSecret === 'string' ? source.turnSecret : '';
    var staticUsername = typeof source.turnUsername === 'string' ? source.turnUsername : '';
    var staticCredential = typeof source.turnCredential === 'string' ? source.turnCredential : '';
    if (secret.length > 0) {
      var nowSeconds = Math.floor((typeof nowMs === 'number' ? nowMs : Date.now()) / 1000);
      var username = String(nowSeconds + ttlSeconds) + ':comsit';
      turn.username = username;
      turn.credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    } else if (staticUsername.length > 0 && staticCredential.length > 0) {
      turn.username = staticUsername;
      turn.credential = staticCredential;
    }
    servers.push(turn);
  }

  if (servers.length === 0) {
    servers.push({ urls: DEFAULT_STUN_URLS.slice() });
  }

  return {
    iceServers: servers,
    ttl: ttlSeconds
  };
}

module.exports = {
  DEFAULT_STUN_URLS: DEFAULT_STUN_URLS,
  DEFAULT_TTL_SECONDS: DEFAULT_TTL_SECONDS,
  buildIceConfig: buildIceConfig
};
