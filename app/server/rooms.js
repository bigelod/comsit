'use strict';

var C = require('../shared/constants');
var V = require('../shared/validation');

function Room(key, host) {
  this.key = key;
  this.host = host;
  this.guests = new Map();
  this.hiddenNames = new Set();
  this.createdAt = Date.now();
}

Room.prototype.peers = function () {
  var list = this.host ? [this.host] : [];
  this.guests.forEach(function (guest) { list.push(guest); });
  return list;
};

Room.prototype.displayNames = function () {
  return this.peers().map(function (peer) { return peer.displayName; });
};

Room.prototype.usedSeats = function () {
  return this.peers().map(function (peer) { return peer.seat; });
};

Room.prototype.findPeer = function (id) {
  if (this.host && this.host.id === id) return this.host;
  return this.guests.get(id) || null;
};

function makePeer(options, role) {
  return {
    id: options.id,
    ws: options.ws,
    roomKey: options.key,
    role: role,
    baseName: V.trimString(options.name),
    displayName: '',
    mode: V.normalizeMode(options.mode),
    seat: 0,
    hello: options.hello || null,
    state: 'connected',
    joinedAt: Date.now()
  };
}

function RoomStore(options) {
  var opts = options || {};
  this.rooms = new Map();
  this.maxRooms = opts.maxRooms || 500;
  this.maxGuests = opts.maxGuests || C.MAX_GUESTS;
}

RoomStore.prototype.count = function () {
  return this.rooms.size;
};

RoomStore.prototype.get = function (key) {
  return this.rooms.get(key) || null;
};

RoomStore.prototype.getRoomForPeer = function (peer) {
  if (!peer || !peer.roomKey) return null;
  return this.rooms.get(peer.roomKey) || null;
};

// Atomic by construction: the caller processes messages one at a time.
RoomStore.prototype.create = function (options) {
  var existing = this.rooms.get(options.key);
  if (existing) return { status: 'exists', room: existing };
  if (this.rooms.size >= this.maxRooms) return { status: 'room-limit' };

  var room = new Room(options.key, null);
  var peer = makePeer(options, 'host');
  peer.displayName = V.displayNameFor(peer.baseName, []);
  peer.seat = C.SEAT.HOST;
  room.host = peer;
  this.rooms.set(room.key, room);
  return { status: 'created', room: room, peer: peer };
};

RoomStore.prototype.join = function (options) {
  var room = this.rooms.get(options.key);
  if (!room) return { status: 'no-room' };
  if (room.hiddenNames.has(V.normalizeName(options.name))) return { status: 'hidden' };
  if (room.guests.size >= this.maxGuests) return { status: 'full' };

  var peer = makePeer(options, 'guest');
  peer.displayName = V.displayNameFor(peer.baseName, room.displayNames());
  peer.seat = V.nextSeat(room.usedSeats());
  room.guests.set(peer.id, peer);
  return { status: 'joined', room: room, peer: peer };
};

RoomStore.prototype.removeGuest = function (room, peer) {
  if (!room || !room.guests.has(peer.id)) return false;
  room.guests.delete(peer.id);
  peer.state = 'closed';
  return true;
};

RoomStore.prototype.hide = function (hostPeer, targetId) {
  var room = this.getRoomForPeer(hostPeer);
  if (!room) return { status: 'not-found' };
  if (!room.host || room.host.id !== hostPeer.id) return { status: 'not-host' };
  var target = room.guests.get(targetId);
  if (!target) return { status: 'not-found' };

  room.guests.delete(targetId);
  room.hiddenNames.add(V.normalizeName(target.baseName));
  target.state = 'closed';
  return { status: 'hidden', room: room, target: target };
};

RoomStore.prototype.deleteRoom = function (room) {
  if (!room) return false;
  this.rooms.delete(room.key);
  if (room.host) room.host.state = 'closed';
  room.guests.forEach(function (guest) { guest.state = 'closed'; });
  return true;
};

RoomStore.prototype.clear = function () {
  this.rooms.clear();
};

module.exports = {
  Room: Room,
  RoomStore: RoomStore
};
