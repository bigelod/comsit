'use strict';

var http = require('http');
var path = require('path');
var crypto = require('crypto');
var express = require('express');
var WebSocket = require('ws');

var C = require('../shared/constants');
var V = require('../shared/validation');
var P = require('../shared/protocol');
var RoomStore = require('./rooms').RoomStore;
var loadConfig = require('./config').loadConfig;
var createLogger = require('./log').createLogger;
var buildIceConfig = require('./ice').buildIceConfig;

function makePeerId() {
  return 'p_' + crypto.randomBytes(8).toString('hex');
}

function peerShape(peer) {
  if (!peer) return null;
  return {
    id: peer.id,
    name: peer.baseName,
    displayName: peer.displayName,
    mode: peer.mode,
    seat: peer.seat,
    avatar: null
  };
}

function createApp(options) {
  var opts = options || {};
  var config = opts.config || loadConfig(process.env);
  var log = opts.log || createLogger({ level: config.logLevel, silent: !!opts.silent });
  var store = new RoomStore({ maxRooms: config.maxRooms, maxGuests: config.maxGuests });
  var stats = { connections: 0 };
  var ipConnections = new Map();
  var ipRooms = new Map();
  var maxConnectionsPerIp = typeof config.maxConnectionsPerIp === 'number' ? config.maxConnectionsPerIp : 20;
  var maxRoomsPerIp = typeof config.maxRoomsPerIp === 'number' ? config.maxRoomsPerIp : 5;
  var closed = false;

  function clientIp(req) {
    try {
      var headers = req && req.headers ? req.headers : {};
      var xff = headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.length > 0) {
        var parts = xff.split(',');
        var last = parts[parts.length - 1].trim();
        if (last.length > 0 && last.length <= 64) return last;
      }
      var remote = req && req.socket ? req.socket.remoteAddress : '';
      if (typeof remote === 'string' && remote.length > 0) {
        if (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') return null;
        return remote.slice(0, 64);
      }
    } catch (err) {
      return null;
    }
    return null;
  }

  function freshIceServers() {
    return buildIceConfig(config).iceServers;
  }

  function incrementMap(map, key) {
    if (!key) return;
    map.set(key, (map.get(key) || 0) + 1);
  }

  function decrementMap(map, key) {
    if (!key) return;
    var next = (map.get(key) || 0) - 1;
    if (next <= 0) map.delete(key);
    else map.set(key, next);
  }

  var app = express();
  app.disable('x-powered-by');
  app.use(function (req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
      "media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; " +
      "form-action 'none'; frame-ancestors 'none'"
    );
    next();
  });

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));
  app.use('/shared', express.static(path.join(__dirname, '..', 'shared'), { index: false }));

  function health(req, res) {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      rooms: store.count(),
      connections: stats.connections
    });
  }
  app.get('/health', health);
  app.get('/healthz', health);
  app.use(function (req, res) {
    res.status(404).type('text/plain').send('Not found');
  });

  var server = http.createServer(app);
  var wss = new WebSocket.Server({
    server: server,
    path: '/ws',
    maxPayload: C.MAX_PAYLOAD_BYTES,
    perMessageDeflate: false
  });

  function sendType(ws, type, data, id) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(P.encode(type, data, id));
    } catch (err) {
      log.error('send_error', { error: err });
    }
  }

  function sendError(ws, code, id) {
    sendType(ws, C.SERVER_MESSAGE.ERROR, { code: code, message: code }, id);
  }

  function closeSoon(ws, code, reason) {
    if (!ws) return;
    setTimeout(function () {
      try { ws.close(code, reason); } catch (err) { /* already closed */ }
    }, 10);
  }

  function joinedPayload(room, self) {
    var peers = [];
    room.guests.forEach(function (guest) {
      if (guest.id !== self.id) peers.push(peerShape(guest));
    });
    return {
      self: peerShape(self),
      host: peerShape(room.host),
      peers: peers,
      seat: self.seat,
      iceServers: freshIceServers()
    };
  }

  function notifyGuestJoined(room, guest) {
    if (!room.host) return;
    sendType(room.host.ws, C.SERVER_MESSAGE.GUEST_JOINED, {
      peer: peerShape(guest),
      iceServers: freshIceServers()
    });
  }

  function removeGuest(room, peer, reason) {
    if (!store.removeGuest(room, peer)) return;
    if (peer.ws) {
      peer.ws.peer = null;
      peer.ws.roomKey = null;
    }
    sendType(room.host && room.host.ws, C.SERVER_MESSAGE.GUEST_LEFT, {
      id: peer.id,
      reason: reason
    });
    log.info('room_guest_leave', { rooms: store.count(), reason: reason });
  }

  function closeRoom(room, reason) {
    if (!room) return;
    var guests = [];
    room.guests.forEach(function (guest) { guests.push(guest); });
    decrementMap(ipRooms, room.hostIp);
    room.hostIp = null;
    store.deleteRoom(room);

    if (room.host && room.host.ws) {
      room.host.ws.peer = null;
      room.host.ws.roomKey = null;
    }

    for (var i = 0; i < guests.length; i++) {
      var guest = guests[i];
      if (!guest.ws) continue;
      guest.ws.peer = null;
      guest.ws.roomKey = null;
      sendType(guest.ws, C.SERVER_MESSAGE.ROOM_CLOSED, { reason: reason });
      closeSoon(guest.ws, C.CLOSE_CODE.ROOM_CLOSED, reason);
    }

    log.info('room_close', { rooms: store.count(), reason: reason });
  }

  function rejectHidden(ws, id) {
    sendError(ws, C.ERROR.HIDDEN, id);
    closeSoon(ws, C.CLOSE_CODE.HIDDEN, 'hidden');
  }

  function onHello(ws, msg) {
    if (ws.helloDone) {
      sendError(ws, C.ERROR.BAD_FIELDS, msg.id);
      return;
    }
    ws.helloDone = true;
    ws.hello = msg.data;
    sendType(ws, C.SERVER_MESSAGE.WELCOME, {
      selfId: ws.peerId,
      protocol: C.PROTOCOL_VERSION
    }, msg.id);
  }

  function onJoin(ws, msg) {
    if (ws.peer) {
      sendError(ws, C.ERROR.BAD_FIELDS, msg.id);
      return;
    }

    var data = msg.data;
    var key = V.roomKey(data.room, data.code);
    var result = store.join({
      key: key,
      id: ws.peerId,
      ws: ws,
      name: data.name,
      mode: data.mode,
      hello: ws.hello
    });

    if (result.status === 'no-room') {
      sendType(ws, C.SERVER_MESSAGE.NO_ROOM, {}, msg.id);
      return;
    }
    if (result.status === 'hidden') {
      rejectHidden(ws, msg.id);
      return;
    }
    if (result.status === 'full') {
      sendError(ws, C.ERROR.ROOM_FULL, msg.id);
      return;
    }

    ws.peer = result.peer;
    sendType(ws, C.SERVER_MESSAGE.JOINED, joinedPayload(result.room, result.peer), msg.id);
    notifyGuestJoined(result.room, result.peer);
    log.info('room_join', { rooms: store.count(), connections: stats.connections });
  }

  function onCreate(ws, msg) {
    if (ws.peer) {
      sendError(ws, C.ERROR.BAD_FIELDS, msg.id);
      return;
    }

    var data = msg.data;
    var key = V.roomKey(data.room, data.code);
    var peerOptions = {
      key: key,
      id: ws.peerId,
      ws: ws,
      name: data.name,
      mode: data.mode,
      hello: ws.hello
    };

    if (!store.get(key) && ws.ip && (ipRooms.get(ws.ip) || 0) >= maxRoomsPerIp) {
      sendError(ws, C.ERROR.RATE_LIMITED, msg.id);
      return;
    }

    var result = store.create(peerOptions);
    if (result.status === 'room-limit') {
      sendError(ws, C.ERROR.RATE_LIMITED, msg.id);
      return;
    }
    if (result.status === 'created') {
      ws.peer = result.peer;
      result.room.hostIp = ws.ip || null;
      incrementMap(ipRooms, ws.ip);
      sendType(ws, C.SERVER_MESSAGE.CREATED, {
        self: peerShape(result.peer),
        room: { key: key },
        iceServers: freshIceServers()
      }, msg.id);
      log.info('room_create', { rooms: store.count() });
      return;
    }

    // The key already exists: the create race was lost. Join as a guest.
    var joined = store.join(peerOptions);
    if (joined.status === 'hidden') {
      rejectHidden(ws, msg.id);
      return;
    }
    if (joined.status === 'full') {
      sendError(ws, C.ERROR.ROOM_FULL, msg.id);
      return;
    }
    if (joined.status !== 'joined') {
      sendError(ws, C.ERROR.INTERNAL, msg.id);
      return;
    }

    ws.peer = joined.peer;
    sendType(ws, C.SERVER_MESSAGE.BECAME_GUEST, joinedPayload(joined.room, joined.peer), msg.id);
    notifyGuestJoined(joined.room, joined.peer);
    log.info('room_became_guest', { rooms: store.count() });
  }

  function canSignal(from, to) {
    if (!from || !to || from.id === to.id) return false;
    if (from.role === 'host' && to.role === 'guest') return true;
    if (from.role === 'guest' && to.role === 'host') return true;
    return false;
  }

  function onSignal(ws, msg) {
    var peer = ws.peer;
    if (!peer) {
      sendError(ws, C.ERROR.NOT_AUTHORIZED, msg.id);
      return;
    }
    var room = store.getRoomForPeer(peer);
    if (!room) {
      sendError(ws, C.ERROR.PEER_NOT_FOUND, msg.id);
      return;
    }
    var target = room.findPeer(msg.data.to);
    if (!target) {
      sendError(ws, C.ERROR.PEER_NOT_FOUND, msg.id);
      return;
    }
    if (!canSignal(peer, target)) {
      sendError(ws, C.ERROR.NOT_AUTHORIZED, msg.id);
      return;
    }
    sendType(target.ws, C.SERVER_MESSAGE.SIGNAL, {
      from: peer.id,
      payload: msg.data.payload
    });
  }

  function onHide(ws, msg) {
    var peer = ws.peer;
    if (!peer) {
      sendError(ws, C.ERROR.NOT_HOST, msg.id);
      return;
    }
    var result = store.hide(peer, msg.data.target);
    if (result.status === 'not-host') {
      sendError(ws, C.ERROR.NOT_HOST, msg.id);
      return;
    }
    if (result.status === 'not-found') {
      sendError(ws, C.ERROR.PEER_NOT_FOUND, msg.id);
      return;
    }

    var target = result.target;
    var notice = { id: target.id, name: target.displayName };

    // Detach first so the target's close handler is a no-op.
    if (target.ws) {
      target.ws.peer = null;
      target.ws.roomKey = null;
      sendType(target.ws, C.SERVER_MESSAGE.HIDDEN, { reason: 'host' });
      closeSoon(target.ws, C.CLOSE_CODE.HIDDEN, 'hidden');
    }

    sendType(result.room.host && result.room.host.ws, C.SERVER_MESSAGE.PEER_HIDDEN, notice);
    result.room.guests.forEach(function (guest) {
      sendType(guest.ws, C.SERVER_MESSAGE.PEER_HIDDEN, notice);
    });
    log.info('room_hide', { rooms: store.count() });
  }

  function onLeave(ws, msg) {
    var peer = ws.peer;
    if (!peer) return;
    var room = store.getRoomForPeer(peer);
    if (!room) {
      ws.peer = null;
      ws.roomKey = null;
      return;
    }

    if (peer.role === 'host') {
      var closeReason = msg.data.reason === C.REASON.HOST_FAILED
        ? C.ROOM_CLOSE.HOST_FAILED
        : C.ROOM_CLOSE.HOST_LEFT;
      closeRoom(room, closeReason);
    } else {
      removeGuest(room, peer, C.REASON.LEFT);
    }
  }

  function handleMessage(ws, raw) {
    var parsed = P.parse(raw, C.MAX_PAYLOAD_BYTES);
    if (!parsed.ok) {
      sendError(ws, parsed.code);
      if (parsed.code === C.ERROR.PROTOCOL_MISMATCH) {
        closeSoon(ws, C.CLOSE_CODE.PROTOCOL, 'protocol');
      }
      return;
    }

    var msg = parsed.msg;
    if (msg.type === C.MESSAGE.HELLO) {
      onHello(ws, msg);
      return;
    }
    if (!ws.helloDone) {
      sendError(ws, C.ERROR.PROTOCOL_MISMATCH, msg.id);
      return;
    }

    switch (msg.type) {
      case C.MESSAGE.JOIN:
        onJoin(ws, msg);
        break;
      case C.MESSAGE.CREATE:
        onCreate(ws, msg);
        break;
      case C.MESSAGE.SIGNAL:
        onSignal(ws, msg);
        break;
      case C.MESSAGE.HIDE:
        onHide(ws, msg);
        break;
      case C.MESSAGE.LEAVE:
        onLeave(ws, msg);
        break;
      default:
        sendError(ws, C.ERROR.BAD_FIELDS, msg.id);
    }
  }

  wss.on('connection', function (ws, req) {
    if (stats.connections >= config.maxConnections) {
      sendType(ws, C.SERVER_MESSAGE.ERROR, {
        code: C.ERROR.RATE_LIMITED,
        message: C.ERROR.RATE_LIMITED
      });
      closeSoon(ws, C.CLOSE_CODE.TOO_BIG, 'connection limit');
      return;
    }

    ws.ip = clientIp(req);
    if (ws.ip && maxConnectionsPerIp > 0 && (ipConnections.get(ws.ip) || 0) >= maxConnectionsPerIp) {
      sendType(ws, C.SERVER_MESSAGE.ERROR, {
        code: C.ERROR.RATE_LIMITED,
        message: C.ERROR.RATE_LIMITED
      });
      closeSoon(ws, C.CLOSE_CODE.RATE_LIMITED, 'connection limit');
      return;
    }

    stats.connections += 1;
    ws.counted = true;
    ws.ipCounted = !!ws.ip;
    incrementMap(ipConnections, ws.ip);
    ws.isAlive = true;
    ws.helloDone = false;
    ws.hello = null;
    ws.peer = null;
    ws.roomKey = null;
    ws.peerId = makePeerId();

    log.info('connection_open', { connections: stats.connections });

    ws.on('pong', function () {
      ws.isAlive = true;
    });

    ws.on('message', function (raw) {
      try {
        handleMessage(ws, raw);
      } catch (err) {
        log.error('message_error', { error: err });
        sendError(ws, C.ERROR.INTERNAL);
      }
    });

    ws.on('close', function () {
      if (ws.counted) {
        stats.connections -= 1;
        ws.counted = false;
      }
      if (ws.ipCounted) {
        decrementMap(ipConnections, ws.ip);
        ws.ipCounted = false;
      }

      var peer = ws.peer;
      if (peer) {
        var room = store.getRoomForPeer(peer);
        if (room) {
          if (peer.role === 'host') closeRoom(room, C.ROOM_CLOSE.HOST_DROPPED);
          else removeGuest(room, peer, C.REASON.DROPPED);
        }
      }
      log.info('connection_close', { connections: stats.connections });
    });

    ws.on('error', function (err) {
      log.warn('socket_error', { error: err });
    });
  });

  var heartbeat = setInterval(function () {
    wss.clients.forEach(function (ws) {
      if (ws.isAlive === false) {
        log.warn('heartbeat_timeout', { count: 1 });
        ws.terminate();
        return;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch (err) { ws.terminate(); }
    });
  }, config.heartbeatMs);
  if (heartbeat.unref) heartbeat.unref();

  function listen(port, host, callback) {
    var p = typeof port === 'number' ? port : config.port;
    var h = typeof host === 'string' ? host : config.host;
    return server.listen(p, h, callback);
  }

  function close(callback) {
    if (closed) {
      if (typeof callback === 'function') callback();
      return;
    }
    closed = true;
    clearInterval(heartbeat);

    var rooms = [];
    store.rooms.forEach(function (room) { rooms.push(room); });
    for (var i = 0; i < rooms.length; i++) {
      closeRoom(rooms[i], C.ROOM_CLOSE.SERVER_SHUTDOWN);
    }

    wss.clients.forEach(function (ws) {
      closeSoon(ws, C.CLOSE_CODE.SHUTDOWN, 'server-shutdown');
    });

    var force = setTimeout(function () {
      wss.clients.forEach(function (ws) {
        try { ws.terminate(); } catch (err) { /* already closed */ }
      });
    }, 50);
    if (force.unref) force.unref();

    wss.close(function () {
      if (!server.listening) {
        if (typeof callback === 'function') callback();
        return;
      }
      server.close(function () {
        if (typeof callback === 'function') callback();
      });
    });
  }

  return {
    app: app,
    server: server,
    wss: wss,
    store: store,
    stats: stats,
    log: log,
    config: config,
    listen: listen,
    close: close
  };
}

module.exports = {
  createApp: createApp
};
