(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.quality = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BITRATES = {
    240: 300000,
    360: 600000,
    480: 1200000,
    720: 2500000
  };
  var HOST_CEILINGS = [360, 480, 720];

  function toNumber(value, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return n;
  }

  function bitrateFor(height) {
    return BITRATES[height] || BITRATES[480];
  }

  function normalizeTarget(value, fallback) {
    var n = parseInt(value, 10);
    if (BITRATES[n]) return n;
    return fallback || 480;
  }

  function senderParams(sourceHeight, targetHeight, maxFramerate) {
    var target = normalizeTarget(targetHeight, 480);
    var source = toNumber(sourceHeight, 0);
    var scale = 1;
    if (source > 0 && target > 0) {
      scale = Math.max(1, Math.round(source / target));
    }
    return {
      scaleResolutionDownBy: scale,
      maxBitrate: bitrateFor(target),
      maxFramerate: toNumber(maxFramerate, 30) > 0 ? toNumber(maxFramerate, 30) : 30
    };
  }

  function isBadReport(report) {
    if (!report) return false;
    if (toNumber(report.loss, 0) > 0.05) return true;
    if (toNumber(report.rtt, 0) > 400) return true;
    if (report.frozen === true) return true;
    return false;
  }

  function isGoodReport(report) {
    if (!report) return false;
    if (toNumber(report.loss, 0) >= 0.03) return false;
    if (toNumber(report.rtt, 0) > 250) return false;
    if (toNumber(report.fps, 0) <= 5) return false;
    return true;
  }

  function ceilingFor(setting, autoCeiling) {
    if (setting === 'auto') {
      return normalizeTarget(autoCeiling, 480);
    }
    return normalizeTarget(setting, 480);
  }

  function stepCeiling(current, direction) {
    var n = normalizeTarget(current, 480);
    var index = HOST_CEILINGS.indexOf(n);
    if (index < 0) index = 1;
    if (direction === 'down') index = Math.max(0, index - 1);
    else if (direction === 'up') index = Math.min(HOST_CEILINGS.length - 1, index + 1);
    return HOST_CEILINGS[index];
  }

  return {
    BITRATES: BITRATES,
    HOST_CEILINGS: HOST_CEILINGS,
    bitrateFor: bitrateFor,
    normalizeTarget: normalizeTarget,
    senderParams: senderParams,
    isBadReport: isBadReport,
    isGoodReport: isGoodReport,
    ceilingFor: ceilingFor,
    stepCeiling: stepCeiling
  };
}));
