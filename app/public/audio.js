(function () {
  'use strict';

  var context = null;

  function getContext() {
    if (context) return context;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      context = new Ctor();
    } catch (err) {
      context = null;
    }
    return context;
  }

  function unlock() {
    var ctx = getContext();
    if (!ctx) return Promise.resolve();
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(function () { /* ignore */ });
        if (p && typeof p.then === 'function') return p;
      } catch (err) {
        /* ignore */
      }
    }
    return Promise.resolve();
  }

  function makeSource(stream) {
    var ctx = getContext();
    if (!ctx || !stream) return null;
    var source;
    try {
      source = ctx.createMediaStreamSource(stream);
    } catch (err) {
      return null;
    }
    var gain = ctx.createGain();
    gain.gain.value = 1;
    source.connect(gain);
    return { context: ctx, source: source, gain: gain };
  }

  function makeDestination() {
    var ctx = getContext();
    if (!ctx) return null;
    try {
      var node = ctx.createMediaStreamDestination();
      var track = node.stream.getAudioTracks()[0];
      return { context: ctx, node: node, stream: node.stream, track: track };
    } catch (err) {
      return null;
    }
  }

  function connect(sourceObj, destNode) {
    if (!sourceObj || !destNode) return;
    try { sourceObj.gain.connect(destNode); } catch (err) { /* ignore */ }
  }

  function disconnect(sourceObj, destNode) {
    if (!sourceObj || !destNode) return;
    try { sourceObj.gain.disconnect(destNode); } catch (err) { /* ignore */ }
  }

  function playLocally(sourceObj) {
    if (!sourceObj) return;
    try { sourceObj.gain.connect(sourceObj.context.destination); } catch (err) { /* ignore */ }
  }

  function setGain(sourceObj, value) {
    if (!sourceObj) return;
    try { sourceObj.gain.gain.value = value; } catch (err) { /* ignore */ }
  }

  function destroySource(sourceObj) {
    if (!sourceObj) return;
    try { sourceObj.source.disconnect(); } catch (err) { /* ignore */ }
    try { sourceObj.gain.disconnect(); } catch (err) { /* ignore */ }
  }

  function createMeter(track) {
    var ctx = getContext();
    if (!ctx || !track) return null;
    try {
      var stream = new MediaStream([track]);
      var source = ctx.createMediaStreamSource(stream);
      var analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      var data = new Uint8Array(analyser.fftSize);
      return {
        read: function () {
          try {
            analyser.getByteTimeDomainData(data);
            var sum = 0;
            for (var i = 0; i < data.length; i++) {
              var v = (data[i] - 128) / 128;
              sum += v * v;
            }
            return Math.sqrt(sum / data.length);
          } catch (err) {
            return 0;
          }
        },
        destroy: function () {
          try { source.disconnect(); } catch (err) { /* ignore */ }
          try { analyser.disconnect(); } catch (err) { /* ignore */ }
        }
      };
    } catch (err) {
      return null;
    }
  }

  function close() {
    if (context && typeof context.close === 'function') {
      try { context.close(); } catch (err) { /* ignore */ }
    }
    context = null;
  }

  window.ComsitAudio = {
    getContext: getContext,
    unlock: unlock,
    makeSource: makeSource,
    makeDestination: makeDestination,
    connect: connect,
    disconnect: disconnect,
    playLocally: playLocally,
    setGain: setGain,
    destroySource: destroySource,
    createMeter: createMeter,
    close: close
  };
}());
