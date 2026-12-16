(function () {
  'use strict';

  var C = window.Comsit.constants;
  var V = window.Comsit.validation;
  var P = window.Comsit.protocol;
  var Q = window.Comsit.quality;
  var copy = window.Comsit.copy;
  var UI = window.ComsitUI;
  var Media = window.ComsitMedia;
  var Audio = window.ComsitAudio;
  var Avatar = window.Comsit.avatar;
  var LocalStore = window.Comsit.localStore;

  var PROTOCOL_CODES = {};
  PROTOCOL_CODES[C.ERROR.BAD_FIELDS] = true;
  PROTOCOL_CODES[C.ERROR.HIDDEN] = true;
  PROTOCOL_CODES[C.ERROR.ROOM_FULL] = true;
  PROTOCOL_CODES[C.ERROR.NOT_HOST] = true;
  PROTOCOL_CODES[C.ERROR.NOT_AUTHORIZED] = true;
  PROTOCOL_CODES[C.ERROR.PEER_NOT_FOUND] = true;
  PROTOCOL_CODES[C.ERROR.PROTOCOL_MISMATCH] = true;
  PROTOCOL_CODES[C.ERROR.RATE_LIMITED] = true;
  PROTOCOL_CODES[C.ERROR.INTERNAL] = true;
  PROTOCOL_CODES.TIMEOUT = true;
  PROTOCOL_CODES.NETWORK = true;

  var QUALITY_CYCLE = ['360', '480', '720', 'auto'];
  var QUALITY_DEFAULT = '480';

  var state = {
    ws: null,
    connectPromise: null,
    connectResolve: null,
    selfId: null,
    selfPeer: null,
    hostPeer: null,
    avatar: null,
    rememberPrefs: true,
    peers: {},
    role: null,
    active: false,
    leaving: true,
    baseStatus: '',
    videoIssue: false,
    stream: null,
    track: null,
    trackEndedHandler: null,
    captureMode: null,
    cameraFacing: 'user',
    switchingCamera: false,
    privacyMode: false,
    hostPaused: false,
    confirmAction: null,
    hostMicStream: null,
    hostMicTrack: null,
    hostMicReady: false,
    hostMicMuted: false,
    micStream: null,
    micTrack: null,
    micReady: false,
    micMuted: false,
    speaking: {},
    audio: null,
    blackStream: null,
    blackTrack: null,
    blackTimer: null,
    pcs: {},
    iceServers: null,
    rosterSeq: 0,
    qualitySetting: QUALITY_DEFAULT,
    autoCeiling: 480,
    autoBadSince: 0,
    autoGoodSince: 0,
    autoLastChange: 0,
    autoTimer: null,
    autoBusy: false
  };

  var pending = Object.create(null);
  var idCounter = 0;

  function nextId() {
    idCounter += 1;
    return 'c-' + Date.now().toString(36) + '-' + idCounter.toString(36);
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function finiteNumber(value, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return typeof fallback === 'number' ? fallback : 0;
    return n;
  }

  function clamp01(value) {
    var n = Number(value);
    if (!isFinite(n)) return 0;
    if (n < 0) return 0;
    if (n > 1) return 1;
    return n;
  }

  function settlePending(id, ok, value) {
    var entry = pending[id];
    if (!entry) return;
    delete pending[id];
    clearTimeout(entry.timer);
    if (ok) entry.resolve(value);
    else entry.reject(value);
  }

  function rejectPending(code) {
    var ids = Object.keys(pending);
    for (var i = 0; i < ids.length; i++) {
      settlePending(ids[i], false, { code: code });
    }
  }

  function request(type, data, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!state.ws || state.ws.readyState !== 1) {
        reject({ code: 'NETWORK' });
        return;
      }
      var id = nextId();
      var timer = setTimeout(function () {
        settlePending(id, false, { code: 'TIMEOUT' });
      }, typeof timeoutMs === 'number' ? timeoutMs : 10000);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      try {
        state.ws.send(P.encode(type, data, id));
      } catch (err) {
        settlePending(id, false, { code: 'NETWORK' });
      }
    });
  }

  function sendFire(type, data) {
    if (!state.ws || state.ws.readyState !== 1) return false;
    try {
      state.ws.send(P.encode(type, data, nextId()));
      return true;
    } catch (err) {
      return false;
    }
  }

  function openSocket() {
    if (state.ws && state.ws.readyState === 1 && state.selfId) return Promise.resolve();
    if (state.connectPromise) return state.connectPromise;

    state.leaving = false;
    var promise = new Promise(function (resolve, reject) {
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws;
      try {
        ws = new WebSocket(proto + location.host + '/ws');
      } catch (err) {
        reject({ code: 'NETWORK' });
        return;
      }
      state.ws = ws;

      var settled = false;
      var timer = setTimeout(function () {
        finish({ code: 'TIMEOUT' });
      }, 8000);

      function finish(err, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        state.connectResolve = null;
        if (err) {
          if (state.ws === ws) {
            state.ws = null;
            state.selfId = null;
          }
          try {
            ws.close();
          } catch (e) {
            /* already closed */
          }
          reject(err);
        } else {
          resolve(value);
        }
      }

      state.connectResolve = function (data) {
        state.selfId = data.selfId;
        finish(null, true);
      };

      ws.onopen = function () {
        var capabilities = {
          displayMedia: Media.supportsDisplayCapture(),
          webxr: !!(navigator && navigator.xr),
          gamepad: typeof navigator.getGamepads === 'function'
        };
        try {
          ws.send(P.encode(C.MESSAGE.HELLO, {
            clientVersion: '0.2.0',
            mode: '2d',
            capabilities: capabilities
          }, nextId()));
        } catch (err) {
          finish({ code: 'NETWORK' });
        }
      };

      ws.onmessage = function (event) {
        handleRaw(event.data);
      };

      ws.onerror = function () {
        if (!state.active) finish({ code: 'NETWORK' });
      };

      ws.onclose = function () {
        var wasCurrent = state.ws === ws;
        if (wasCurrent) {
          state.ws = null;
          state.selfId = null;
        }
        finish({ code: 'NETWORK' });
        if (wasCurrent) {
          rejectPending('NETWORK');
          onSocketClose();
        }
      };
    });

    state.connectPromise = promise.then(function (value) {
      state.connectPromise = null;
      return value;
    }, function (err) {
      state.connectPromise = null;
      throw err;
    });
    return state.connectPromise;
  }

  function ensureSocket() {
    return openSocket().then(function () {
      return undefined;
    });
  }

  function applyIceServersFromReply(data) {
    if (data && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
      state.iceServers = data.iceServers;
    }
  }

  function closeSocket() {
    var ws = state.ws;
    state.ws = null;
    state.selfId = null;
    state.connectResolve = null;
    if (!ws) return;
    try {
      ws.onclose = null;
      ws.close();
    } catch (err) {
      /* already closed */
    }
  }

  function onSocketClose() {
    if (state.leaving) return;
    if (!state.active) return;
    resetToTitle(copy.connectionLost);
  }

  function handleRaw(raw) {
    var parsed = P.parseServer(raw, C.MAX_PAYLOAD_BYTES);
    if (!parsed.ok) {
      if (parsed.code === C.ERROR.PROTOCOL_MISMATCH) {
        state.leaving = true;
        resetToTitle(copy.protocolMismatch);
      }
      return;
    }
    if (parsed.unknown) return;

    var msg = parsed.msg;

    if (msg.type === C.SERVER_MESSAGE.WELCOME) {
      state.selfId = msg.data.selfId;
      if (state.connectResolve) state.connectResolve(msg.data);
      return;
    }

    if (msg.type === C.SERVER_MESSAGE.ERROR && msg.id && pending[msg.id]) {
      settlePending(msg.id, false, { code: msg.data.code });
      return;
    }

    if (msg.id && pending[msg.id]) {
      settlePending(msg.id, true, { type: msg.type, data: msg.data });
      return;
    }

    switch (msg.type) {
      case C.SERVER_MESSAGE.JOINED:
        enterGuest(msg.data, false);
        break;
      case C.SERVER_MESSAGE.CREATED:
        break;
      case C.SERVER_MESSAGE.BECAME_GUEST:
        if (state.leaving) break;
        enterGuest(msg.data, true);
        break;
      case C.SERVER_MESSAGE.GUEST_JOINED:
        applyIceServersFromReply(msg.data);
        addPeer(msg.data.peer);
        renderRoster();
        broadcastRoster();
        break;
      case C.SERVER_MESSAGE.GUEST_LEFT:
        removePeer(msg.data.id);
        closePeerConnection(msg.data.id);
        renderRoster();
        broadcastRoster();
        break;
      case C.SERVER_MESSAGE.PEER_HIDDEN:
        removePeer(msg.data.id);
        closePeerConnection(msg.data.id);
        renderRoster();
        broadcastRoster();
        flashRoomStatus(copy.hiddenNotice + (msg.data.name || ''), 2400);
        break;
      case C.SERVER_MESSAGE.HIDDEN:
        state.leaving = true;
        resetToTitle(copy.hidden);
        break;
      case C.SERVER_MESSAGE.ROOM_CLOSED:
        state.leaving = true;
        resetToTitle(copy.roomClosed);
        break;
      case C.SERVER_MESSAGE.SIGNAL:
        onSignalMessage(msg.data);
        break;
      case C.SERVER_MESSAGE.ERROR:
        handleServerError(msg.data && msg.data.code);
        break;
      default:
        break;
    }
  }

  function handleServerError(code) {
    if (code === C.ERROR.PROTOCOL_MISMATCH) {
      state.leaving = true;
      resetToTitle(copy.protocolMismatch);
      return;
    }
    if (code === C.ERROR.RATE_LIMITED) {
      UI.setFormError(copy.rateLimited);
      return;
    }
    if (code === C.ERROR.HIDDEN) {
      state.leaving = true;
      resetToTitle(copy.hidden);
      return;
    }
    if (code === C.ERROR.NOT_HOST || code === C.ERROR.NOT_AUTHORIZED || code === C.ERROR.PEER_NOT_FOUND) {
      return;
    }
    if (state.active) UI.setFormError(copy.internal);
  }

  function errorCopy(code) {
    switch (code) {
      case C.ERROR.BAD_FIELDS:
        return copy.badFields;
      case C.ERROR.HIDDEN:
        return copy.hidden;
      case C.ERROR.ROOM_FULL:
        return copy.roomFull;
      case C.ERROR.PROTOCOL_MISMATCH:
        return copy.protocolMismatch;
      case C.ERROR.RATE_LIMITED:
        return copy.rateLimited;
      case 'TIMEOUT':
      case 'NETWORK':
        return copy.connectionLost;
      default:
        return copy.internal;
    }
  }

  function handleError(err) {
    var code = err && err.code;
    if (code === C.ERROR.HIDDEN) {
      state.leaving = true;
      resetToTitle(copy.hidden);
      return;
    }
    UI.setFormError(errorCopy(code));
    if (!state.active) UI.setStatus('');
  }

  function isCaptureError(err) {
    var code = err && err.code;
    return !code || !PROTOCOL_CODES[code];
  }

  function readValidated() {
    var fields = UI.readFields();
    var name = V.trimString(fields.name);
    var room = V.trimString(fields.room);
    var code = V.trimString(fields.code);
    var invalid = [];
    if (!name) invalid.push('name');
    if (!room) invalid.push('room');
    if (!code) invalid.push('code');
    var anyBlank = invalid.length > 0;
    if (!V.isValidField(name) && invalid.indexOf('name') < 0) invalid.push('name');
    if (!V.isValidField(room) && invalid.indexOf('room') < 0) invalid.push('room');
    if (!V.isValidField(code) && invalid.indexOf('code') < 0) invalid.push('code');

    UI.clearInvalid();
    if (invalid.length > 0) {
      UI.markInvalid(invalid);
      UI.setFormError(anyBlank ? copy.fillFields : copy.badFields);
      UI.focusFirstInvalid();
      return null;
    }
    UI.setFormError('');
    saveNameLocally(name);
    return { name: name, room: room, code: code, mode: '2d' };
  }

  function saveNameLocally(name) {
    if (!LocalStore || !state.rememberPrefs) return;
    var trimmed = V.trimString(name);
    if (V.isValidField(trimmed)) LocalStore.saveName(trimmed);
  }

  function onNameChange(value) {
    saveNameLocally(value);
  }

  function onAvatarChange(avatar) {
    if (Avatar) state.avatar = Avatar.sanitize(avatar);
    if (state.rememberPrefs && LocalStore) LocalStore.saveAvatar(state.avatar);
  }

  function onRememberChange(remember) {
    state.rememberPrefs = !!remember;
    if (!LocalStore) return;
    if (state.rememberPrefs) {
      var fields = UI.readFields();
      var name = V.isValidField(V.trimString(fields.name)) ? V.trimString(fields.name) : '';
      LocalStore.save({ remember: true, name: name, avatar: state.avatar });
    } else {
      LocalStore.save({ remember: false });
    }
  }

  function restoreLocalPrefs() {
    var prefs = LocalStore ? LocalStore.load() : { name: '', avatar: Avatar ? Avatar.defaults() : null, remember: true };
    state.rememberPrefs = prefs.remember !== false;
    state.avatar = prefs.avatar || (Avatar ? Avatar.defaults() : null);
    if (prefs.name) UI.setNameValue(prefs.name);
    UI.setRememberChecked(state.rememberPrefs);
    UI.initAvatar(state.avatar, onAvatarChange);
  }

  function onJoin() {
    if (state.active) return;
    var fields = readValidated();
    if (!fields) return;

    UI.showHostTest(false);
    UI.showHostAudioWarning(false);
    UI.showHostAudioStatus(false);
    UI.setBusy(true);
    UI.setStatus(copy.joining);

    ensureSocket().then(function () {
      return request(C.MESSAGE.JOIN, fields);
    }).then(function (reply) {
      if (reply.type === C.SERVER_MESSAGE.NO_ROOM) {
        var canTryHost = Media.supportsHosting();
        UI.setStatus(canTryHost ? copy.noRoom : copy.noRoomCannotHost);
        UI.showHostTest(canTryHost);
        return;
      }
      if (reply.type === C.SERVER_MESSAGE.JOINED) {
        enterGuest(reply.data, false);
        return;
      }
      throw { code: C.ERROR.INTERNAL };
    }).catch(function (err) {
      handleError(err);
    }).then(function () {
      UI.setBusy(false);
    });
  }

  function onTestHost(force) {
    if (state.active) return;
    var fields = readValidated();
    if (!fields) return;

    if (force !== true && Media.captureMode() === 'screen' && !Media.supportsDisplayAudio()) {
      UI.showHostTest(false);
      UI.showHostAudioWarning(true);
      UI.setStatus(copy.noRoom);
      return;
    }

    var session = null;
    UI.showHostTest(false);
    UI.showHostAudioWarning(false);
    UI.setBusy(true);
    UI.setFormError('');
    UI.setStatus(Media.captureMode() === 'camera' ? copy.testingCamera : copy.testing);

    Media.selfCheck().then(function (checked) {
      session = checked;
      UI.setStatus(copy.startingRoom);
      return ensureSocket();
    }).then(function () {
      return request(C.MESSAGE.CREATE, fields);
    }).then(function (reply) {
      if (reply.type === C.SERVER_MESSAGE.CREATED) {
        adoptHost(session, reply.data);
        session = null;
        return;
      }
      if (reply.type === C.SERVER_MESSAGE.BECAME_GUEST) {
        Media.stopStream(session.stream);
        session = null;
        enterGuest(reply.data, true);
        return;
      }
      throw { code: C.ERROR.INTERNAL };
    }).catch(function (err) {
      if (session) {
        Media.stopStream(session.stream);
        session = null;
      }
      if (isCaptureError(err)) {
        UI.setStatus(copy.cannotHost);
        UI.showHostTest(Media.supportsHosting());
      } else {
        handleError(err);
      }
    }).then(function () {
      UI.setBusy(false);
    });
  }

  function qualityCopy(setting) {
    if (setting === 'auto') return copy.qualityAuto;
    if (setting === '360') return copy.quality360;
    if (setting === '720') return copy.quality720;
    return copy.quality480;
  }

  function adoptHost(session, data) {
    closeAllPeers();
    applyIceServersFromReply(data);
    var isCamera = session.mode === 'camera';
    var hasContentAudio = !isCamera && session.stream &&
      typeof session.stream.getAudioTracks === 'function' &&
      session.stream.getAudioTracks().length > 0;
    state.stream = session.stream;
    state.track = session.track;
    state.captureMode = isCamera ? 'camera' : 'screen';
    state.cameraFacing = 'user';
    state.switchingCamera = false;
    attachTrackEndedHandler(state.track);

    state.role = 'host';
    state.active = true;
    state.selfId = data.self.id;
    state.selfPeer = data.self;
    state.hostPeer = data.self;
    state.peers = {};
    addPeer(data.self);
    if (state.peers[state.selfId] && Avatar) {
      state.peers[state.selfId].avatar = Avatar.sanitize(state.avatar);
    }
    state.leaving = false;
    state.videoIssue = false;
    state.qualitySetting = QUALITY_DEFAULT;
    state.autoCeiling = 480;
    state.autoBadSince = 0;
    state.autoGoodSince = 0;
    state.autoLastChange = 0;
    state.rosterSeq = 0;
    state.privacyMode = false;
    state.hostPaused = false;
    state.confirmAction = null;
    state.speaking = {};
    state.hostMicStream = null;
    state.hostMicTrack = null;
    state.hostMicReady = false;
    state.hostMicMuted = false;

    UI.showTitle();
    UI.showRoomScreen();
    UI.showHostArea(true);
    UI.showGuestArea(false);
    UI.showHostTest(false);
    UI.setFormError('');
    UI.setPreviewStream(session.stream);
    UI.setGuestVideoStream(null);
    UI.setGuestAudioStream(null);
    UI.setHostPaused(false);
    UI.hideConfirmDialog();
    UI.setQualityLabel(qualityCopy(state.qualitySetting));
    UI.showSwitchCamera(state.captureMode === 'camera');
    UI.setButtonText('privacy', copy.privacyOff);
    UI.showHostAudioWarning(false);
    var audioMissingCopy = copy.contentAudioMissing;
    if (Media.supportsDisplayAudio() && !Media.supportsSystemDisplayAudio()) {
      audioMissingCopy = copy.contentAudioMissingTabOnly;
    }
    UI.showHostAudioStatus(!isCamera && !hasContentAudio, audioMissingCopy);
    setRoomStatus(copy.hosting);
    renderRoster();
    startHostQualityLoop();
    setupHostAudio();
  }

  function attachTrackEndedHandler(track) {
    state.trackEndedHandler = function () {
      onHostTrackEnded();
    };
    try {
      track.addEventListener('ended', state.trackEndedHandler);
    } catch (err) {
      track.onended = state.trackEndedHandler;
    }
  }

  function enterGuest(data, becameGuest) {
    closeAllPeers();
    applyIceServersFromReply(data);
    state.role = 'guest';
    state.active = true;
    state.leaving = false;
    state.selfId = data.self.id;
    state.selfPeer = data.self;
    state.hostPeer = data.host || null;
    state.peers = {};
    addPeer(data.host);
    addPeer(data.self);
    if (state.peers[state.selfId] && Avatar) {
      state.peers[state.selfId].avatar = Avatar.sanitize(state.avatar);
    }
    var peers = Array.isArray(data.peers) ? data.peers : [];
    for (var i = 0; i < peers.length; i++) addPeer(peers[i]);
    state.rosterSeq = 0;
    state.videoIssue = false;
    state.privacyMode = false;
    state.hostPaused = false;
    state.confirmAction = null;
    state.speaking = {};
    state.micStream = null;
    state.micTrack = null;
    state.micReady = false;
    state.micMuted = false;
    state.qualitySetting = QUALITY_DEFAULT;
    state.autoCeiling = 480;
    state.autoBadSince = 0;
    state.autoGoodSince = 0;
    state.autoLastChange = 0;

    UI.showRoomScreen();
    UI.showHostArea(false);
    UI.showGuestArea(true);
    UI.showHostTest(false);
    UI.setFormError('');
    UI.setPreviewStream(null);
    UI.setGuestVideoStream(null);
    UI.setGuestAudioStream(null);
    UI.setHostPaused(false);
    UI.hideConfirmDialog();
    UI.showSwitchCamera(false);
    UI.setButtonText('guest-mic', copy.micOff);

    var who = data.self.displayName || data.self.name || '';
    setRoomStatus(becameGuest ? copy.becameGuest + who : copy.joinedAs + who);
    renderRoster();

    if (state.hostPeer && state.hostPeer.id) {
      bringUpGuestPeer(state.hostPeer.id);
      setupGuestMic();
    }
  }

  function addPeer(peer) {
    if (!peer || !peer.id) return;
    state.peers[peer.id] = {
      id: peer.id,
      name: typeof peer.name === 'string' ? peer.name.slice(0, 24) : '',
      displayName: typeof peer.displayName === 'string' ? peer.displayName.slice(0, 64) : '',
      mode: peer.mode === 'immersive' || peer.mode === 'vr' ? peer.mode : '2d',
      seat: typeof peer.seat === 'number' && isFinite(peer.seat) ? Math.max(0, Math.min(10, Math.round(peer.seat))) : 0,
      avatar: isObject(peer.avatar) ? (Avatar ? Avatar.sanitize(peer.avatar) : peer.avatar) : null
    };
  }

  function removePeer(id) {
    if (!id) return;
    delete state.peers[id];
    if (state.hostPeer && state.hostPeer.id === id) state.hostPeer = null;
  }

  function orderedPeers() {
    var list = [];
    var ids = Object.keys(state.peers);
    for (var i = 0; i < ids.length; i++) list.push(state.peers[ids[i]]);
    list.sort(function (a, b) {
      var seatA = typeof a.seat === 'number' ? a.seat : 99;
      var seatB = typeof b.seat === 'number' ? b.seat : 99;
      if (seatA !== seatB) return seatA - seatB;
      return (a.displayName || a.name || '').localeCompare(b.displayName || b.name || '');
    });
    return list;
  }

  function renderRoster() {
    UI.renderRoster(orderedPeers(), state.selfId, {
      canHide: state.role === 'host',
      onHide: onHidePeer,
      speaking: state.speaking
    });
  }

  function setRoomStatus(text) {
    state.baseStatus = text || '';
    UI.setRoomStatus(state.baseStatus);
  }

  function flashRoomStatus(text, durationMs) {
    UI.setRoomStatus(text);
    setTimeout(function () {
      if (state.active) UI.setRoomStatus(state.baseStatus);
    }, typeof durationMs === 'number' ? durationMs : 2000);
  }

  // ---------------------------------------------------------------------------
  // WebRTC peers (v0.2 / M1: one-to-one host video, pre-negotiated transceivers)
  // ---------------------------------------------------------------------------

  function createPeerConnection() {
    var servers = Array.isArray(state.iceServers) && state.iceServers.length > 0
      ? state.iceServers
      : C.ICE_SERVERS;
    return new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: 'all' });
  }

  function candidateToJson(candidate) {
    if (candidate && typeof candidate.toJSON === 'function') {
      try { return candidate.toJSON(); } catch (err) { /* fall through */ }
    }
    return {
      candidate: candidate && candidate.candidate,
      sdpMid: candidate && candidate.sdpMid,
      sdpMLineIndex: candidate && candidate.sdpMLineIndex,
      usernameFragment: candidate && candidate.usernameFragment
    };
  }

  function sendSignal(to, payload) {
    if (!to || !state.ws || state.ws.readyState !== 1) return false;
    try {
      state.ws.send(P.encode(C.MESSAGE.SIGNAL, { to: to, payload: payload }, nextId()));
      return true;
    } catch (err) {
      return false;
    }
  }

  function sendControl(entry, msg) {
    var channel = entry && entry.control;
    if (!channel || channel.readyState !== 'open') return false;
    try {
      channel.send(JSON.stringify(msg));
      return true;
    } catch (err) {
      return false;
    }
  }

  function setupControlChannel(entry, channel) {
    channel.onopen = function () {
      if (entry.role === 'host' && state.role === 'host') {
        sendRosterToEntry(entry);
        sendControl(entry, { t: 'privacy', on: state.privacyMode });
      } else if (entry.role === 'guest' && state.role === 'guest' && Avatar) {
        sendControl(entry, { t: 'avatar', avatar: Avatar.sanitize(state.avatar) });
      }
    };
    channel.onmessage = function (event) {
      if (typeof event.data !== 'string') return;
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      if (!isObject(msg)) return;
      if (entry.role === 'host' && msg.t === 'stats') {
        handleGuestStats(entry, msg);
        return;
      }
      if (entry.role === 'guest' && msg.t === 'roster') {
        applyRosterSnapshot(msg.peers);
        return;
      }
      if (entry.role === 'guest' && msg.t === 'speaking') {
        if (typeof msg.id !== 'string' || msg.id.length === 0) return;
        if (msg.speaking) state.speaking[msg.id] = true;
        else delete state.speaking[msg.id];
        UI.setSpeaking(msg.id, !!msg.speaking);
        return;
      }
      if (entry.role === 'guest' && msg.t === 'privacy') {
        state.hostPaused = !!msg.on;
        UI.setHostPaused(state.hostPaused);
        return;
      }
      if (entry.role === 'host' && msg.t === 'avatar' && Avatar) {
        var peer = state.peers[entry.id];
        if (peer) {
          peer.avatar = Avatar.sanitize(msg.avatar);
          renderRoster();
          broadcastRoster();
        }
        return;
      }
    };
    if (channel.readyState === 'open' && entry.role === 'host' && state.role === 'host') {
      sendRosterToEntry(entry);
      sendControl(entry, { t: 'privacy', on: state.privacyMode });
    } else if (channel.readyState === 'open' && entry.role === 'guest' && state.role === 'guest' && Avatar) {
      sendControl(entry, { t: 'avatar', avatar: Avatar.sanitize(state.avatar) });
    }
  }

  function setupStateChannel(entry, channel) {
    // Reserved for binary pose/state snapshots in v2. Kept open so the channel is negotiated now.
    channel.onmessage = function () { /* pose state not used in flat 2D v1 */ };
  }

  function sendRosterToEntry(entry) {
    if (!entry || entry.role !== 'host' || state.role !== 'host') return;
    var peers = orderedPeers();
    sendControl(entry, { t: 'roster', seq: state.rosterSeq++, peers: peers });
  }

  function broadcastRoster() {
    if (state.role !== 'host') return;
    var ids = Object.keys(state.pcs);
    for (var i = 0; i < ids.length; i++) {
      var entry = state.pcs[ids[i]];
      if (entry && entry.role === 'host') sendRosterToEntry(entry);
    }
  }

  function broadcastPrivacy() {
    if (state.role !== 'host') return;
    var ids = Object.keys(state.pcs);
    for (var i = 0; i < ids.length; i++) {
      var entry = state.pcs[ids[i]];
      if (entry && entry.role === 'host') {
        sendControl(entry, { t: 'privacy', on: state.privacyMode });
      }
    }
  }

  function normalizeRosterPeer(raw) {
    if (!isObject(raw)) return null;
    if (typeof raw.id !== 'string' || !C.PEER_ID_RE.test(raw.id)) return null;
    var name = typeof raw.name === 'string' ? raw.name.slice(0, C.MAX_NAME_LEN) : '';
    var displayName = typeof raw.displayName === 'string' ? raw.displayName.slice(0, 64) : name;
    var mode = raw.mode === 'immersive' || raw.mode === 'vr' ? raw.mode : '2d';
    var seat = typeof raw.seat === 'number' && isFinite(raw.seat) ? Math.max(0, Math.min(10, Math.round(raw.seat))) : 0;
    var avatar = null;
    if (isObject(raw.avatar)) avatar = Avatar ? Avatar.sanitize(raw.avatar) : raw.avatar;
    return { id: raw.id, name: name, displayName: displayName, mode: mode, seat: seat, avatar: avatar };
  }

  function applyRosterSnapshot(list) {
    if (state.role !== 'guest' || !Array.isArray(list)) return;
    var next = {};
    var limit = Math.min(list.length, C.MAX_GUESTS + 1);
    for (var i = 0; i < limit; i++) {
      var peer = normalizeRosterPeer(list[i]);
      if (peer) next[peer.id] = peer;
    }
    if (!next[state.selfId]) return;
    var prevHostId = state.hostPeer && state.hostPeer.id;
    state.peers = next;
    if (prevHostId && state.peers[prevHostId]) {
      state.hostPeer = state.peers[prevHostId];
    } else {
      var ids = Object.keys(state.peers);
      for (var j = 0; j < ids.length; j++) {
        if (state.peers[ids[j]].seat === 0) {
          state.hostPeer = state.peers[ids[j]];
          break;
        }
      }
    }
    renderRoster();
  }

  function attachCommonPcEvents(entry) {
    var pc = entry.pc;
    pc.onicecandidate = function (event) {
      if (!event || !event.candidate) return;
      var json = candidateToJson(event.candidate);
      if (!entry.readyToSignal) entry.outIceQueue.push(json);
      else sendSignal(entry.id, { kind: 'ice', candidate: json });
    };
    pc.onconnectionstatechange = function () {
      // Per-peer network trouble is not a casting failure and must not close the room.
      handlePeerConnectionState(entry, pc.connectionState);
    };
    pc.oniceconnectionstatechange = function () {
      if (pc.iceConnectionState === 'failed') {
        handlePeerConnectionState(entry, 'failed');
      } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        handlePeerConnectionState(entry, 'connected');
      }
    };
  }

  function handlePeerConnectionState(entry, connectionState) {
    if (!state.active || !entry) return;
    if (state.role !== 'guest' || !state.hostPeer || entry.id !== state.hostPeer.id) return;
    if (connectionState === 'connected') {
      if (state.videoIssue) {
        state.videoIssue = false;
        UI.setRoomStatus(state.baseStatus);
      }
      return;
    }
    if (connectionState === 'failed') {
      state.videoIssue = true;
      UI.setGuestVideoStream(null);
      UI.setRoomStatus(copy.videoFailed);
    }
  }

  function flushOutIce(entry) {
    entry.readyToSignal = true;
    var queue = entry.outIceQueue.splice(0, entry.outIceQueue.length);
    for (var i = 0; i < queue.length; i++) {
      sendSignal(entry.id, { kind: 'ice', candidate: queue[i] });
    }
  }

  function flushIncomingIce(entry) {
    var pc = entry.pc;
    var queue = entry.iceQueue.splice(0, entry.iceQueue.length);
    var chain = Promise.resolve();
    for (var i = 0; i < queue.length; i++) {
      (function (candidate) {
        chain = chain.then(function () {
          return pc.addIceCandidate(candidate).catch(function () { return null; });
        });
      }(queue[i]));
    }
    return chain;
  }

  function bringUpGuestPeer(hostId) {
    if (!hostId) return;
    if (state.pcs[hostId]) closePeerConnection(hostId);
    var pc;
    try {
      pc = createPeerConnection();
    } catch (err) {
      return;
    }
    var entry = {
      id: hostId,
      pc: pc,
      role: 'guest',
      queue: Promise.resolve(),
      remoteSet: false,
      iceQueue: [],
      outIceQueue: [],
      readyToSignal: false,
      control: null,
      stateDc: null,
      micSender: null,
      micPlaceholder: null,
      statsStarted: false,
      statsTimer: null,
      statsPrev: null
    };
    state.pcs[hostId] = entry;
    attachCommonPcEvents(entry);

    pc.ontrack = function (event) {
      if (!event || !event.track) return;
      if (event.track.kind === 'video') {
        var hasVideoStream = event.streams && event.streams[0] &&
          typeof event.streams[0].getVideoTracks === 'function' &&
          event.streams[0].getVideoTracks().length > 0;
        var stream = hasVideoStream ? event.streams[0] : new MediaStream([event.track]);
        if (state.active && state.role === 'guest' && state.pcs[hostId] === entry) {
          UI.setGuestVideoStream(stream);
          startGuestStats(entry);
        }
        event.track.onended = function () {
          if (state.active && state.role === 'guest' && state.pcs[hostId] === entry) {
            UI.setGuestVideoStream(null);
          }
        };
      } else if (event.track.kind === 'audio') {
        var hasAudioStream = event.streams && event.streams[0] &&
          typeof event.streams[0].getAudioTracks === 'function' &&
          event.streams[0].getAudioTracks().length > 0;
        var audioStream = hasAudioStream ? event.streams[0] : new MediaStream([event.track]);
        if (state.active && state.role === 'guest' && state.pcs[hostId] === entry) {
          UI.setGuestAudioStream(audioStream);
        }
        event.track.onended = function () {
          if (state.active && state.role === 'guest' && state.pcs[hostId] === entry) {
            UI.setGuestAudioStream(null);
          }
        };
      }
    };

    try {
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      var micTransceiver = null;
      var micPlaceholder = Audio ? Audio.makeDestination() : null;
      if (micPlaceholder && micPlaceholder.track) {
        micTransceiver = pc.addTransceiver(micPlaceholder.track, {
          direction: 'sendonly',
          streams: [micPlaceholder.stream]
        });
        entry.micPlaceholder = micPlaceholder;
      } else {
        micTransceiver = pc.addTransceiver('audio', { direction: 'sendonly' });
      }
      entry.micSender = micTransceiver.sender;
      var control = pc.createDataChannel('control', { ordered: true });
      entry.control = control;
      setupControlChannel(entry, control);
      var stateDc = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });
      entry.stateDc = stateDc;
      setupStateChannel(entry, stateDc);
    } catch (err) {
      closePeerConnection(hostId);
      return;
    }
    attachGuestMicToPeer();

    entry.queue = entry.queue.then(function () {
      if (state.pcs[hostId] !== entry) return null;
      return pc.createOffer().then(function (offer) {
        return pc.setLocalDescription(offer);
      }).then(function () {
        if (state.pcs[hostId] !== entry) return null;
        var sdp = pc.localDescription && pc.localDescription.sdp;
        if (typeof sdp !== 'string' || !sdp) return null;
        sendSignal(hostId, { kind: 'offer', sdp: sdp });
        flushOutIce(entry);
        return null;
      });
    }).catch(function () { return null; });
  }

  function createHostPeer(guestId) {
    var pc;
    try {
      pc = createPeerConnection();
    } catch (err) {
      return null;
    }
    var entry = {
      id: guestId,
      pc: pc,
      role: 'host',
      queue: Promise.resolve(),
      remoteSet: false,
      iceQueue: [],
      outIceQueue: [],
      readyToSignal: false,
      control: null,
      stateDc: null,
      videoSender: null,
      audioSender: null,
      micTransceiver: null,
      guestMicTrack: null,
      guestMicStream: null,
      targetHeight: Q.ceilingFor(state.qualitySetting, state.autoCeiling),
      down: false,
      stableSince: 0,
      frozenSince: 0,
      lastReport: null,
      lastReportAt: 0,
      appliedTarget: 0,
      applying: false,
      reapply: false
    };
    state.pcs[guestId] = entry;
    attachCommonPcEvents(entry);

    pc.ondatachannel = function (event) {
      var channel = event && event.channel;
      if (!channel) return;
      if (channel.label === 'control') {
        entry.control = channel;
        setupControlChannel(entry, channel);
      } else if (channel.label === 'state') {
        entry.stateDc = channel;
        setupStateChannel(entry, channel);
      }
    };

    pc.ontrack = function (event) {
      if (!event || !event.track) return;
      if (event.track.kind === 'audio') {
        entry.guestMicTrack = event.track;
        var hasStream = event.streams && event.streams[0] &&
          typeof event.streams[0].getAudioTracks === 'function' &&
          event.streams[0].getAudioTracks().length > 0;
        entry.guestMicStream = hasStream ? event.streams[0] : new MediaStream([event.track]);
        if (state.active && state.role === 'host' && state.pcs[guestId] === entry) {
          setupGuestMicAudio(entry);
        }
      }
    };
    return entry;
  }

  function onSignalMessage(data) {
    if (!data || !data.from || !data.payload) return;
    var from = data.from;
    var payload = data.payload;

    if (state.role === 'host') {
      if (from === state.selfId) return;
      var entry = state.pcs[from] || createHostPeer(from);
      if (!entry) return;
      entry.queue = entry.queue.then(function () {
        return processHostSignal(entry, payload);
      }).catch(function () { return null; });
      return;
    }

    if (state.role === 'guest') {
      if (!state.hostPeer || from !== state.hostPeer.id) return;
      var guestEntry = state.pcs[from];
      if (!guestEntry) return;
      guestEntry.queue = guestEntry.queue.then(function () {
        return processGuestSignal(guestEntry, payload);
      }).catch(function () { return null; });
    }
  }

  function attachHostTrack(entry) {
    if (!state.track || state.track.readyState !== 'live') {
      return Promise.reject(new Error('host-track-unavailable'));
    }
    var transceivers = entry.pc.getTransceivers();
    var videoTransceiver = null;
    var audioTransceivers = [];
    for (var i = 0; i < transceivers.length; i++) {
      var transceiver = transceivers[i];
      var kind = transceiver.receiver && transceiver.receiver.track
        ? transceiver.receiver.track.kind
        : null;
      if (kind === 'video' && !videoTransceiver) {
        videoTransceiver = transceiver;
      } else if (kind === 'audio') {
        audioTransceivers.push(transceiver);
      }
    }
    if (!videoTransceiver) return Promise.reject(new Error('no-video-transceiver'));
    try {
      videoTransceiver.direction = 'sendonly';
    } catch (err) {
      /* direction should already be sendonly from the remote recvonly offer */
    }
    entry.videoSender = videoTransceiver.sender;
    var replacements = [videoTransceiver.sender.replaceTrack(hostOutgoingVideoTrack())];

    if (audioTransceivers[0]) {
      var hostMixTransceiver = audioTransceivers[0];
      try { hostMixTransceiver.direction = 'sendonly'; } catch (err2) { /* ignore */ }
      entry.audioSender = hostMixTransceiver.sender;
      var dest = ensureHostDestination(entry);
      if (dest && dest.track) {
        replacements.push(hostMixTransceiver.sender.replaceTrack(dest.track));
      }
    }
    if (audioTransceivers[1]) {
      try { audioTransceivers[1].direction = 'recvonly'; } catch (err3) { /* ignore */ }
      entry.micTransceiver = audioTransceivers[1];
    }
    return Promise.all(replacements).then(function () { return null; });
  }

  function processHostSignal(entry, payload) {
    if (state.pcs[entry.id] !== entry) return Promise.resolve(null);
    var pc = entry.pc;
    if (payload.kind === 'offer') {
      if (entry.remoteSet) return Promise.resolve(null);
      return pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp }).then(function () {
        entry.remoteSet = true;
        return attachHostTrack(entry);
      }).then(function () {
        return flushIncomingIce(entry);
      }).then(function () {
        return pc.createAnswer();
      }).then(function (answer) {
        return pc.setLocalDescription(answer);
      }).then(function () {
        if (state.pcs[entry.id] !== entry) return null;
        var sdp = pc.localDescription && pc.localDescription.sdp;
        if (typeof sdp !== 'string' || !sdp) return null;
        sendSignal(entry.id, { kind: 'answer', sdp: sdp });
        flushOutIce(entry);
        return applySenderQuality(entry);
      });
    }
    if (payload.kind === 'ice') {
      if (!entry.remoteSet) {
        entry.iceQueue.push(payload.candidate);
        return Promise.resolve(null);
      }
      return pc.addIceCandidate(payload.candidate).catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  function processGuestSignal(entry, payload) {
    if (state.pcs[entry.id] !== entry) return Promise.resolve(null);
    var pc = entry.pc;
    if (payload.kind === 'answer') {
      if (entry.remoteSet) return Promise.resolve(null);
      return pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp }).then(function () {
        entry.remoteSet = true;
        return flushIncomingIce(entry);
      });
    }
    if (payload.kind === 'ice') {
      if (!entry.remoteSet) {
        entry.iceQueue.push(payload.candidate);
        return Promise.resolve(null);
      }
      return pc.addIceCandidate(payload.candidate).catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  function closePeerConnection(id) {
    var entry = state.pcs[id];
    if (!entry) return;
    delete state.pcs[id];
    if (entry.role === 'host' && state.audio) {
      removeGuestAudio(id, true);
    }
    stopGuestStats(entry);
    if (entry.micPlaceholder) {
      try { entry.micPlaceholder.node.disconnect(); } catch (err) { /* ignore */ }
      try {
        if (entry.micPlaceholder.track) entry.micPlaceholder.track.stop();
      } catch (err2) { /* ignore */ }
      entry.micPlaceholder = null;
    }
    if (entry.control) {
      try {
        entry.control.onopen = null;
        entry.control.onmessage = null;
        entry.control.close();
      } catch (err) { /* ignore */ }
    }
    if (entry.stateDc) {
      try {
        entry.stateDc.onmessage = null;
        entry.stateDc.close();
      } catch (err) { /* ignore */ }
    }
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.ondatachannel = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.close();
    } catch (err) { /* ignore */ }
  }

  function closeAllPeers() {
    var ids = Object.keys(state.pcs);
    for (var i = 0; i < ids.length; i++) closePeerConnection(ids[i]);
    state.pcs = {};
    stopHostQualityLoop();
  }

  // ---------------------------------------------------------------------------
  // Quality control (host owns sender; guest reports stats)
  // ---------------------------------------------------------------------------

  function sourceHeight() {
    if (!state.track || typeof state.track.getSettings !== 'function') return 0;
    try {
      var settings = state.track.getSettings();
      return settings && typeof settings.height === 'number' ? settings.height : 0;
    } catch (err) {
      return 0;
    }
  }

  function applySenderParams(sender, params) {
    if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
      return Promise.resolve();
    }
    var current;
    try {
      current = sender.getParameters() || {};
    } catch (err) {
      return Promise.resolve();
    }
    if (!current.encodings || !current.encodings.length) current.encodings = [{}];
    for (var i = 0; i < current.encodings.length; i++) {
      current.encodings[i].active = true;
      current.encodings[i].scaleResolutionDownBy = params.scaleResolutionDownBy;
      current.encodings[i].maxBitrate = params.maxBitrate;
      current.encodings[i].maxFramerate = params.maxFramerate;
    }
    return sender.setParameters(current).catch(function () {
      // Retry without dynamic downscale for browsers that reject scaleResolutionDownBy.
      var retry;
      try {
        retry = sender.getParameters() || {};
      } catch (err) {
        return null;
      }
      if (!retry.encodings || !retry.encodings.length) retry.encodings = [{}];
      for (var j = 0; j < retry.encodings.length; j++) {
        retry.encodings[j].active = true;
        delete retry.encodings[j].scaleResolutionDownBy;
        retry.encodings[j].maxBitrate = params.maxBitrate;
        retry.encodings[j].maxFramerate = params.maxFramerate;
      }
      return sender.setParameters(retry).catch(function () { return null; });
    });
  }

  function applySenderQuality(entry) {
    if (!entry || entry.role !== 'host' || !entry.videoSender) return Promise.resolve();
    if (entry.applying) {
      entry.reapply = true;
      return Promise.resolve();
    }
    var target = entry.targetHeight || 240;
    entry.applying = true;
    var params = Q.senderParams(sourceHeight(), target, 30);
    return applySenderParams(entry.videoSender, params).then(function () {
      entry.applying = false;
      entry.appliedTarget = target;
      if (entry.reapply) {
        entry.reapply = false;
        return applySenderQuality(entry);
      }
      return null;
    }, function () {
      entry.applying = false;
      return null;
    });
  }

  function sendQualityNotice(entry) {
    sendControl(entry, {
      t: 'quality',
      target: entry.targetHeight,
      reason: entry.down ? 'auto-low' : 'auto-high'
    });
  }

  function hostEntries() {
    var list = [];
    var ids = Object.keys(state.pcs);
    for (var i = 0; i < ids.length; i++) {
      if (state.pcs[ids[i]].role === 'host') list.push(state.pcs[ids[i]]);
    }
    return list;
  }

  function applyHostCeiling(ceiling) {
    var entries = hostEntries();
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry.down && entry.targetHeight !== ceiling) {
        entry.targetHeight = ceiling;
        applySenderQuality(entry);
        sendQualityNotice(entry);
      }
    }
  }

  function onQuality() {
    if (!state.active || state.role !== 'host') return;
    var previous = state.qualitySetting;
    var index = QUALITY_CYCLE.indexOf(previous);
    var next = QUALITY_CYCLE[(index + 1) % QUALITY_CYCLE.length];
    if (previous !== 'auto' && next === 'auto') {
      var asNumber = parseInt(previous, 10);
      if (asNumber) state.autoCeiling = asNumber;
    }
    state.qualitySetting = next;
    state.autoBadSince = 0;
    state.autoGoodSince = 0;
    state.autoLastChange = Date.now();
    UI.setQualityLabel(qualityCopy(next));
    applyHostCeiling(Q.ceilingFor(next, state.autoCeiling));
  }

  function handleGuestStats(entry, msg) {
    if (!entry || entry.role !== 'host' || state.role !== 'host') return;
    if (state.pcs[entry.id] !== entry) return;
    var report = {
      loss: clamp01(msg.loss),
      rtt: Math.max(0, finiteNumber(msg.rtt, 0)),
      jitter: Math.max(0, finiteNumber(msg.jitter, 0)),
      kbps: Math.max(0, finiteNumber(msg.kbps, 0)),
      height: Math.max(0, finiteNumber(msg.height, 0)),
      fps: Math.max(0, finiteNumber(msg.fps, 0)),
      framesDecoded: Math.max(0, finiteNumber(msg.framesDecoded, 0))
    };
    var now = Date.now();
    entry.lastReport = report;
    entry.lastReportAt = now;

    if (entry.appliedTarget !== entry.targetHeight && !entry.applying) {
      applySenderQuality(entry);
    }

    if (report.framesDecoded > 0 && report.fps <= 0) {
      if (!entry.frozenSince) entry.frozenSince = now;
    } else {
      entry.frozenSince = 0;
    }
    report.frozen = entry.frozenSince > 0 && (now - entry.frozenSince) >= 5000;

    var ceiling = Q.ceilingFor(state.qualitySetting, state.autoCeiling);
    if (entry.down) {
      if (Q.isGoodReport(report) && !report.frozen) {
        if (!entry.stableSince) entry.stableSince = now;
        if (now - entry.stableSince >= 15000) {
          entry.down = false;
          entry.stableSince = 0;
          entry.targetHeight = ceiling;
          applySenderQuality(entry);
          sendQualityNotice(entry);
        }
      } else {
        entry.stableSince = 0;
      }
      return;
    }

    if (Q.isBadReport(report)) {
      entry.down = true;
      entry.stableSince = 0;
      entry.targetHeight = 240;
      applySenderQuality(entry);
      sendQualityNotice(entry);
    }
  }

  function readAvailableOutgoing(pc) {
    if (!pc || typeof pc.getStats !== 'function') return Promise.resolve(0);
    return pc.getStats().then(function (reports) {
      var best = 0;
      reports.forEach(function (r) {
        if (r.type === 'candidate-pair' && r.state === 'succeeded' && typeof r.availableOutgoingBitrate === 'number') {
          if (r.nominated || r.selected) {
            best = Math.max(best, r.availableOutgoingBitrate);
          } else if (!best) {
            best = r.availableOutgoingBitrate;
          }
        }
      });
      return best;
    }).catch(function () { return 0; });
  }

  function hostHasHeadroom(entries, nextCeiling) {
    var needed = Q.bitrateFor(nextCeiling) * 1.25;
    var tasks = [];
    for (var i = 0; i < entries.length; i++) tasks.push(readAvailableOutgoing(entries[i].pc));
    return Promise.all(tasks).then(function (values) {
      if (!values.length) return false;
      for (var j = 0; j < values.length; j++) {
        if (!isFinite(values[j]) || values[j] <= 0 || values[j] < needed) return false;
      }
      return true;
    });
  }

  function commitAutoCeiling(next, now) {
    state.autoCeiling = next;
    state.autoLastChange = now;
    state.autoBadSince = 0;
    applyHostCeiling(next);
  }

  function hostAutoTick() {
    if (!state.active || state.role !== 'host' || state.qualitySetting !== 'auto' || state.autoBusy) return;
    var entries = hostEntries();
    if (!entries.length) return;
    var now = Date.now();
    var fresh = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry.down && entry.lastReport && now - entry.lastReportAt <= 6000) fresh.push(entry);
    }
    if (!fresh.length) return;

    var anyBad = false;
    var allGood = true;
    for (var j = 0; j < fresh.length; j++) {
      var report = fresh[j].lastReport;
      if (Q.isBadReport(report)) anyBad = true;
      if (!Q.isGoodReport(report)) allGood = false;
    }
    var current = Q.ceilingFor('auto', state.autoCeiling);

    if (anyBad) {
      state.autoGoodSince = 0;
      if (!state.autoBadSince) state.autoBadSince = now;
      if (now - state.autoBadSince >= 4000 && now - state.autoLastChange >= 8000 && current > 360) {
        var lower = Q.stepCeiling(current, 'down');
        if (lower !== current) commitAutoCeiling(lower, now);
        state.autoBadSince = 0;
      }
      return;
    }

    state.autoBadSince = 0;
    if (!allGood) {
      state.autoGoodSince = 0;
      return;
    }
    if (current >= 720) {
      state.autoGoodSince = 0;
      return;
    }
    if (!state.autoGoodSince) state.autoGoodSince = now;
    if (now - state.autoGoodSince < 15000 || now - state.autoLastChange < 8000) return;

    state.autoBusy = true;
    var next = Q.stepCeiling(current, 'up');
    hostHasHeadroom(entries, next).then(function (ok) {
      state.autoBusy = false;
      if (!ok) return;
      if (!state.active || state.role !== 'host' || state.qualitySetting !== 'auto') return;
      var latest = Q.ceilingFor('auto', state.autoCeiling);
      if (latest !== current) return;
      commitAutoCeiling(next, Date.now());
      state.autoGoodSince = 0;
    }, function () {
      state.autoBusy = false;
    });
  }

  function startHostQualityLoop() {
    stopHostQualityLoop();
    state.autoTimer = setInterval(hostAutoTick, 2000);
  }

  function stopHostQualityLoop() {
    if (state.autoTimer) {
      clearInterval(state.autoTimer);
      state.autoTimer = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Guest stats reporting over the reliable control DataChannel
  // ---------------------------------------------------------------------------

  function startGuestStats(entry) {
    if (!entry || entry.role !== 'guest' || entry.statsStarted) return;
    entry.statsStarted = true;
    entry.statsPrev = { ts: 0, bytes: 0, frames: 0, lost: 0, recv: 0 };
    collectGuestStats(entry);
    entry.statsTimer = setInterval(function () {
      collectGuestStats(entry);
    }, 2000);
  }

  function stopGuestStats(entry) {
    if (entry && entry.statsTimer) {
      clearInterval(entry.statsTimer);
      entry.statsTimer = null;
    }
  }

  function collectGuestStats(entry) {
    if (!entry || !entry.pc || typeof entry.pc.getStats !== 'function') return;
    if (!state.active || state.role !== 'guest' || state.pcs[entry.id] !== entry) return;
    entry.pc.getStats().then(function (reports) {
      if (!state.active || state.role !== 'guest' || state.pcs[entry.id] !== entry) return;
      var inboundVideo = null;
      var pair = null;
      reports.forEach(function (r) {
        if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
          inboundVideo = r;
        }
        if (r.type === 'candidate-pair' && r.state === 'succeeded' && typeof r.currentRoundTripTime === 'number') {
          if (!pair || r.nominated || r.selected) pair = r;
        }
      });
      var now = Date.now();
      var prev = entry.statsPrev || { ts: 0, bytes: 0, frames: 0, lost: 0, recv: 0 };
      var dt = prev.ts > 0 ? (now - prev.ts) / 1000 : 0;
      var frames = inboundVideo && typeof inboundVideo.framesDecoded === 'number'
        ? inboundVideo.framesDecoded
        : 0;
      var bytes = inboundVideo && typeof inboundVideo.bytesReceived === 'number'
        ? inboundVideo.bytesReceived
        : 0;
      var lost = inboundVideo && typeof inboundVideo.packetsLost === 'number'
        ? Math.max(0, inboundVideo.packetsLost)
        : 0;
      var recv = inboundVideo && typeof inboundVideo.packetsReceived === 'number'
        ? inboundVideo.packetsReceived
        : 0;
      var fps = inboundVideo && typeof inboundVideo.framesPerSecond === 'number'
        ? inboundVideo.framesPerSecond
        : (dt > 0 ? Math.max(0, (frames - prev.frames) / dt) : 0);
      var kbps = dt > 0 ? Math.max(0, (bytes - prev.bytes) * 8 / dt / 1000) : 0;
      var dLost = Math.max(0, lost - prev.lost);
      var dRecv = Math.max(0, recv - prev.recv);
      var loss = (dLost + dRecv) > 0 ? dLost / (dLost + dRecv) : 0;
      var height = inboundVideo && typeof inboundVideo.frameHeight === 'number'
        ? inboundVideo.frameHeight
        : 0;
      var jitter = inboundVideo && typeof inboundVideo.jitter === 'number'
        ? inboundVideo.jitter
        : 0;
      var rtt = pair && typeof pair.currentRoundTripTime === 'number'
        ? pair.currentRoundTripTime * 1000
        : 0;
      entry.statsPrev = { ts: now, bytes: bytes, frames: frames, lost: lost, recv: recv };
      sendControl(entry, {
        t: 'stats',
        loss: clamp01(loss),
        rtt: Math.round(Math.max(0, rtt)),
        jitter: Math.max(0, jitter),
        kbps: Math.round(kbps),
        height: height,
        fps: Math.round(fps),
        framesDecoded: frames
      });
    }).catch(function () { /* ignore stats failure */ });
  }

  // ---------------------------------------------------------------------------
  // Audio, mics, speaking indicators, and host privacy mode
  // ---------------------------------------------------------------------------

  function createHostAudioState() {
    return {
      contentSource: null,
      hostMicSource: null,
      guestSources: {},
      guestAudioElements: {},
      destinations: {},
      meters: {},
      timer: null
    };
  }

  function playLocalGuestAudio(id, stream) {
    if (!state.audio || !stream) return;
    var elements = state.audio.guestAudioElements;
    var audio = elements[id];
    if (!audio) {
      audio = document.createElement('audio');
      audio.className = 'host-guest-audio';
      audio.autoplay = true;
      audio.setAttribute('playsinline', '');
      audio.style.display = 'none';
      document.body.appendChild(audio);
      elements[id] = audio;
    }
    audio.srcObject = stream;
    var playing = audio.play();
    if (playing && playing.catch) playing.catch(function () {
      var retry = function () {
        var current = elements[id];
        if (current && current.srcObject) {
          var p = current.play();
          if (p && p.catch) p.catch(function () { /* ignore */ });
        }
      };
      document.addEventListener('pointerdown', retry, { once: true });
      document.addEventListener('touchstart', retry, { once: true });
    });
  }

  function removeLocalGuestAudio(id) {
    if (!state.audio) return;
    var elements = state.audio.guestAudioElements;
    var audio = elements[id];
    if (!audio) return;
    try { audio.pause(); } catch (err) { /* ignore */ }
    audio.srcObject = null;
    if (audio.parentNode) audio.parentNode.removeChild(audio);
    delete elements[id];
  }

  function setupHostAudio() {
    if (state.audio) destroyAudioState();
    state.audio = createHostAudioState();
    state.privacyMode = false;
    if (Audio && state.stream && typeof state.stream.getAudioTracks === 'function') {
      var audioTracks = state.stream.getAudioTracks();
      if (audioTracks.length > 0) {
        state.audio.contentSource = Audio.makeSource(new MediaStream(audioTracks));
      }
    }
    applyHostAudioGains();
    setupHostMic();
    startSpeakingLoop();
    updateMicButtons();
    UI.setButtonText('privacy', copy.privacyOff);
  }

  function setupHostMic() {
    if (!state.active || state.role !== 'host' || state.hostMicReady || !Media.supportsMicCapture()) {
      updateMicButtons();
      return;
    }
    if (Audio) Audio.unlock();
    Media.requestMicStream().then(function (stream) {
      if (!state.active || state.role !== 'host') {
        Media.stopStream(stream);
        return;
      }
      var tracks = stream.getAudioTracks ? stream.getAudioTracks() : [];
      var track = tracks[0];
      if (!track) {
        Media.stopStream(stream);
        throw new Error('no-mic-track');
      }
      state.hostMicStream = stream;
      state.hostMicTrack = track;
      state.hostMicReady = true;
      state.hostMicMuted = false;
      if (state.audio && Audio) {
        state.audio.hostMicSource = Audio.makeSource(stream);
        registerMeter(state.selfId, track);
        applyHostMicState();
        rebuildHostMixes();
      }
      updateMicButtons();
      track.addEventListener('ended', function () {
        if (state.hostMicTrack !== track) return;
        state.hostMicReady = false;
        state.hostMicStream = null;
        state.hostMicTrack = null;
        removeMeter(state.selfId);
        if (state.audio && Audio) {
          Audio.destroySource(state.audio.hostMicSource);
          state.audio.hostMicSource = null;
          rebuildHostMixes();
        }
        updateMicButtons();
      });
    }).catch(function () {
      if (!state.active || state.role !== 'host') return;
      state.hostMicReady = false;
      updateMicButtons();
    });
  }

  function applyHostAudioGains() {
    if (!state.audio) return;
    if (Audio && state.audio.contentSource) {
      Audio.setGain(state.audio.contentSource, 1);
    }
    if (state.stream && typeof state.stream.getAudioTracks === 'function') {
      var tracks = state.stream.getAudioTracks();
      for (var i = 0; i < tracks.length; i++) {
        try { tracks[i].enabled = true; } catch (err) { /* ignore */ }
      }
    }
    applyHostMicState();
  }

  function applyHostMicState() {
    var active = state.hostMicReady && !state.hostMicMuted;
    if (state.hostMicTrack) {
      try { state.hostMicTrack.enabled = active; } catch (err) { /* ignore */ }
    }
    if (Audio && state.audio && state.audio.hostMicSource) {
      Audio.setGain(state.audio.hostMicSource, active ? 1 : 0);
    }
  }

  function updateMicButtons() {
    if (state.role === 'host') {
      var hostLabel = !state.hostMicReady
        ? copy.micOff
        : (state.hostMicMuted ? copy.unmute : copy.mute);
      UI.setButtonText('host-mic', hostLabel);
    } else if (state.role === 'guest') {
      var guestLabel = !state.micReady ? copy.micOff : (state.micMuted ? copy.unmute : copy.mute);
      UI.setButtonText('guest-mic', guestLabel);
    }
  }

  function setupGuestMic() {
    if (!state.active || state.role !== 'guest' || state.micReady) {
      updateMicButtons();
      return;
    }
    if (!Media.supportsMicCapture()) {
      updateMicButtons();
      return;
    }
    if (Audio) Audio.unlock();
    Media.requestMicStream().then(function (stream) {
      if (!state.active || state.role !== 'guest') {
        Media.stopStream(stream);
        return;
      }
      var tracks = stream.getAudioTracks ? stream.getAudioTracks() : [];
      var track = tracks[0];
      if (!track) {
        Media.stopStream(stream);
        throw new Error('no-mic-track');
      }
      state.micStream = stream;
      state.micTrack = track;
      state.micReady = true;
      state.micMuted = false;
      attachGuestMicToPeer();
      applyGuestMicState();
      updateMicButtons();
      track.addEventListener('ended', function () {
        if (state.micTrack !== track) return;
        state.micReady = false;
        state.micStream = null;
        state.micTrack = null;
        updateMicButtons();
      });
    }).catch(function () {
      if (!state.active || state.role !== 'guest') return;
      state.micReady = false;
      updateMicButtons();
    });
  }

  function attachGuestMicToPeer() {
    if (!state.micTrack || state.role !== 'guest' || !state.hostPeer) return;
    var entry = state.pcs[state.hostPeer.id];
    if (entry && entry.micSender) {
      entry.micSender.replaceTrack(state.micTrack).catch(function () { return null; });
    }
  }

  function applyGuestMicState() {
    if (state.micTrack) {
      try { state.micTrack.enabled = !state.micMuted; } catch (err) { /* ignore */ }
    }
  }

  function setupGuestMicAudio(entry) {
    if (!state.audio || !Audio || !entry || !entry.guestMicStream) return;
    if (state.audio.guestSources[entry.id]) {
      Audio.destroySource(state.audio.guestSources[entry.id]);
      delete state.audio.guestSources[entry.id];
    }
    var source = Audio.makeSource(entry.guestMicStream);
    if (source) {
      state.audio.guestSources[entry.id] = source;
    }
    playLocalGuestAudio(entry.id, entry.guestMicStream);
    var track = entry.guestMicTrack ||
      (entry.guestMicStream.getAudioTracks ? entry.guestMicStream.getAudioTracks()[0] : null);
    registerMeter(entry.id, track);
    rebuildHostMixes();
  }

  function removeGuestAudio(id, removeDestination) {
    if (!state.audio) return;
    var source = state.audio.guestSources[id];
    if (source) {
      if (Audio) Audio.destroySource(source);
      delete state.audio.guestSources[id];
    }
    removeLocalGuestAudio(id);
    removeMeter(id);
    setSpeaking(id, false);
    if (removeDestination) {
      var dest = state.audio.destinations[id];
      if (dest) {
        try { dest.node.disconnect(); } catch (err) { /* ignore */ }
        delete state.audio.destinations[id];
      }
    }
    rebuildHostMixes();
  }

  function registerMeter(id, track) {
    if (!state.audio || !Audio || !track) return;
    removeMeter(id);
    var meter = Audio.createMeter(track);
    if (meter) state.audio.meters[id] = meter;
  }

  function removeMeter(id) {
    if (!state.audio) return;
    var meter = state.audio.meters[id];
    if (meter) {
      meter.destroy();
      delete state.audio.meters[id];
    }
  }

  function startSpeakingLoop() {
    if (!state.audio) return;
    if (state.audio.timer) clearInterval(state.audio.timer);
    state.audio.timer = setInterval(tickSpeaking, 200);
  }

  function stopSpeakingLoop() {
    if (state.audio && state.audio.timer) {
      clearInterval(state.audio.timer);
      state.audio.timer = null;
    }
  }

  function tickSpeaking() {
    if (!state.active || state.role !== 'host' || !state.audio) return;
    var ids = Object.keys(state.audio.meters);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var meter = state.audio.meters[id];
      if (!meter) continue;
      var speaking = meter.read() > 0.04;
      if (id === state.selfId && (state.hostMicMuted || !state.hostMicReady)) {
        speaking = false;
      }
      setSpeaking(id, speaking);
    }
  }

  function setSpeaking(id, speaking) {
    if (!id) return;
    var current = !!state.speaking[id];
    if (current === speaking) return;
    if (speaking) state.speaking[id] = true;
    else delete state.speaking[id];
    UI.setSpeaking(id, speaking);
    broadcastSpeaking(id, speaking);
  }

  function broadcastSpeaking(id, speaking) {
    if (state.role !== 'host') return;
    var ids = Object.keys(state.pcs);
    for (var i = 0; i < ids.length; i++) {
      var entry = state.pcs[ids[i]];
      if (entry && entry.role === 'host') {
        sendControl(entry, { t: 'speaking', id: id, speaking: speaking });
      }
    }
  }

  function ensureHostDestination(entry) {
    if (!state.audio || !Audio) return null;
    if (state.audio.destinations[entry.id]) return state.audio.destinations[entry.id];
    var dest = Audio.makeDestination();
    if (!dest) return null;
    state.audio.destinations[entry.id] = dest;
    rebuildHostMixes();
    return dest;
  }

  function rebuildHostMixes() {
    if (!state.audio || state.role !== 'host' || !Audio) return;
    var destIds = Object.keys(state.audio.destinations);
    var guestIds = Object.keys(state.audio.guestSources);
    var sources = [];
    if (state.audio.contentSource) sources.push(state.audio.contentSource);
    if (state.audio.hostMicSource) sources.push(state.audio.hostMicSource);
    for (var g = 0; g < guestIds.length; g++) {
      sources.push(state.audio.guestSources[guestIds[g]]);
    }
    for (var d = 0; d < destIds.length; d++) {
      var destId = destIds[d];
      var dest = state.audio.destinations[destId];
      if (!dest) continue;
      for (var s = 0; s < sources.length; s++) {
        Audio.disconnect(sources[s], dest.node);
      }
      if (state.audio.contentSource) Audio.connect(state.audio.contentSource, dest.node);
      if (state.audio.hostMicSource) Audio.connect(state.audio.hostMicSource, dest.node);
      for (var g2 = 0; g2 < guestIds.length; g2++) {
        if (guestIds[g2] !== destId) {
          Audio.connect(state.audio.guestSources[guestIds[g2]], dest.node);
        }
      }
    }
  }

  function destroyAudioState() {
    stopSpeakingLoop();
    if (state.audio) {
      if (state.audio.timer) clearInterval(state.audio.timer);
      var meterIds = Object.keys(state.audio.meters);
      for (var m = 0; m < meterIds.length; m++) {
        var meter = state.audio.meters[meterIds[m]];
        if (meter) meter.destroy();
      }
      var guestIds = Object.keys(state.audio.guestSources);
      for (var g = 0; g < guestIds.length; g++) {
        if (Audio) Audio.destroySource(state.audio.guestSources[guestIds[g]]);
      }
      var audioElIds = Object.keys(state.audio.guestAudioElements);
      for (var a = 0; a < audioElIds.length; a++) {
        removeLocalGuestAudio(audioElIds[a]);
      }
      if (Audio) {
        if (state.audio.contentSource) Audio.destroySource(state.audio.contentSource);
        if (state.audio.hostMicSource) Audio.destroySource(state.audio.hostMicSource);
      }
      var destIds = Object.keys(state.audio.destinations);
      for (var d = 0; d < destIds.length; d++) {
        try { state.audio.destinations[destIds[d]].node.disconnect(); } catch (err) { /* ignore */ }
      }
      state.audio = null;
    }
    if (state.hostMicStream) {
      Media.stopStream(state.hostMicStream);
      state.hostMicStream = null;
    }
    state.hostMicTrack = null;
    state.hostMicReady = false;
    state.hostMicMuted = false;
    if (state.micStream) {
      Media.stopStream(state.micStream);
      state.micStream = null;
    }
    state.micTrack = null;
    state.micReady = false;
    state.micMuted = false;
    if (state.blackStream) {
      Media.stopStream(state.blackStream);
      state.blackStream = null;
      state.blackTrack = null;
    }
    if (state.blackTimer) {
      clearInterval(state.blackTimer);
      state.blackTimer = null;
    }
    state.privacyMode = false;
    state.speaking = {};
    if (Audio) Audio.close();
  }

  function getBlackVideoTrack() {
    if (state.blackTrack && state.blackTrack.readyState === 'live') return state.blackTrack;
    try {
      var canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      var ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') return null;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      var stream = canvas.captureStream(15);
      var track = stream.getVideoTracks()[0];
      if (!track) return null;
      state.blackStream = stream;
      state.blackTrack = track;
      state.blackTimer = setInterval(function () {
        try {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } catch (err) { /* ignore */ }
      }, 500);
      return track;
    } catch (err) {
      return null;
    }
  }

  function hostOutgoingVideoTrack() {
    if (!state.privacyMode) {
      if (state.track) {
        try { state.track.enabled = true; } catch (err) { /* ignore */ }
      }
      return state.track;
    }
    var black = getBlackVideoTrack();
    if (black) return black;
    try {
      if (state.track) state.track.enabled = false;
    } catch (err) { /* ignore */ }
    return state.track;
  }

  function applyHostVideoOutgoingTrack() {
    if (state.role !== 'host') return;
    var track = hostOutgoingVideoTrack();
    if (!track) return;
    var entries = hostEntries();
    for (var i = 0; i < entries.length; i++) {
      (function (entry) {
        if (!entry.videoSender) return;
        entry.videoSender.replaceTrack(track).then(function () {
          entry.appliedTarget = 0;
          applySenderQuality(entry);
        }).catch(function () { return null; });
      }(entries[i]));
    }
  }

  function onToggleHostMic() {
    if (!state.active || state.role !== 'host') return;
    if (Audio) Audio.unlock();
    if (!state.hostMicReady) {
      setupHostMic();
      return;
    }
    state.hostMicMuted = !state.hostMicMuted;
    applyHostMicState();
    updateMicButtons();
  }

  function onToggleGuestMic() {
    if (!state.active || state.role !== 'guest') return;
    if (Audio) Audio.unlock();
    if (!state.micReady) {
      setupGuestMic();
      return;
    }
    state.micMuted = !state.micMuted;
    applyGuestMicState();
    updateMicButtons();
  }

  function onPrivacy() {
    if (!state.active || state.role !== 'host') return;
    if (Audio) Audio.unlock();
    state.privacyMode = !state.privacyMode;
    UI.setButtonText('privacy', state.privacyMode ? copy.privacyOn : copy.privacyOff);
    applyHostVideoOutgoingTrack();
    broadcastPrivacy();
  }

  // ---------------------------------------------------------------------------
  // Session teardown / host moderation UI
  // ---------------------------------------------------------------------------

  function detachTrack() {
    if (state.track && state.trackEndedHandler) {
      try {
        state.track.removeEventListener('ended', state.trackEndedHandler);
      } catch (err) {
        if (state.track.onended === state.trackEndedHandler) state.track.onended = null;
      }
    }
    state.track = null;
    state.trackEndedHandler = null;
  }

  function cleanupMedia() {
    detachTrack();
    if (state.stream) {
      Media.stopStream(state.stream);
      state.stream = null;
    }
  }

  function onHostTrackEnded() {
    if (state.leaving || !state.active || state.role !== 'host') return;
    endSession(copy.hostFailed, C.REASON.HOST_FAILED);
  }

  function endSession(statusText, reason) {
    if (state.leaving) return;
    state.leaving = true;

    if (state.ws && state.ws.readyState === 1 && state.active) {
      try {
        state.ws.send(P.encode(C.MESSAGE.LEAVE, { reason: reason || C.REASON.LEFT }));
      } catch (err) {
        /* socket is already gone */
      }
    }

    resetToTitle(statusText);
  }

  function requestHostConfirm(action) {
    if (!state.active || state.role !== 'host') return;
    state.confirmAction = action;
    UI.showConfirmDialog(action === 'leave' ? copy.confirmLeaveHost : copy.confirmStopSharing);
  }

  function onConfirmYes() {
    if (!state.active || state.role !== 'host') {
      UI.hideConfirmDialog();
      state.confirmAction = null;
      return;
    }
    var action = state.confirmAction;
    state.confirmAction = null;
    UI.hideConfirmDialog();
    if (action === 'stop-sharing') {
      endSession(copy.hostFailed, C.REASON.HOST_FAILED);
    } else if (action === 'leave') {
      endSession(copy.left, C.REASON.LEFT);
    }
  }

  function onConfirmNo() {
    state.confirmAction = null;
    UI.hideConfirmDialog();
  }

  function resetToTitle(statusText) {
    state.leaving = true;
    state.active = false;
    state.role = null;
    state.selfId = null;
    state.selfPeer = null;
    state.hostPeer = null;
    state.peers = {};
    state.baseStatus = '';
    state.videoIssue = false;
    state.captureMode = null;
    state.cameraFacing = 'user';
    state.switchingCamera = false;
    state.privacyMode = false;
    state.hostPaused = false;
    state.confirmAction = null;
    state.qualitySetting = QUALITY_DEFAULT;
    state.autoCeiling = 480;
    state.autoBadSince = 0;
    state.autoGoodSince = 0;
    state.autoLastChange = 0;
    state.autoBusy = false;
    state.rosterSeq = 0;

    rejectPending('NETWORK');
    closeAllPeers();
    destroyAudioState();
    cleanupMedia();
    closeSocket();

    UI.setPreviewStream(null);
    UI.setGuestVideoStream(null);
    UI.setGuestAudioStream(null);
    UI.setHostPaused(false);
    UI.hideConfirmDialog();
    UI.setCodeVisible(false);
    UI.showSwitchCamera(false);
    UI.showHostAudioWarning(false);
    UI.showHostAudioStatus(false);
    UI.setButtonText('host-mic', copy.micOff);
    UI.setButtonText('guest-mic', copy.micOff);
    UI.setButtonText('privacy', copy.privacyOff);
    UI.renderRoster([], null, { canHide: false });
    UI.showHostArea(false);
    UI.showGuestArea(false);
    UI.showHostTest(false);
    UI.showTitle();
    UI.setRoomStatus('');
    UI.setFormError('');
    UI.setQualityLabel(copy.quality480);
    UI.setBusy(false);
    UI.setStatus(statusText || '');
  }

  function onLeave() {
    if (!state.active) {
      resetToTitle(copy.left);
      return;
    }
    if (state.role === 'host') {
      requestHostConfirm('leave');
      return;
    }
    endSession(copy.left, C.REASON.LEFT);
  }

  function onStopSharing() {
    if (!state.active || state.role !== 'host') return;
    requestHostConfirm('stop-sharing');
  }

  function onHidePeer(targetId) {
    if (!state.active || state.role !== 'host' || !targetId) return;
    var target = state.peers[targetId];
    if (!target || target.seat === 0) return;
    sendFire(C.MESSAGE.HIDE, { target: targetId });
  }

  function onDeclineHost() {
    if (state.active) return;
    UI.showHostTest(false);
    UI.showHostAudioWarning(false);
    UI.setFormError('');
    UI.setStatus('');
    UI.clearRoomCode();
  }

  function onHostAnyway() {
    if (state.active) return;
    onTestHost(true);
  }

  function onHostAudioCancel() {
    if (state.active) return;
    UI.showHostAudioWarning(false);
    var canHost = Media.supportsHosting();
    UI.setStatus(canHost ? copy.noRoom : copy.noRoomCannotHost);
    UI.showHostTest(canHost);
  }

  function onPortraitContinue() {
    UI.ignorePortrait(true);
  }

  function applyCameraCapture(capture, facing) {
    state.stream = capture.stream;
    state.track = capture.track;
    state.cameraFacing = facing;
    state.switchingCamera = false;
    attachTrackEndedHandler(capture.track);
    UI.setPreviewStream(capture.stream);
    var outgoing = hostOutgoingVideoTrack();
    var entries = hostEntries();
    var replacements = [];
    for (var i = 0; i < entries.length; i++) {
      (function (entry) {
        if (!entry.videoSender) return;
        replacements.push(entry.videoSender.replaceTrack(outgoing).then(function () {
          entry.appliedTarget = 0;
          return applySenderQuality(entry);
        }).catch(function () { return null; }));
      }(entries[i]));
    }
    return Promise.all(replacements);
  }

  function onSwitchCamera() {
    if (!state.active || state.role !== 'host' || state.captureMode !== 'camera' || state.switchingCamera) {
      return;
    }
    var previousFacing = state.cameraFacing === 'environment' ? 'environment' : 'user';
    var nextFacing = previousFacing === 'user' ? 'environment' : 'user';
    state.switchingCamera = true;
    UI.setRoomStatus(copy.switchingCamera);

    // Release the current camera first: many Android devices refuse to open a second
    // camera while the first stream is still active.
    var oldStream = state.stream;
    detachTrack();
    state.stream = null;
    state.track = null;
    if (oldStream) Media.stopStream(oldStream);

    Media.openCameraStream(nextFacing, true).then(function (capture) {
      if (!state.active || state.role !== 'host') {
        Media.stopStream(capture.stream);
        state.switchingCamera = false;
        return null;
      }
      return applyCameraCapture(capture, nextFacing).then(function () {
        UI.setRoomStatus(state.baseStatus);
      });
    }).catch(function () {
      if (!state.active || state.role !== 'host') {
        state.switchingCamera = false;
        return null;
      }
      // Try to reopen the previous camera if the switch failed.
      return Media.openCameraStream(previousFacing, false).then(function (recovered) {
        if (!state.active || state.role !== 'host') {
          Media.stopStream(recovered.stream);
          state.switchingCamera = false;
          return null;
        }
        return applyCameraCapture(recovered, previousFacing).then(function () {
          UI.setRoomStatus(state.baseStatus);
          flashRoomStatus(copy.cameraSwitchFailed, 2600);
        });
      }).catch(function () {
        state.switchingCamera = false;
        UI.setRoomStatus(state.baseStatus);
        if (state.active && state.role === 'host') {
          endSession(copy.hostFailed, C.REASON.HOST_FAILED);
        }
      });
    });
  }

  UI.init();
  UI.setMobileDevice(Media.isMobileDevice());
  restoreLocalPrefs();
  UI.bind({
    onNameChange: onNameChange,
    onRememberChange: onRememberChange,
    onJoin: onJoin,
    onTestHost: onTestHost,
    onDeclineHost: onDeclineHost,
    onHostAnyway: onHostAnyway,
    onHostAudioCancel: onHostAudioCancel,
    onPortraitContinue: onPortraitContinue,
    onConfirmYes: onConfirmYes,
    onConfirmNo: onConfirmNo,
    onLeave: onLeave,
    onStopSharing: onStopSharing,
    onQuality: onQuality,
    onSwitchCamera: onSwitchCamera,
    onToggleHostMic: onToggleHostMic,
    onToggleGuestMic: onToggleGuestMic,
    onPrivacy: onPrivacy
  });
}());
