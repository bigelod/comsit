(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Comsit = root.Comsit || {};
    root.Comsit.avatar = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    v: 1,
    head: 'round',
    skin: '#e0ac69',
    hairStyle: 'short',
    hairColor: '#3b2a20',
    facialHair: 'none',
    eyeStyle: 'round',
    eyeColor: '#2b2b2b',
    browStyle: 'flat',
    nose: 'dot',
    mouth: 'smile',
    lipstick: 'none',
    shirt: '#4f7cff'
  };

  var OPTIONS = {
    head: ['round', 'oval', 'square'],
    hairStyle: ['none', 'short', 'long', 'spiky'],
    facialHair: ['none', 'stubble', 'mustache', 'goatee', 'beard'],
    eyeStyle: ['round', 'happy'],
    browStyle: ['flat', 'raised'],
    nose: ['dot', 'wide'],
    mouth: ['smile', 'flat', 'open'],
    lipstick: ['none', 'natural', 'red', 'pink', 'berry', 'purple']
  };

  var COLORS = ['skin', 'hairColor', 'eyeColor', 'shirt'];
  var HEX_RE = /^#[0-9a-fA-F]{6}$/;
  var LIPSTICK_COLORS = {
    natural: '#b8655a',
    red: '#d32f2f',
    pink: '#e05a8a',
    berry: '#8e2a55',
    purple: '#7b2cbf'
  };

  var PALETTES = {
    skin: ['#f4d0b0', '#e0ac69', '#c68642', '#8d5524', '#f8e0c8', '#5c3a21'],
    hairColor: ['#1b1b1b', '#3b2a20', '#6b4f3a', '#c9a66b', '#d8d8d8', '#8b2e1f'],
    eyeColor: ['#2b2b2b', '#3b6ea5', '#3d6b4f', '#5b3a29'],
    shirt: ['#4f7cff', '#ff6b6b', '#3fbf7f', '#f2c94c', '#9b51e0', '#2d9cdb']
  };

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function defaults() {
    var copy = {};
    for (var key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) copy[key] = DEFAULTS[key];
    }
    return copy;
  }

  function sanitize(raw) {
    var src = isObject(raw) ? raw : {};
    var out = defaults();
    for (var name in OPTIONS) {
      if (Object.prototype.hasOwnProperty.call(OPTIONS, name)) {
        if (typeof src[name] === 'string' && OPTIONS[name].indexOf(src[name]) >= 0) {
          out[name] = src[name];
        }
      }
    }
    for (var i = 0; i < COLORS.length; i++) {
      var colorKey = COLORS[i];
      if (typeof src[colorKey] === 'string' && HEX_RE.test(src[colorKey])) {
        out[colorKey] = src[colorKey];
      }
    }
    return out;
  }

  function ellipse(ctx, cx, cy, rx, ry) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  }

  function randomize(rng) {
    var rand = typeof rng === 'function' ? rng : Math.random;
    function pick(list) {
      var r = Number(rand());
      if (!(r >= 0 && r < 1)) r = 0;
      var index = Math.floor(r * list.length);
      if (index >= list.length) index = list.length - 1;
      return list[index];
    }
    return sanitize({
      head: pick(OPTIONS.head),
      skin: pick(PALETTES.skin),
      hairStyle: pick(OPTIONS.hairStyle),
      hairColor: pick(PALETTES.hairColor),
      facialHair: pick(OPTIONS.facialHair),
      eyeStyle: pick(OPTIONS.eyeStyle),
      eyeColor: pick(PALETTES.eyeColor),
      browStyle: pick(OPTIONS.browStyle),
      nose: pick(OPTIONS.nose),
      mouth: pick(OPTIONS.mouth),
      lipstick: pick(OPTIONS.lipstick),
      shirt: pick(PALETTES.shirt)
    });
  }

  function drawLongHairBack(ctx, avatar) {
    if (avatar.hairStyle !== 'long') return;
    ctx.fillStyle = avatar.hairColor;
    ellipse(ctx, 50, 45, 36, 42);
    ctx.fill();
  }

  function drawHeadAndFace(ctx, avatar) {
    // Head
    ctx.fillStyle = avatar.skin;
    if (avatar.head === 'oval') {
      ellipse(ctx, 50, 44, 28, 35);
      ctx.fill();
    } else if (avatar.head === 'square') {
      ctx.beginPath();
      ctx.rect(22, 16, 56, 57);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(50, 44, 30, 0, Math.PI * 2);
      ctx.fill();
    }

    // Top hair
    if (avatar.hairStyle === 'short') {
      ctx.fillStyle = avatar.hairColor;
      ctx.beginPath();
      ctx.arc(50, 41, 31, Math.PI, 0);
      ctx.fill();
    } else if (avatar.hairStyle === 'spiky') {
      ctx.fillStyle = avatar.hairColor;
      ctx.beginPath();
      ctx.moveTo(21, 32);
      ctx.lineTo(27, 9);
      ctx.lineTo(34, 23);
      ctx.lineTo(42, 5);
      ctx.lineTo(50, 21);
      ctx.lineTo(58, 5);
      ctx.lineTo(66, 23);
      ctx.lineTo(73, 9);
      ctx.lineTo(79, 32);
      ctx.closePath();
      ctx.fill();
    }

    // Facial hair
    ctx.fillStyle = avatar.hairColor;
    if (avatar.facialHair === 'stubble') {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ellipse(ctx, 50, 58, 23, 17);
      ctx.fill();
      ctx.restore();
    } else if (avatar.facialHair === 'mustache') {
      ellipse(ctx, 50, 55, 10, 3);
      ctx.fill();
    } else if (avatar.facialHair === 'goatee') {
      ellipse(ctx, 50, 55, 9, 3);
      ctx.fill();
      ellipse(ctx, 50, 67, 9, 8);
      ctx.fill();
    } else if (avatar.facialHair === 'beard') {
      ellipse(ctx, 50, 63, 25, 17);
      ctx.fill();
    }

    // Eyes
    var eyeY = 43;
    if (avatar.eyeStyle === 'happy') {
      ctx.strokeStyle = avatar.eyeColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(39, eyeY + 2, 5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(61, eyeY + 2, 5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ellipse(ctx, 39, eyeY, 5, 5);
      ctx.fill();
      ellipse(ctx, 61, eyeY, 5, 5);
      ctx.fill();
      ctx.fillStyle = avatar.eyeColor;
      ctx.beginPath();
      ctx.arc(39, eyeY + 1, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(61, eyeY + 1, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Eyebrows
    ctx.strokeStyle = avatar.hairColor;
    ctx.lineWidth = 2.4;
    if (avatar.browStyle === 'raised') {
      ctx.beginPath();
      ctx.arc(39, 34, 6, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(61, 34, 6, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(33, 33);
      ctx.lineTo(45, 33);
      ctx.moveTo(55, 33);
      ctx.lineTo(67, 33);
      ctx.stroke();
    }

    // Nose
    ctx.fillStyle = avatar.skin;
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.5;
    if (avatar.nose === 'wide') {
      ellipse(ctx, 50, 52, 5, 3);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(50, 52, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Mouth
    var lipColor = LIPSTICK_COLORS[avatar.lipstick] || null;
    var mouthColor = lipColor || '#5a2020';
    var mouthWidth = lipColor ? 3.2 : 2.2;
    if (avatar.mouth === 'open') {
      ctx.fillStyle = '#5a2020';
      ellipse(ctx, 50, 61, 7, 5);
      ctx.fill();
      if (lipColor) {
        ctx.strokeStyle = lipColor;
        ctx.lineWidth = 2;
        ellipse(ctx, 50, 61, 7, 5);
        ctx.stroke();
      }
    } else if (avatar.mouth === 'flat') {
      ctx.strokeStyle = mouthColor;
      ctx.lineWidth = mouthWidth;
      ctx.beginPath();
      ctx.moveTo(42, 60);
      ctx.lineTo(58, 60);
      ctx.stroke();
    } else {
      ctx.strokeStyle = mouthColor;
      ctx.lineWidth = mouthWidth;
      ctx.beginPath();
      ctx.arc(50, 57, 9, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      if (lipColor) {
        ctx.fillStyle = lipColor;
        ellipse(ctx, 50, 58, 4.5, 2);
        ctx.fill();
      }
    }
  }

  function drawAvatar(canvas, raw) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var avatar = sanitize(raw);
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var w = canvas.width;
    var h = canvas.height;
    var size = Math.min(w, h);
    var scale = size / 100;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate((w - 100 * scale) / 2, (h - 100 * scale) / 2);
    ctx.scale(scale, scale);

    // Long hair is the back layer: head and shoulders are drawn in front of its bottom half.
    drawLongHairBack(ctx, avatar);

    // Shirt / shoulders (in front of long hair)
    ctx.fillStyle = avatar.shirt;
    ellipse(ctx, 50, 96, 32, 24);
    ctx.fill();

    // Neck (in front of long hair)
    ctx.fillStyle = avatar.skin;
    ctx.fillRect(43, 63, 14, 14);

    drawHeadAndFace(ctx, avatar);
    ctx.restore();
  }

  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function applyImmersiveHeadTransform(ctx) {
    ctx.translate(50, 35);
    ctx.scale(0.7, 0.7);
    ctx.translate(-50, -44);
  }

  // Immersive/3D-mode preview: head in front of one long generic torso, floating hands in skin color.
  // options.showHands === false hides the static hand ellipses (used while emoting or for
  // VR users whose real hand cubes are shown separately).
  function drawImmersiveAvatar(canvas, raw, options) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var avatar = sanitize(raw);
    var opts = options && typeof options === 'object' ? options : {};
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var w = canvas.width;
    var h = canvas.height;
    var baseW = 100;
    var baseH = 125;
    var scale = Math.min(w / baseW, h / baseH);
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate((w - baseW * scale) / 2, (h - baseH * scale) / 2);
    ctx.scale(scale, scale);

    // Long hair behind torso and head.
    ctx.save();
    applyImmersiveHeadTransform(ctx);
    drawLongHairBack(ctx, avatar);
    ctx.restore();

    // One long generic torso shape regardless of gender.
    ctx.fillStyle = avatar.shirt;
    roundedRect(ctx, 35, 56, 30, 58, 12);
    ctx.fill();

    // Floating static hands, same skin color as face (optional: hidden for emotes/VR cubes).
    if (opts.showHands !== false) {
      ctx.fillStyle = avatar.skin;
      ellipse(ctx, 23, 70, 6.5, 6.5);
      ctx.fill();
      ellipse(ctx, 77, 70, 6.5, 6.5);
      ctx.fill();
    }

    // Head and face.
    ctx.save();
    applyImmersiveHeadTransform(ctx);
    drawHeadAndFace(ctx, avatar);
    ctx.restore();

    ctx.restore();
  }

  return {
    DEFAULTS: DEFAULTS,
    OPTIONS: OPTIONS,
    PALETTES: PALETTES,
    defaults: defaults,
    sanitize: sanitize,
    randomize: randomize,
    drawAvatar: drawAvatar,
    drawImmersiveAvatar: drawImmersiveAvatar
  };
}));
