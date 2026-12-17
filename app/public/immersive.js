(function () {
  'use strict';

  var Rules = window.Comsit.immersiveRules;
  var Prefs = window.Comsit.controlPrefs;
  var copy = window.Comsit.copy;
  var AvatarApi = window.Comsit.avatar;

  var HUD_IDLE_MS = 4000;
  var MOVE_SPEED = 4.4;
  var LOOK_SENS_MOUSE = 0.0026;
  var LOOK_SENS_TOUCH = 0.0042;
  var GAMEPAD_LOOK_YAW = 2.4;
  var GAMEPAD_LOOK_PITCH = 1.6;
  var STICK_RADIUS = 58;
  var PITCH_LIMIT = 1.12;

  var canvas = null;
  var surface = null;
  var hudEl = null;
  var statusEl = null;
  var hintEl = null;
  var stickEl = null;
  var stickKnobEl = null;
  var optionsEl = null;
  var optionsToggle = null;
  var optionsClose = null;
  var emoteMenuEl = null;
  var emoteToggle = null;
  var stopEmoteBtn = null;
  var fullscreenBtn = null;
  var standBtn = null;
  var standHintEl = null;
  var gyroToggleBtn = null;
  var exitBtn = null;
  var reticleEl = null;
  var panelEls = {};

  var cb = {};
  var initialized = false;
  var active = false;
  var vrOnly = false;
  var role = 'guest';
  var isMobileLayout = false;

  var renderer = null;
  var scene = null;
  var camera = null;
  var screenMesh = null;
  var screenMaterial = null;
  var videoEl = null;
  var videoTexture = null;
  var placeholderTexture = null;
  var usingPlaceholder = null;
  var leftHand = null;
  var rightHand = null;
  var handMaterial = null;
  var seatMetas = [];
  var pickables = [];
  var groundMesh = null;
  var raycaster = null;
  var ndcVector = null;
  var rafId = 0;
  var lastFrameTime = 0;
  var sceneBuilt = false;
  var webglFailed = false;
  var remoteActors = {};
  var glowTexture = null;
  var remoteHandGeo = null;
  var remoteAvatarGeo = null;
  var remoteBackfaceMaterial = null;

  var localSeat = 0;
  var yaw = 0;
  var pitch = 0;
  var roll = 0;
  var keys = {};

  // Mobile opt-in 3DOF stereo (Cardboard-style) state.
  var stereoActive = false;
  var gyroActive = false;
  var gyroPermissionPending = false;
  var gyroGotEvent = false;
  var gyroTimeout = null;
  var gyroYawOffset = 0;
  var gyroPitchOffset = 0;
  var stereoLeftCam = null;
  var stereoRightCam = null;
  var stereoRightVec = null;
  var gyroZ = null;
  var gyroEuler = null;
  var gyroQuat = null;
  var gyroQuat0 = null;
  var gyroQuat1 = null;
  var gyroRefInv = null;
  var gyroBaseQuat = null;
  var gyroRelQuat = null;
  var gyroCamQuat = null;
  var gyroCamEuler = null;
  var localAvatar = null;
  var localPrefs = { moveDeadzone: 0.2, lookDeadzone: 0.2 };

  var emote = null; // { def, start }
  var emoteMenuOpen = false;
  var optionsOpen = false;
  var hudFaded = false;
  var lastActivity = 0;
  var baseStatus = '';
  var statusFlashTimer = null;

  var mouseDrag = null; // { pointerId, lastX, lastY, moved, downX, downY }
  var touchMove = null; // { pointerId, startX, startY, x, y }
  var touchLook = null; // { pointerId, lastX, lastY, moved, downX, downY }
  var touchStickPointer = null;

  var gamepadPrev = {};
  var gamepadId = null;
  var gamepadSeen = false;
  var activeGamepad = null;

  var fullscreenLabels = { enter: 'Fullscreen', exit: 'Exit fullscreen' };

  function q(id) {
    return document.getElementById(id);
  }

  function nowMs() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  }

  function finiteNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  function normalizeYawAngle(radians) {
    var angle = finiteNumber(radians, 0);
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  }

  function modalOpen() {
    if (typeof cb.isModalOpen === 'function') {
      try { return !!cb.isModalOpen(); } catch (err) { return false; }
    }
    var dialog = q('confirm-dialog');
    return !!(dialog && !dialog.hidden);
  }

  function isScaredActive() {
    return !!(emote && emote.def && emote.def.blocksCamera);
  }

  function isFullscreenActive() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function isPointerLockedSurface() {
    var locked = document.pointerLockElement || document.webkitPointerLockElement;
    return !!(surface && locked && locked === surface);
  }

  function supportsPointerLock() {
    return !!(surface && (typeof surface.requestPointerLock === 'function' ||
      typeof surface.webkitRequestPointerLock === 'function'));
  }

  function shouldLockMouseLook() {
    return active && !isMobileLayout && !vrOnly && !modalOpen() && !optionsOpen &&
      supportsPointerLock() && isFullscreenActive();
  }

  function requestMouseLookLock(force) {
    if (!surface || isPointerLockedSurface() || !supportsPointerLock()) return;
    if (!force && !shouldLockMouseLook()) return;
    if (!active || isMobileLayout || vrOnly || optionsOpen || modalOpen()) return;
    try {
      var result;
      if (typeof surface.requestPointerLock === 'function') {
        result = surface.requestPointerLock();
      } else if (typeof surface.webkitRequestPointerLock === 'function') {
        result = surface.webkitRequestPointerLock();
      }
      if (result && typeof result.catch === 'function') {
        result.catch(function () { /* pointer lock requires user gesture in some browsers */ });
      }
    } catch (err) { /* fall back to drag look */ }
  }

  function releaseMouseLookLock() {
    if (!isPointerLockedSurface()) return;
    try {
      if (typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      } else if (typeof document.webkitExitPointerLock === 'function') {
        document.webkitExitPointerLock();
      }
    } catch (err) { /* ignore */ }
  }

  function syncMouseLookLock() {
    if (shouldLockMouseLook()) requestMouseLookLock(true);
    else releaseMouseLookLock();
  }

  function onPointerLockChange() {
    mouseDrag = null;
    if (isPointerLockedSurface()) markActivity();
  }

  function onPointerLockError() {
    /* drag-to-look remains available if pointer lock is denied */
  }

  function fireCallback(name, arg1, arg2) {
    var fn = cb[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(arg1, arg2);
    } catch (err) {
      return undefined;
    }
  }

  function markActivity() {
    lastActivity = nowMs();
    if (hudFaded) {
      hudFaded = false;
      if (hudEl) hudEl.classList.remove('is-faded');
    }
  }

  function setStatusText(text) {
    baseStatus = text || '';
    if (!statusFlashTimer && statusEl) statusEl.textContent = baseStatus;
  }

  function flashStatus(text, durationMs) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    if (statusFlashTimer) clearTimeout(statusFlashTimer);
    statusFlashTimer = setTimeout(function () {
      statusFlashTimer = null;
      if (statusEl) statusEl.textContent = baseStatus;
    }, typeof durationMs === 'number' ? durationMs : 1800);
  }

  function setPanel(data) {
    var info = data || {};
    role = info.role === 'host' ? 'host' : 'guest';
    vrOnly = !!info.vrOnly;
    if (panelEls.mic) {
      panelEls.mic.textContent = info.micText || copy.micOff;
      panelEls.mic.hidden = false;
    }
    if (panelEls.privacy) {
      panelEls.privacy.textContent = info.privacyText || copy.privacyOff;
      panelEls.privacy.hidden = role !== 'host';
    }
    if (panelEls.quality) {
      panelEls.quality.textContent = info.qualityText || copy.quality480;
      panelEls.quality.hidden = role !== 'host';
    }
    if (panelEls.switchCamera) {
      panelEls.switchCamera.textContent = info.switchCameraText || copy.switchCamera;
      panelEls.switchCamera.hidden = role !== 'host' || !info.showSwitchCamera;
    }
    if (panelEls.stopSharing) {
      panelEls.stopSharing.textContent = info.stopSharingText || copy.stopSharing;
      panelEls.stopSharing.hidden = role !== 'host';
    }
    if (panelEls.leave) {
      panelEls.leave.textContent = info.leaveText || copy.leave;
      panelEls.leave.hidden = false;
    }
    if (panelEls.exitFlat) {
      panelEls.exitFlat.textContent = info.exitFlatText || copy.exitFlat;
      panelEls.exitFlat.hidden = vrOnly;
    }
    if (exitBtn) exitBtn.hidden = vrOnly;
    updateStandUi();
    updateGyroUi();
  }

  function updateFullscreenLabel() {
    var isFs = isFullscreenActive();
    var label = isFs ? fullscreenLabels.exit : fullscreenLabels.enter;
    if (fullscreenBtn) {
      fullscreenBtn.textContent = label;
      fullscreenBtn.setAttribute('aria-pressed', isFs ? 'true' : 'false');
      fullscreenBtn.setAttribute('aria-label', label);
    }
  }

  function toggleFullscreen() {
    var docEl = document.documentElement;
    var current = isFullscreenActive();
    if (current) {
      releaseMouseLookLock();
      if (typeof document.exitFullscreen === 'function') {
        try {
          var p = document.exitFullscreen();
          if (p && p.catch) p.catch(function () { /* ignore */ });
        } catch (err) { /* ignore */ }
      } else if (typeof document.webkitExitFullscreen === 'function') {
        try { document.webkitExitFullscreen(); } catch (err2) { /* ignore */ }
      }
      return;
    }
    if (docEl && typeof docEl.requestFullscreen === 'function') {
      try {
        var req = docEl.requestFullscreen();
        if (req && req.catch) req.catch(function () { /* ignore */ });
      } catch (err3) { /* ignore */ }
    } else if (docEl && typeof docEl.webkitRequestFullscreen === 'function') {
      try { docEl.webkitRequestFullscreen(); } catch (err4) { /* ignore */ }
    }
    // PC immersive: fullscreen keeps mouselook locked on without holding a mouse button.
    requestMouseLookLock(true);
  }

  // ---------------------------------------------------------------------------
  // Mobile opt-in 3DOF stereo (Cardboard-style SBS + gyro head look)
  // ---------------------------------------------------------------------------

  function supportsGyroOrientation() {
    if (typeof window === 'undefined') return false;
    if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) return false;
    if (typeof window.DeviceOrientationEvent !== 'undefined') return true;
    return typeof window.ondeviceorientation !== 'undefined';
  }

  function updateGyroUi() {
    var show = active && isMobileLayout && !vrOnly && supportsGyroOrientation();
    if (!gyroToggleBtn) return;
    gyroToggleBtn.hidden = !show;
    var label = stereoActive
      ? (copy.xrModeExit || 'Exit XR')
      : (copy.xrMode || 'XR 3DOF');
    gyroToggleBtn.textContent = label;
    gyroToggleBtn.setAttribute('aria-pressed', stereoActive ? 'true' : 'false');
    gyroToggleBtn.setAttribute('aria-label', label);
  }

  function initGyroMath() {
    if (gyroQuat) return;
    gyroZ = new THREE.Vector3(0, 0, 1);
    gyroEuler = new THREE.Euler();
    gyroQuat = new THREE.Quaternion();
    gyroQuat0 = new THREE.Quaternion();
    gyroQuat1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
    gyroRefInv = new THREE.Quaternion();
    gyroBaseQuat = new THREE.Quaternion();
    gyroRelQuat = new THREE.Quaternion();
    gyroCamQuat = new THREE.Quaternion();
    gyroCamEuler = new THREE.Euler();
  }

  function getScreenOrientationRadians() {
    var angle = 0;
    try {
      if (window.screen && window.screen.orientation &&
          typeof window.screen.orientation.angle === 'number') {
        angle = window.screen.orientation.angle;
      } else if (typeof window.orientation === 'number') {
        angle = window.orientation;
      }
    } catch (err) { /* ignore */ }
    return angle * Math.PI / 180;
  }

  function onDeviceOrientation(event) {
    if (!active || !stereoActive || !event || !window.THREE) return;
    if (event.alpha == null && event.beta == null && event.gamma == null) return;
    gyroGotEvent = true;
    initGyroMath();
    var deg = Math.PI / 180;
    var alpha = finiteNumber(event.alpha, 0) * deg;
    var beta = finiteNumber(event.beta, 0) * deg;
    var gamma = finiteNumber(event.gamma, 0) * deg;
    var orient = getScreenOrientationRadians();

    gyroEuler.set(beta, alpha, -gamma, 'YXZ');
    gyroQuat.setFromEuler(gyroEuler);
    gyroQuat.multiply(gyroQuat1);
    gyroQuat0.setFromAxisAngle(gyroZ, -orient);
    gyroQuat.multiply(gyroQuat0);

    if (!gyroRefInv || !gyroBaseQuat) {
      gyroRefInv = gyroQuat.clone().conjugate();
      gyroBaseQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    }
    gyroRelQuat.multiplyQuaternions(gyroQuat, gyroRefInv);
    gyroCamQuat.multiplyQuaternions(gyroRelQuat, gyroBaseQuat);
    gyroCamEuler.setFromQuaternion(gyroCamQuat, 'YXZ');
    yaw = gyroCamEuler.y + gyroYawOffset;
    pitch = clamp(gyroCamEuler.x + gyroPitchOffset, -PITCH_LIMIT, PITCH_LIMIT);
    roll = clamp(gyroCamEuler.z, -1.2, 1.2);
    syncCameraRotation();
  }

  function disableStereoGyro() {
    if (gyroTimeout) {
      clearTimeout(gyroTimeout);
      gyroTimeout = null;
    }
    if (gyroActive || stereoActive) {
      try { window.removeEventListener('deviceorientation', onDeviceOrientation); } catch (err) { /* ignore */ }
    }
    stereoActive = false;
    gyroActive = false;
    gyroPermissionPending = false;
    gyroGotEvent = false;
    gyroRefInv = null;
    gyroBaseQuat = null;
    gyroYawOffset = 0;
    gyroPitchOffset = 0;
    if (roll !== 0) {
      roll = 0;
      syncCameraRotation();
    }
    if (document.body) document.body.classList.remove('in-xr-stereo');
    updateGyroUi();
  }

  function startStereoGyro() {
    if (!active || !isMobileLayout || vrOnly || !supportsGyroOrientation()) return;
    stereoActive = true;
    gyroActive = true;
    gyroPermissionPending = false;
    gyroGotEvent = false;
    gyroRefInv = null;
    gyroBaseQuat = null;
    gyroYawOffset = 0;
    gyroPitchOffset = 0;
    window.addEventListener('deviceorientation', onDeviceOrientation);
    if (document.body) document.body.classList.add('in-xr-stereo');
    updateGyroUi();
    markActivity();
    flashStatus(copy.xrModeOn || 'XR 3DOF mode on', 1500);
    if (gyroTimeout) clearTimeout(gyroTimeout);
    gyroTimeout = setTimeout(function () {
      gyroTimeout = null;
      if (gyroActive && !gyroGotEvent) {
        disableStereoGyro();
        flashStatus(copy.gyroUnavailable || 'Gyroscope not available', 1800);
      }
    }, 3000);
  }

  function enableStereoGyro() {
    if (!active) return;
    if (!isMobileLayout || vrOnly || !supportsGyroOrientation()) {
      flashStatus(copy.gyroUnavailable || 'Gyroscope not available', 1800);
      return;
    }
    if (typeof window.DeviceOrientationEvent !== 'undefined' &&
        typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      if (gyroPermissionPending) return;
      gyroPermissionPending = true;
      try {
        var request = window.DeviceOrientationEvent.requestPermission();
        var handle = function (state) {
          gyroPermissionPending = false;
          if (state === 'granted') startStereoGyro();
          else flashStatus(copy.gyroDenied || 'Gyroscope permission denied', 1800);
        };
        if (request && typeof request.then === 'function') {
          request.then(handle, function () {
            gyroPermissionPending = false;
            flashStatus(copy.gyroDenied || 'Gyroscope permission denied', 1800);
          });
        } else {
          handle(request);
        }
      } catch (err) {
        gyroPermissionPending = false;
        flashStatus(copy.gyroDenied || 'Gyroscope permission denied', 1800);
      }
      return;
    }
    startStereoGyro();
  }

  function ensureStereoCameras() {
    if (!window.THREE) return;
    if (stereoLeftCam && stereoRightCam) return;
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 720;
    var aspect = (w / 2) / h;
    stereoLeftCam = new THREE.PerspectiveCamera(70, aspect, 0.05, 220);
    stereoRightCam = new THREE.PerspectiveCamera(70, aspect, 0.05, 220);
    stereoLeftCam.rotation.order = 'YXZ';
    stereoRightCam.rotation.order = 'YXZ';
    stereoRightVec = new THREE.Vector3();
  }

  function renderStereoFrame() {
    if (!renderer || !scene || !camera) return;
    ensureStereoCameras();
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 720;
    var halfW = Math.floor(w / 2);
    if (halfW <= 0 || h <= 0) return;
    var eyeAspect = halfW / h;
    if (Math.abs(stereoLeftCam.aspect - eyeAspect) > 0.0005) {
      stereoLeftCam.aspect = eyeAspect;
      stereoRightCam.aspect = eyeAspect;
      stereoLeftCam.updateProjectionMatrix();
      stereoRightCam.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    stereoRightVec.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    var ipd = 0.062;
    stereoLeftCam.position.copy(camera.position).addScaledVector(stereoRightVec, -ipd / 2);
    stereoRightCam.position.copy(camera.position).addScaledVector(stereoRightVec, ipd / 2);
    stereoLeftCam.quaternion.copy(camera.quaternion);
    stereoRightCam.quaternion.copy(camera.quaternion);
    stereoLeftCam.updateMatrixWorld(true);
    stereoRightCam.updateMatrixWorld(true);

    var prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.clear();
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, halfW, h);
    renderer.setScissor(0, 0, halfW, h);
    renderer.render(scene, stereoLeftCam);
    renderer.setViewport(halfW, 0, w - halfW, h);
    renderer.setScissor(halfW, 0, w - halfW, h);
    renderer.render(scene, stereoRightCam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.autoClear = prevAutoClear;
  }

  function setEmoteMenuOpen(open) {
    emoteMenuOpen = !!open;
    if (emoteMenuEl) emoteMenuEl.hidden = !emoteMenuOpen;
    if (emoteToggle) emoteToggle.setAttribute('aria-expanded', emoteMenuOpen ? 'true' : 'false');
    if (emoteMenuOpen && optionsOpen) setOptionsOpen(false);
    if (emoteMenuOpen) markActivity();
  }

  function setOptionsOpen(open) {
    optionsOpen = !!open;
    if (optionsEl) optionsEl.hidden = !optionsOpen;
    if (optionsToggle) optionsToggle.setAttribute('aria-expanded', optionsOpen ? 'true' : 'false');
    if (optionsOpen) {
      if (emoteMenuOpen) {
        emoteMenuOpen = false;
        if (emoteMenuEl) emoteMenuEl.hidden = true;
        if (emoteToggle) emoteToggle.setAttribute('aria-expanded', 'false');
      }
      if (hudFaded) {
        hudFaded = false;
        if (hudEl) hudEl.classList.remove('is-faded');
      }
      markActivity();
    }
    syncMouseLookLock();
  }

  function openOptions() {
    markActivity();
    setOptionsOpen(true);
  }

  function closeOptions() {
    setOptionsOpen(false);
    markActivity();
  }

  function toggleOptions() {
    if (optionsOpen) closeOptions();
    else openOptions();
  }

  function setAvatar(avatar) {
    var a = avatar || {};
    localAvatar = a;
    var skin = typeof a.skin === 'string' && /^#[0-9a-fA-F]{6}$/.test(a.skin) ? a.skin : '#e0ac69';
    if (handMaterial) handMaterial.color.set(skin);
  }

  function refreshPrefs() {
    localPrefs = Prefs ? Prefs.load() : { moveDeadzone: 0.2, lookDeadzone: 0.2 };
    return localPrefs;
  }

  function setVideoElement(el) {
    videoEl = el || null;
    if (videoTexture) {
      try { videoTexture.dispose(); } catch (err) { /* ignore */ }
      videoTexture = null;
    }
    usingPlaceholder = null;
    if (videoEl && window.THREE) {
      try {
        videoTexture = new THREE.VideoTexture(videoEl);
        videoTexture.minFilter = THREE.LinearFilter;
        videoTexture.magFilter = THREE.LinearFilter;
        videoTexture.format = THREE.RGBFormat;
      } catch (err2) {
        videoTexture = null;
      }
    }
  }

  function createPlaceholderTexture() {
    var textCanvas = document.createElement('canvas');
    textCanvas.width = 1024;
    textCanvas.height = 576;
    var ctx = textCanvas.getContext('2d');
    if (ctx) {
      var grad = ctx.createLinearGradient(0, 0, 0, 576);
      grad.addColorStop(0, '#071121');
      grad.addColorStop(1, '#02050d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 576);
      ctx.strokeStyle = 'rgba(124, 196, 255, 0.25)';
      ctx.lineWidth = 6;
      ctx.strokeRect(20, 20, 984, 536);
      ctx.fillStyle = '#7cc4ff';
      ctx.font = 'bold 84px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('comsit drive-in', 512, 260);
      ctx.fillStyle = '#aab4c0';
      ctx.font = '34px system-ui, sans-serif';
      ctx.fillText('Waiting for host video', 512, 340);
    }
    var texture = new THREE.CanvasTexture(textCanvas);
    return texture;
  }

  function buildScene() {
    if (sceneBuilt) return !webglFailed;
    sceneBuilt = true;
    if (!window.THREE) {
      webglFailed = true;
      return false;
    }
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    } catch (err) {
      renderer = null;
      webglFailed = true;
      return false;
    }
    if (!renderer) {
      webglFailed = true;
      return false;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(window.innerWidth || 1280, window.innerHeight || 720, false);
    if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      try { renderer.outputEncoding = THREE.sRGBEncoding; } catch (err2) { /* ignore */ }
    }

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050812);
    scene.fog = new THREE.Fog(0x050812, 36, 105);

    camera = new THREE.PerspectiveCamera(70, (window.innerWidth || 1280) / (window.innerHeight || 720), 0.05, 220);
    camera.rotation.order = 'YXZ';
    camera.position.set(0, 1.68, 9.6);
    scene.add(camera);

    raycaster = new THREE.Raycaster();
    ndcVector = new THREE.Vector2();

    var ambient = new THREE.AmbientLight(0x8fa3c8, 0.85);
    scene.add(ambient);
    var moonlight = new THREE.DirectionalLight(0xbfd4ff, 0.65);
    moonlight.position.set(-8, 18, 12);
    scene.add(moonlight);
    var screenGlow = new THREE.PointLight(0x8fc7ff, 0.85, 46);
    screenGlow.position.set(0, 5.5, -11);
    scene.add(screenGlow);

    // Night sky stars.
    var starCount = 420;
    var starPositions = new Float32Array(starCount * 3);
    for (var s = 0; s < starCount; s++) {
      var sx = (Math.random() - 0.5) * 160;
      var sy = 12 + Math.random() * 70;
      var sz = -95 + Math.random() * 80;
      starPositions[s * 3] = sx;
      starPositions[s * 3 + 1] = sy;
      starPositions[s * 3 + 2] = sz;
    }
    var starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    var starMat = new THREE.PointsMaterial({ color: 0xd7e6ff, size: 0.32, sizeAttenuation: true });
    scene.add(new THREE.Points(starGeo, starMat));

    var moonMat = new THREE.MeshBasicMaterial({ color: 0xe8f1ff });
    var moon = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 16), moonMat);
    moon.position.set(-34, 30, -72);
    scene.add(moon);

    // Ground / parking lot.
    var groundGeo = new THREE.PlaneGeometry(110, 110);
    var groundMat = new THREE.MeshStandardMaterial({ color: 0x141922, roughness: 0.95, metalness: 0.02 });
    groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0;
    groundMesh.userData = { type: 'ground' };
    scene.add(groundMesh);

    // Subtle parking lines leading toward the screen.
    var lineMat = new THREE.MeshBasicMaterial({ color: 0x263043 });
    for (var line = -5; line <= 5; line++) {
      var stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 20), lineMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(line * 3.2, 0.012, 5.4);
      scene.add(stripe);
    }

    // Drive-in screen structure.
    var screenZ = -18;
    var frameMat = new THREE.MeshStandardMaterial({ color: 0x1b2433, roughness: 0.75, metalness: 0.15 });
    var postMat = new THREE.MeshStandardMaterial({ color: 0x232d3d, roughness: 0.65, metalness: 0.2 });
    var backing = new THREE.Mesh(new THREE.BoxGeometry(17.6, 10.6, 0.55), frameMat);
    backing.position.set(0, 5.65, screenZ - 0.32);
    scene.add(backing);
    var bezelMat = new THREE.MeshBasicMaterial({ color: 0x2b4a68 });
    var bezel = new THREE.Mesh(new THREE.PlaneGeometry(16.65, 9.65), bezelMat);
    bezel.position.set(0, 5.65, screenZ - 0.03);
    scene.add(bezel);

    placeholderTexture = createPlaceholderTexture();
    screenMaterial = new THREE.MeshBasicMaterial({ map: placeholderTexture, color: 0xffffff });
    usingPlaceholder = placeholderTexture;
    screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), screenMaterial);
    screenMesh.position.set(0, 5.65, screenZ);
    screenMesh.name = 'driveInScreen';
    scene.add(screenMesh);

    var leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.55, 12, 0.55), postMat);
    leftPost.position.set(-9.4, 6, screenZ - 0.35);
    scene.add(leftPost);
    var rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.55, 12, 0.55), postMat);
    rightPost.position.set(9.4, 6, screenZ - 0.35);
    scene.add(rightPost);
    var baseBeam = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.35, 0.6), postMat);
    baseBeam.position.set(0, 0.18, screenZ - 0.35);
    scene.add(baseBeam);
    var roofBeam = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.35, 0.6), postMat);
    roofBeam.position.set(0, 11.2, screenZ - 0.35);
    scene.add(roofBeam);

    // Low drive-in fence far left/right.
    var fenceMat = new THREE.MeshStandardMaterial({ color: 0x1c2534, roughness: 0.9 });
    for (var f = -4; f <= 4; f++) {
      var post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.16), fenceMat);
      post.position.set(f * 9, 0.6, 16.5);
      scene.add(post);
    }
    var rail = new THREE.Mesh(new THREE.BoxGeometry(68, 0.12, 0.12), fenceMat);
    rail.position.set(0, 0.95, 17);
    scene.add(rail);

    // Two rows of five seats.
    var seatBack = new THREE.BoxGeometry(1.0, 0.95, 0.16);
    var seatCushion = new THREE.BoxGeometry(1.0, 0.16, 0.85);
    var seatArm = new THREE.BoxGeometry(0.12, 0.5, 0.75);
    var clickBoxGeo = new THREE.BoxGeometry(1.3, 1.95, 1.55);
    var clickMat = new THREE.MeshBasicMaterial({ visible: false });
    for (var i = 0; i < Rules.SEATS.length; i++) {
      var seat = Rules.SEATS[i];
      var group = new THREE.Group();
      group.position.set(seat.x, 0, seat.z);
      group.userData = { type: 'seat', seat: seat.id };
      var mat = new THREE.MeshStandardMaterial({ color: 0x33415a, roughness: 0.8, metalness: 0.05 });
      var cushion = new THREE.Mesh(seatCushion, mat);
      cushion.position.set(0, 0.56, 0.06);
      group.add(cushion);
      var backrest = new THREE.Mesh(seatBack, mat);
      backrest.position.set(0, 1.03, 0.43);
      group.add(backrest);
      var armL = new THREE.Mesh(seatArm, mat);
      armL.position.set(-0.56, 0.75, 0.05);
      group.add(armL);
      var armR = new THREE.Mesh(seatArm, mat);
      armR.position.set(0.56, 0.75, 0.05);
      group.add(armR);
      var clickBox = new THREE.Mesh(clickBoxGeo, clickMat);
      clickBox.position.set(0, 0.98, 0.12);
      clickBox.userData = { type: 'seat', seat: seat.id };
      group.add(clickBox);
      pickables.push(clickBox);
      scene.add(group);
      seatMetas.push({ seat: seat, group: group, material: mat });
    }

    // First-person hand cubes in the user's skin color.
    handMaterial = new THREE.MeshBasicMaterial({ color: 0xe0ac69 });
    var handGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    leftHand = new THREE.Mesh(handGeo, handMaterial);
    rightHand = new THREE.Mesh(handGeo, handMaterial);
    leftHand.renderOrder = 20;
    rightHand.renderOrder = 20;
    camera.add(leftHand);
    camera.add(rightHand);
    updateHands(0, false);

    return true;
  }

  function resizeRenderer() {
    if (!renderer || !camera) return;
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 720;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (stereoLeftCam && stereoRightCam) {
      var eyeAspect = (w / 2) / h;
      stereoLeftCam.aspect = eyeAspect;
      stereoRightCam.aspect = eyeAspect;
      stereoLeftCam.updateProjectionMatrix();
      stereoRightCam.updateProjectionMatrix();
    }
  }

  function updateVideoTexture() {
    if (!screenMaterial) return;
    var ready = false;
    if (videoEl) {
      ready = videoEl.readyState >= 2 && (videoEl.videoWidth || 0) > 0 && (videoEl.videoHeight || 0) > 0;
    }
    var desired = ready && videoTexture ? videoTexture : placeholderTexture;
    if (desired && screenMaterial.map !== desired) {
      screenMaterial.map = desired;
      screenMaterial.needsUpdate = true;
    }
    if (ready && videoTexture) {
      videoTexture.needsUpdate = true;
    }
    usingPlaceholder = !(ready && videoTexture);
  }

  function updateSeatVisuals() {
    for (var i = 0; i < seatMetas.length; i++) {
      var meta = seatMetas[i];
      if (meta.seat.id === localSeat) {
        meta.material.color.setHex(0x2d86ff);
        if (meta.material.emissive) meta.material.emissive.setHex(0x123a70);
      } else if (meta.occupied) {
        meta.material.color.setHex(0x5b3a44);
        if (meta.material.emissive) meta.material.emissive.setHex(0x1a0d10);
      } else {
        meta.material.color.setHex(0x33415a);
        if (meta.material.emissive) meta.material.emissive.setHex(0x000000);
      }
    }
  }

  function setSeatStates(occupiedIds, selfSeat) {
    var occupied = {};
    if (Array.isArray(occupiedIds)) {
      for (var i = 0; i < occupiedIds.length; i++) occupied[Number(occupiedIds[i])] = true;
    } else if (occupiedIds && typeof occupiedIds === 'object') {
      occupied = occupiedIds;
    }
    for (var j = 0; j < seatMetas.length; j++) {
      seatMetas[j].occupied = !!occupied[seatMetas[j].seat.id] && seatMetas[j].seat.id !== localSeat;
    }
    if (typeof selfSeat === 'number' && isFinite(selfSeat)) {
      localSeat = Rules.normalizeSeat(selfSeat);
    }
    updateSeatVisuals();
  }

  function seatStandPosition(seat) {
    return { x: seat.standX, y: seat.standY, z: seat.standZ };
  }

  function applySeatPose() {
    if (!camera) return;
    if (localSeat > 0) {
      var seat = Rules.seatById(localSeat);
      if (seat) {
        camera.position.set(seat.x, seat.eyeY, seat.z - 0.08);
        yaw = 0;
        pitch = 0;
        roll = 0;
      }
    } else {
      camera.position.y = 1.68;
    }
    syncCameraRotation();
  }

  function syncCameraRotation() {
    if (!camera) return;
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    camera.rotation.z = roll;
  }

  function updateStandUi() {
    var seated = active && localSeat > 0 && !vrOnly;
    var showHint = seated && !isMobileLayout;
    var showButton = seated && isMobileLayout;
    if (standBtn) standBtn.hidden = !showButton;
    if (standHintEl) standHintEl.hidden = !showHint;
  }

  function sitAt(seatId) {
    var id = Rules.normalizeSeat(seatId);
    if (!Rules.seatById(id)) return false;
    localSeat = id;
    clearMovementInputs();
    applySeatPose();
    updateSeatVisuals();
    updateStandUi();
    return true;
  }

  function standUp() {
    if (!camera) return;
    var previous = localSeat > 0 ? Rules.seatById(localSeat) : null;
    localSeat = 0;
    if (previous) {
      var pos = seatStandPosition(previous);
      camera.position.set(pos.x, pos.y, pos.z);
    } else {
      camera.position.y = 1.68;
    }
    updateStandUi();
    updateSeatVisuals();
    if (active) {
      setStatusText('Standing');
      flashStatus('Standing', 1400);
    }
    fireCallback('onSeatChange', 0);
    markActivity();
  }

  function clearMovementInputs() {
    keys = {};
    if (touchMove) {
      touchStickPointer = null;
      touchMove = null;
      if (stickEl) stickEl.hidden = true;
      if (stickKnobEl) stickKnobEl.style.transform = 'translate(0px, 0px)';
    }
    mouseDrag = null;
    touchLook = null;
  }

  function applyLookDelta(dx, dy, sensitivity) {
    if (!active || modalOpen() || isScaredActive()) return;
    if (gyroActive) {
      gyroYawOffset -= dx * sensitivity;
      gyroPitchOffset = clamp(gyroPitchOffset - dy * sensitivity, -PITCH_LIMIT, PITCH_LIMIT);
    }
    yaw -= dx * sensitivity;
    pitch -= dy * sensitivity;
    pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
    syncCameraRotation();
  }

  function triggerEmote(idOrKey) {
    if (!active) return false;
    var def = null;
    if (typeof idOrKey === 'string' && !/^[1-4]$/.test(idOrKey)) def = Rules.emoteByKey(idOrKey);
    if (!def) def = Rules.emoteById(idOrKey);
    if (!def) return false;
    emote = { def: def, start: nowMs() };
    if (stopEmoteBtn) stopEmoteBtn.hidden = false;
    if (def.blocksCamera) {
      clearMovementInputs();
    }
    markActivity();
    flashStatus(def.name, Math.min(def.durationMs, 1800));
    fireCallback('onEmote', { id: def.id, key: def.key, blocksCamera: !!def.blocksCamera });
    return true;
  }

  function stopEmote() {
    if (stopEmoteBtn) stopEmoteBtn.hidden = true;
    if (!emote) {
      updateHands(0, false);
      return false;
    }
    emote = null;
    updateHands(0, false);
    if (active) markActivity();
    return true;
  }

  function updateHands(elapsedSeconds, isScared) {
    if (!leftHand || !rightHand) return;
    var lx = -0.3, ly = -0.26, lz = -0.58;
    var rx = 0.3, ry = -0.26, rz = -0.58;
    var lrotX = 0.18, lrotY = 0, lrotZ = 0.1;
    var rrotX = 0.18, rrotY = 0, rrotZ = -0.1;
    var lscale = 1, rscale = 1;

    if (emote && emote.def) {
      var def = emote.def;
      var t = clamp(elapsedSeconds / (def.durationMs / 1000), 0, 1);
      var phase = t * Math.PI * 2;
      if (def.key === 'wave') {
        rx = 0.4;
        ry = 0.04 + Math.sin(phase * 4) * 0.025;
        rz = -0.56;
        rrotZ = -0.2 + Math.sin(phase * 4) * 0.5;
        rrotX = 0.05;
      } else if (def.key === 'clap') {
        var clapOpen = Math.abs(Math.sin(phase * 4));
        lx = -(0.055 + clapOpen * 0.2);
        rx = 0.055 + clapOpen * 0.2;
        ly = -0.06;
        ry = -0.06;
        lz = -0.56;
        rz = -0.56;
        lrotZ = 0.25 * clapOpen;
        rrotZ = -0.25 * clapOpen;
        lrotY = 0.15 * clapOpen;
        rrotY = -0.15 * clapOpen;
      } else if (def.key === 'cheer') {
        var bounce = Math.sin(phase * 4) * 0.04;
        lx = -0.38;
        rx = 0.38;
        ly = 0.28 + bounce;
        ry = 0.28 + bounce;
        lz = -0.58;
        rz = -0.58;
        lrotZ = 0.25;
        rrotZ = -0.25;
        lrotX = -0.15;
        rrotX = -0.15;
      } else if (def.key === 'scared') {
        var tremble = Math.sin(phase * 14) * 0.008;
        lx = -0.27 + tremble;
        rx = 0.27 - tremble;
        ly = 0;
        ry = 0;
        lz = -0.42;
        rz = -0.42;
        lrotX = 0;
        lrotY = 0;
        lrotZ = 0;
        rrotX = 0;
        rrotY = 0;
        rrotZ = 0;
        lscale = 4.0;
        rscale = 4.0;
      }
    }

    leftHand.position.set(lx, ly, lz);
    leftHand.rotation.set(lrotX, lrotY, lrotZ);
    leftHand.scale.set(lscale, lscale, lscale);
    rightHand.position.set(rx, ry, rz);
    rightHand.rotation.set(rrotX, rrotY, rrotZ);
    rightHand.scale.set(rscale, rscale, rscale);
    leftHand.userData.scaredCover = !!isScared;
    rightHand.userData.scaredCover = !!isScared;
  }

  function updateEmote(dt) {
    if (emote) {
      var elapsed = (nowMs() - emote.start) / 1000;
      var duration = emote.def.durationMs / 1000;
      if (elapsed >= duration) {
        emote = null;
        updateHands(0, false);
        if (stopEmoteBtn) stopEmoteBtn.hidden = true;
      } else {
        updateHands(elapsed, !!emote.def.blocksCamera);
      }
    } else {
      updateHands(0, false);
    }
  }

  function applyMoveInput(forwardAmount, strafeAmount, dt) {
    if (!camera || localSeat > 0) return;
    if (modalOpen() || isScaredActive()) return;
    var len = Math.sqrt(forwardAmount * forwardAmount + strafeAmount * strafeAmount);
    if (len < 1e-4) return;
    if (len > 1) {
      forwardAmount /= len;
      strafeAmount /= len;
    }
    var sinYaw = Math.sin(yaw);
    var cosYaw = Math.cos(yaw);
    // Forward at yaw=0 is -Z; right at yaw=0 is +X.
    var forwardX = -sinYaw;
    var forwardZ = -cosYaw;
    var rightX = cosYaw;
    var rightZ = -sinYaw;
    var dx = (forwardX * forwardAmount + rightX * strafeAmount) * MOVE_SPEED * dt;
    var dz = (forwardZ * forwardAmount + rightZ * strafeAmount) * MOVE_SPEED * dt;
    var bounds = Rules.WALK_BOUNDS || { minX: -11.5, maxX: 11.5, minZ: -4.5, maxZ: 14.5 };
    camera.position.x = clamp(camera.position.x + dx, bounds.minX, bounds.maxX);
    camera.position.z = clamp(camera.position.z + dz, bounds.minZ, bounds.maxZ);
    camera.position.y = 1.68;
  }

  function updateControls(dt) {
    var anyInput = false;
    var forward = 0;
    var strafe = 0;

    if (keys.KeyW || keys.ArrowUp) forward += 1;
    if (keys.KeyS || keys.ArrowDown) forward -= 1;
    if (keys.KeyD || keys.ArrowRight) strafe += 1;
    if (keys.KeyA || keys.ArrowLeft) strafe -= 1;
    if (keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD ||
        keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight) {
      anyInput = true;
    }

    if (touchMove && touchMove.active) {
      forward += -touchMove.y;
      strafe += touchMove.x;
      anyInput = true;
    }

    if (mouseDrag && mouseDrag.moved > 2) anyInput = true;
    if (touchLook && touchLook.moved > 2) anyInput = true;

    if (activeGamepad) {
      var axes = activeGamepad.axes || [];
      var left = Prefs.applyDeadzone(finiteNumber(axes[0], 0), finiteNumber(axes[1], 0), localPrefs.moveDeadzone);
      var right = Prefs.applyDeadzone(finiteNumber(axes[2], 0), finiteNumber(axes[3], 0), localPrefs.lookDeadzone);
      if (left.active) {
        strafe += left.x;
        forward += -left.y;
        anyInput = true;
      }
      if (right.active) {
        anyInput = true;
        if (!modalOpen() && !isScaredActive()) {
          var padYawDelta = right.x * GAMEPAD_LOOK_YAW * dt;
          var padPitchDelta = right.y * GAMEPAD_LOOK_PITCH * dt;
          if (gyroActive) {
            gyroYawOffset -= padYawDelta;
            gyroPitchOffset = clamp(gyroPitchOffset - padPitchDelta, -PITCH_LIMIT, PITCH_LIMIT);
          }
          yaw -= padYawDelta;
          pitch = clamp(pitch - padPitchDelta, -PITCH_LIMIT, PITCH_LIMIT);
          syncCameraRotation();
        }
      }
    }

    applyMoveInput(forward, strafe, dt);
    if (anyInput) {
      lastActivity = nowMs();
      if (hudFaded) {
        hudFaded = false;
        if (hudEl) hudEl.classList.remove('is-faded');
      }
    }
  }

  function readGamepad() {
    if (!navigator || typeof navigator.getGamepads !== 'function') return null;
    var pads;
    try {
      pads = navigator.getGamepads();
    } catch (err) {
      return null;
    }
    if (!pads) return null;
    for (var i = 0; i < pads.length; i++) {
      var pad = pads[i];
      if (pad && pad.connected && pad.axes && pad.axes.length >= 4) return pad;
    }
    return null;
  }

  function padButtonPressed(button) {
    if (!button) return false;
    if (typeof button === 'object') return !!(button.pressed || button.value > 0.5);
    return !!button;
  }

  function clickRaycastAtNdc(ndcX, ndcY) {
    if (!active || modalOpen() || isScaredActive() || !camera || !raycaster) return false;
    camera.updateMatrixWorld();
    ndcVector.set(ndcX, ndcY);
    raycaster.setFromCamera(ndcVector, camera);
    var targets = pickables.slice();
    if (groundMesh) targets.push(groundMesh);
    var hits = raycaster.intersectObjects(targets, true);
    for (var i = 0; i < hits.length; i++) {
      var obj = hits[i].object;
      var data = obj && obj.userData;
      if (!data) continue;
      if (data.type === 'seat') {
        var seatId = data.seat;
        var accepted = fireCallback('onSeatRequest', seatId);
        if (accepted === false) {
          flashStatus('Seat taken', 1400);
          return false;
        }
        if (accepted !== true) return false;
        if (sitAt(seatId)) {
          setStatusText('Seated in seat ' + seatId);
          flashStatus('Seated in seat ' + seatId, 1400);
          fireCallback('onSeatChange', seatId);
        }
        markActivity();
        return true;
      }
      if (data.type === 'ground') {
        // Seats are left only through the explicit Stand up button, never by an
        // accidental click/tap/A-press on the floor.
        return false;
      }
    }
    return false;
  }

  function clickAtClientPoint(clientX, clientY) {
    if (!canvas) return false;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    var nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    return clickRaycastAtNdc(nx, ny);
  }

  function pollGamepad() {
    var pad = active ? readGamepad() : null;
    if (!pad) {
      activeGamepad = null;
      gamepadId = null;
      gamepadSeen = false;
      return;
    }
    activeGamepad = pad;
    var id = typeof pad.index === 'number' ? pad.index : (pad.id || 0);
    if (gamepadId !== id) {
      gamepadId = id;
      gamepadSeen = false;
      gamepadPrev = {};
    }
    var buttons = pad.buttons || [];
    var pressed = {};
    var anyPressed = false;
    for (var i = 0; i < buttons.length; i++) {
      pressed[i] = padButtonPressed(buttons[i]);
      if (pressed[i]) anyPressed = true;
    }
    if (!gamepadSeen) {
      gamepadPrev = pressed;
      gamepadSeen = true;
      return;
    }
    if (anyPressed) markActivity();

    var B = Rules.GAMEPAD_BUTTON;
    if (!modalOpen()) {
      for (var j = 0; j < buttons.length; j++) {
        if (!pressed[j] || gamepadPrev[j]) continue;
        var dpadEmote = Rules.emoteForDpad(j);
        if (dpadEmote) {
          triggerEmote(dpadEmote.id);
          continue;
        }
        if (j === B.A) {
          clickRaycastAtNdc(0, 0);
        } else if (j === B.Y) {
          toggleFullscreen();
        } else if (j === B.START) {
          if (!optionsOpen) openOptions();
          markActivity();
        }
      }
    }
    gamepadPrev = pressed;
  }

  // ---------------------------------------------------------------------------
  // Remote users: yaw-facing avatar quads + backfaces, billboard labels/glow, hands
  // ---------------------------------------------------------------------------

  function getGlowTexture() {
    if (glowTexture) return glowTexture;
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var ctx = c.getContext('2d');
    if (ctx) {
      var grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.35, 'rgba(160,220,255,0.55)');
      grad.addColorStop(1, 'rgba(80,160,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    glowTexture = new THREE.CanvasTexture(c);
    return glowTexture;
  }

  function drawRemoteLabel(actor, name, speaking, emoteDef) {
    var ctx = actor.labelCanvas.getContext('2d');
    if (!ctx) return;
    var text = name || 'Guest';
    if (emoteDef) text += ' - ' + emoteDef.name;
    ctx.clearRect(0, 0, 512, 96);
    ctx.fillStyle = 'rgba(5,10,18,0.76)';
    ctx.fillRect(8, 18, 496, 60);
    ctx.strokeStyle = speaking ? '#7cc4ff' : 'rgba(170,190,215,0.45)';
    ctx.lineWidth = speaking ? 5 : 3;
    ctx.strokeRect(8, 18, 496, 60);
    ctx.fillStyle = speaking ? '#cdeaff' : '#f4f6f8';
    ctx.font = 'bold 40px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 49, 466);
    actor.labelTexture.needsUpdate = true;
    actor.labelText = text;
    actor.labelKey = (name || '') + '|' + (speaking ? 1 : 0) + '|' + (emoteDef ? emoteDef.id : 0);
  }

  function getRemoteAvatarGeo() {
    if (!remoteAvatarGeo) {
      remoteAvatarGeo = new THREE.PlaneGeometry(1, 1);
      remoteAvatarGeo.rotateY(Math.PI); // front normal points along local -Z (player forward)
    }
    return remoteAvatarGeo;
  }

  function getRemoteBackfaceMaterial() {
    if (!remoteBackfaceMaterial) {
      remoteBackfaceMaterial = new THREE.MeshBasicMaterial({
        color: 0x747b86,
        side: THREE.BackSide
      });
    }
    return remoteBackfaceMaterial;
  }

  function drawRemoteAvatar(actor, avatar, hideFlatHands) {
    var safe = AvatarApi && AvatarApi.sanitize ? AvatarApi.sanitize(avatar || {}) : (avatar || {});
    var hidden = !!hideFlatHands;
    var ctx = actor.avatarCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, actor.avatarCanvas.width, actor.avatarCanvas.height);
      if (AvatarApi && typeof AvatarApi.drawImmersiveAvatar === 'function') {
        AvatarApi.drawImmersiveAvatar(actor.avatarCanvas, safe, { showHands: !hidden });
      } else {
        ctx.fillStyle = typeof safe.shirt === 'string' ? safe.shirt : '#4f7cff';
        ctx.fillRect(42, 58, 44, 92);
        ctx.fillStyle = typeof safe.skin === 'string' ? safe.skin : '#e0ac69';
        ctx.beginPath();
        ctx.arc(64, 44, 30, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    actor.avatarTexture.needsUpdate = true;
    actor.avatarKey = JSON.stringify(safe);
    actor.avatarFlatHandsHidden = hidden;
    actor.avatarName = safe;
    var skin = typeof safe.skin === 'string' && /^#[0-9a-fA-F]{6}$/.test(safe.skin) ? safe.skin : '#e0ac69';
    actor.handMat.color.set(skin);
  }

  function createRemoteActor(id) {
    if (!remoteHandGeo) remoteHandGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    var group = new THREE.Group();
    group.userData = { type: 'remote-actor', id: id };

    // Yaw-facing avatar quad: front shows the avatar image; stacked gray backface
    // quads give a solid "back of player" view and a thin border when edge-on.
    var bodyGroup = new THREE.Group();
    group.add(bodyGroup);
    var avatarGeo = getRemoteAvatarGeo();
    var avatarCanvas = document.createElement('canvas');
    avatarCanvas.width = 128;
    avatarCanvas.height = 160;
    var avatarTexture = new THREE.CanvasTexture(avatarCanvas);
    avatarTexture.minFilter = THREE.LinearFilter;
    avatarTexture.magFilter = THREE.LinearFilter;
    var avatarMaterial = new THREE.MeshBasicMaterial({
      map: avatarTexture,
      transparent: true,
      side: THREE.FrontSide,
      depthWrite: false
    });
    var avatarMesh = new THREE.Mesh(avatarGeo, avatarMaterial);
    avatarMesh.renderOrder = 10;
    bodyGroup.add(avatarMesh);

    var backfaceMaterial = getRemoteBackfaceMaterial();
    var backfaceOffsets = [-0.045, -0.0225, 0, 0.0225, 0.045];
    var backfaces = [];
    for (var b = 0; b < backfaceOffsets.length; b++) {
      var backMesh = new THREE.Mesh(avatarGeo, backfaceMaterial);
      backMesh.rotation.y = backfaceOffsets[b];
      backMesh.renderOrder = 9;
      bodyGroup.add(backMesh);
      backfaces.push(backMesh);
    }

    var glowMaterial = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: 0x7cc4ff,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false
    });
    var glowSprite = new THREE.Sprite(glowMaterial);
    glowSprite.scale.set(1.9, 2.2, 1);
    glowSprite.position.set(0, 1.0, 0);
    glowSprite.visible = false;
    glowSprite.renderOrder = 5;
    group.add(glowSprite);

    var labelCanvas = document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 96;
    var labelTexture = new THREE.CanvasTexture(labelCanvas);
    labelTexture.minFilter = THREE.LinearFilter;
    labelTexture.magFilter = THREE.LinearFilter;
    var labelMaterial = new THREE.SpriteMaterial({
      map: labelTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    var labelSprite = new THREE.Sprite(labelMaterial);
    labelSprite.scale.set(2.2, 0.4125, 1);
    labelSprite.position.set(0, 2.1, 0);
    labelSprite.renderOrder = 30;
    group.add(labelSprite);

    var handMat = new THREE.MeshBasicMaterial({ color: 0xe0ac69 });
    var handL = new THREE.Mesh(remoteHandGeo, handMat);
    var handR = new THREE.Mesh(remoteHandGeo, handMat);
    handL.visible = false;
    handR.visible = false;
    handL.renderOrder = 15;
    handR.renderOrder = 15;
    group.add(handL);
    group.add(handR);

    scene.add(group);
    var actor = {
      id: id,
      group: group,
      bodyGroup: bodyGroup,
      avatarCanvas: avatarCanvas,
      avatarTexture: avatarTexture,
      avatarMesh: avatarMesh,
      backfaces: backfaces,
      avatarKey: null,
      avatarFlatHandsHidden: false,
      avatarName: '',
      displayName: '',
      glowSprite: glowSprite,
      labelCanvas: labelCanvas,
      labelTexture: labelTexture,
      labelSprite: labelSprite,
      labelKey: null,
      labelText: '',
      handL: handL,
      handR: handR,
      handMat: handMat,
      targetX: 0,
      targetZ: 0,
      targetYaw: 0,
      x: 0,
      z: 0,
      yaw: 0,
      first: true,
      mode: '2d',
      worldSeat: 0,
      seated: true,
      frozen: true,
      speaking: false,
      emoteId: 0,
      handsActive: false,
      handLx: -0.3,
      handLy: -0.26,
      handRx: 0.3,
      handRy: -0.26,
      centerY: 0.8,
      avatarHeight: 1.35
    };
    remoteActors[id] = actor;
    drawRemoteAvatar(actor, null, false);
    drawRemoteLabel(actor, 'Guest', false, null);
    return actor;
  }

  function removeRemoteActor(id) {
    var actor = remoteActors[id];
    if (!actor) return;
    delete remoteActors[id];
    if (actor.group && actor.group.parent) actor.group.parent.remove(actor.group);
    try {
      if (actor.avatarMesh && actor.avatarMesh.material) actor.avatarMesh.material.dispose();
      if (actor.glowSprite && actor.glowSprite.material) actor.glowSprite.material.dispose();
      if (actor.labelSprite && actor.labelSprite.material) actor.labelSprite.material.dispose();
      if (actor.avatarTexture) actor.avatarTexture.dispose();
      if (actor.labelTexture) actor.labelTexture.dispose();
      if (actor.handMat) actor.handMat.dispose();
    } catch (err) { /* ignore dispose failure */ }
  }

  function updateRemoteActorHands(actor) {
    var showHands = actor.handsActive && actor.mode !== '2d';
    actor.handL.visible = showHands;
    actor.handR.visible = showHands;
    if (!showHands) return;
    var cos = Math.cos(actor.yaw);
    var sin = Math.sin(actor.yaw);
    // Remote camera right = (cos, -sin), forward = (-sin, -cos).
    var lx;
    var ly;
    var lz;
    var rx;
    var ry;
    var rz;
    var handScale;
    if (actor.emoteId === 4) {
      // "Scared" eye cover: place both cubes over the avatar's drawn eye line on
      // the face plane (just in front of the face), not at first-person camera eye height.
      var faceEyeY = actor.centerY + actor.avatarHeight * 0.226;
      var faceForward = 0.11;
      var halfSpan = 0.16;
      lx = cos * (-halfSpan) - sin * faceForward;
      lz = -sin * (-halfSpan) - cos * faceForward;
      rx = cos * halfSpan - sin * faceForward;
      rz = -sin * halfSpan - cos * faceForward;
      ly = faceEyeY;
      ry = faceEyeY;
      handScale = 2.0;
    } else {
      var eyeY = actor.seated ? 1.32 : 1.68;
      var forward = 0.38;
      lx = cos * actor.handLx - sin * forward;
      lz = -sin * actor.handLx - cos * forward;
      rx = cos * actor.handRx - sin * forward;
      rz = -sin * actor.handRx - cos * forward;
      ly = eyeY + actor.handLy;
      ry = eyeY + actor.handRy;
      handScale = 1.0;
    }
    actor.handL.position.set(lx, ly, lz);
    actor.handR.position.set(rx, ry, rz);
    actor.handL.scale.set(handScale, handScale, handScale);
    actor.handR.scale.set(handScale, handScale, handScale);
  }

  function setRemoteUsers(users) {
    if (!scene || !window.THREE) return;
    var list = Array.isArray(users) ? users : [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var u = list[i];
      if (!u || typeof u.id !== 'string' || !u.id) continue;
      seen[u.id] = true;
      var actor = remoteActors[u.id] || createRemoteActor(u.id);

      actor.mode = u.mode === 'vr' ? 'vr' : (u.mode === 'immersive' ? 'immersive' : '2d');
      actor.frozen = actor.mode === '2d';
      actor.worldSeat = Rules.normalizeSeat(u.worldSeat);
      actor.seated = actor.mode !== '2d' && actor.worldSeat > 0;
      var name = typeof u.name === 'string' && u.name ? u.name.slice(0, 64) : 'Guest';
      actor.displayName = name;
      var speaking = !!u.speaking;
      var emoteId = Number(u.emoteId) || 0;
      var emoteDef = emoteId ? Rules.emoteById(emoteId) : null;
      if (!emoteDef) emoteId = 0;
      actor.emoteId = emoteId;
      actor.speaking = speaking;
      actor.handsActive = (!!u.hands || emoteId > 0 || actor.mode === 'vr') && actor.mode !== '2d';
      actor.handLx = finiteNumber(u.handLx, -0.3);
      actor.handLy = finiteNumber(u.handLy, -0.26);
      actor.handRx = finiteNumber(u.handRx, 0.3);
      actor.handRy = finiteNumber(u.handRy, -0.26);

      var safeAvatar = AvatarApi && AvatarApi.sanitize ? AvatarApi.sanitize(u.avatar || {}) : (u.avatar || {});
      var avatarKey = JSON.stringify(safeAvatar);
      var hideFlatHands = actor.handsActive || actor.mode === 'vr';
      if (actor.avatarKey !== avatarKey || actor.avatarFlatHandsHidden !== hideFlatHands) {
        drawRemoteAvatar(actor, safeAvatar, hideFlatHands);
      }

      var key = name + '|' + (speaking ? 1 : 0) + '|' + (emoteDef ? emoteDef.id : 0);
      if (actor.labelKey !== key) drawRemoteLabel(actor, name, speaking, emoteDef);
      actor.glowSprite.visible = speaking;
      actor.avatarMesh.material.color.setHex(speaking ? 0xd8efff : 0xffffff);

      var avatarHeight = actor.seated ? 1.35 : 1.75;
      var avatarWidth = avatarHeight * 0.8;
      var centerY = 0.08 + avatarHeight / 2;
      actor.avatarHeight = avatarHeight;
      actor.centerY = centerY;
      actor.avatarMesh.scale.set(avatarWidth, avatarHeight, 1);
      actor.avatarMesh.position.set(0, centerY, 0);
      for (var b = 0; b < actor.backfaces.length; b++) {
        actor.backfaces[b].scale.set(avatarWidth, avatarHeight, 1);
        actor.backfaces[b].position.set(0, centerY, 0);
      }
      actor.glowSprite.scale.set(avatarWidth * 1.5, avatarHeight * 1.25, 1);
      actor.glowSprite.position.set(0, centerY, 0);
      actor.labelSprite.position.set(0, 0.08 + avatarHeight + 0.34, 0);
      actor.labelSprite.scale.set(2.2, 0.4125, 1);

      var x = finiteNumber(u.x, 0);
      var z = finiteNumber(u.z, 0);
      var yaw = normalizeYawAngle(u.yaw);
      actor.targetX = x;
      actor.targetZ = z;
      actor.targetYaw = yaw;
      if (actor.first) {
        actor.first = false;
        actor.x = x;
        actor.z = z;
        actor.yaw = yaw;
        actor.group.position.set(x, 0, z);
        actor.bodyGroup.rotation.y = yaw;
        updateRemoteActorHands(actor);
      } else {
        actor.group.position.x = actor.x;
        actor.group.position.z = actor.z;
        actor.bodyGroup.rotation.y = actor.yaw;
        updateRemoteActorHands(actor);
      }
    }
    var ids = Object.keys(remoteActors);
    for (var j = 0; j < ids.length; j++) {
      if (!seen[ids[j]]) removeRemoteActor(ids[j]);
    }
  }

  function updateRemoteActors(dt) {
    var ids = Object.keys(remoteActors);
    if (!ids.length) return;
    var k = 1 - Math.exp(-Math.min(dt, 0.05) * 12);
    for (var i = 0; i < ids.length; i++) {
      var actor = remoteActors[ids[i]];
      actor.x += (actor.targetX - actor.x) * k;
      actor.z += (actor.targetZ - actor.z) * k;
      var dyaw = actor.targetYaw - actor.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      actor.yaw += dyaw * k;
      actor.group.position.x = actor.x;
      actor.group.position.z = actor.z;
      actor.bodyGroup.rotation.y = actor.yaw;
      updateRemoteActorHands(actor);
    }
  }

  function getPose() {
    if (!active || !camera) return null;
    return {
      slot: 0,
      x: camera.position.x,
      z: camera.position.z,
      yaw: yaw,
      pitch: pitch,
      handLx: leftHand ? leftHand.position.x : -0.3,
      handLy: leftHand ? leftHand.position.y : -0.26,
      handRx: rightHand ? rightHand.position.x : 0.3,
      handRy: rightHand ? rightHand.position.y : -0.26,
      hands: !!emote,
      emoteId: emote && emote.def ? emote.def.id : 0,
      emote: emote && emote.def ? emote.def.key : null,
      seat: localSeat
    };
  }

  function updateHudFade() {
    if (!hudEl) return;
    var shouldHold = optionsOpen || emoteMenuOpen || modalOpen() ||
      (emote && emote.def && emote.def.blocksCamera);
    if (shouldHold) {
      if (hudFaded) {
        hudFaded = false;
        hudEl.classList.remove('is-faded');
      }
      return;
    }
    var elapsed = nowMs() - lastActivity;
    if (elapsed > HUD_IDLE_MS && !hudFaded) {
      hudFaded = true;
      hudEl.classList.add('is-faded');
    }
  }

  function renderFrame(now) {
    if (!active) return;
    rafId = requestAnimationFrame(renderFrame);
    var dt = lastFrameTime ? Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000)) : 0.016;
    lastFrameTime = now;

    pollGamepad();
    updateControls(dt);
    updateEmote(dt);
    updateRemoteActors(dt);
    updateHudFade();
    updateVideoTexture();

    if (renderer && scene && camera) {
      if (stereoActive) {
        renderStereoFrame();
      } else {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, window.innerWidth || 1280, window.innerHeight || 720);
        renderer.render(scene, camera);
      }
    }
  }

  function resetInputState() {
    keys = {};
    activeGamepad = null;
    gamepadPrev = {};
    gamepadId = null;
    gamepadSeen = false;
    mouseDrag = null;
    touchMove = null;
    touchLook = null;
    touchStickPointer = null;
    if (stickEl) stickEl.hidden = true;
    if (stickKnobEl) stickKnobEl.style.transform = 'translate(0px, 0px)';
  }

  function identifyPointer(event) {
    var type = event.pointerType || 'mouse';
    return type;
  }

  function onSurfacePointerDown(event) {
    if (!active) return;
    if (event.pointerType === 'mouse' && typeof event.button === 'number' && event.button !== 0) return;
    var pType = identifyPointer(event);
    markActivity();
    try { surface.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }

    if (pType === 'mouse') {
      if (isPointerLockedSurface()) {
        if (typeof event.button !== 'number' || event.button === 0) clickRaycastAtNdc(0, 0);
        return;
      }
      if (shouldLockMouseLook()) {
        requestMouseLookLock(true);
        if (typeof event.button !== 'number' || event.button === 0) clickRaycastAtNdc(0, 0);
        return;
      }
      if (mouseDrag) return;
      mouseDrag = {
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        downX: event.clientX,
        downY: event.clientY,
        moved: 0
      };
      return;
    }

    var half = (window.innerWidth || 1280) / 2;
    if (event.clientX < half && !touchMove && !isScaredActive()) {
      touchMove = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        x: 0,
        y: 0,
        active: true,
        downX: event.clientX,
        downY: event.clientY,
        moved: 0
      };
      touchStickPointer = event.pointerId;
      if (stickEl) {
        stickEl.hidden = false;
        stickEl.style.left = event.clientX + 'px';
        stickEl.style.top = event.clientY + 'px';
      }
      if (stickKnobEl) stickKnobEl.style.transform = 'translate(0px, 0px)';
      return;
    }
    if (touchLook) return;
    touchLook = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      downX: event.clientX,
      downY: event.clientY,
      moved: 0
    };
  }

  function onSurfacePointerMove(event) {
    if (!active) return;
    markActivity();
    if (isPointerLockedSurface()) {
      var lockDx = finiteNumber(event.movementX, 0);
      var lockDy = finiteNumber(event.movementY, 0);
      if (lockDx !== 0 || lockDy !== 0) applyLookDelta(lockDx, lockDy, LOOK_SENS_MOUSE);
      return;
    }
    if (mouseDrag && mouseDrag.pointerId === event.pointerId) {
      var mdx = event.clientX - mouseDrag.lastX;
      var mdy = event.clientY - mouseDrag.lastY;
      mouseDrag.lastX = event.clientX;
      mouseDrag.lastY = event.clientY;
      mouseDrag.moved += Math.abs(mdx) + Math.abs(mdy);
      if (mouseDrag.moved > 3) applyLookDelta(mdx, mdy, LOOK_SENS_MOUSE);
      return;
    }
    if (touchMove && touchMove.pointerId === event.pointerId) {
      var dx = event.clientX - touchMove.startX;
      var dy = event.clientY - touchMove.startY;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > STICK_RADIUS) {
        dx = (dx / dist) * STICK_RADIUS;
        dy = (dy / dist) * STICK_RADIUS;
      }
      touchMove.x = dx / STICK_RADIUS;
      touchMove.y = dy / STICK_RADIUS;
      touchMove.moved = Math.max(touchMove.moved, dist);
      if (stickKnobEl) stickKnobEl.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
      return;
    }
    if (touchLook && touchLook.pointerId === event.pointerId) {
      var tdx = event.clientX - touchLook.lastX;
      var tdy = event.clientY - touchLook.lastY;
      touchLook.lastX = event.clientX;
      touchLook.lastY = event.clientY;
      touchLook.moved += Math.abs(tdx) + Math.abs(tdy);
      if (touchLook.moved > 3) applyLookDelta(tdx, tdy, LOOK_SENS_TOUCH);
    }
  }

  function finishPointer(event, cancelled) {
    if (!active) return;
    markActivity();
    if (isPointerLockedSurface()) return;
    if (mouseDrag && mouseDrag.pointerId === event.pointerId) {
      var drag = mouseDrag;
      mouseDrag = null;
      if (!cancelled && drag.moved < 6) {
        clickAtClientPoint(event.clientX, event.clientY);
      }
      return;
    }
    if (touchMove && touchMove.pointerId === event.pointerId) {
      var move = touchMove;
      touchMove = null;
      touchStickPointer = null;
      if (stickEl) stickEl.hidden = true;
      if (stickKnobEl) stickKnobEl.style.transform = 'translate(0px, 0px)';
      if (!cancelled && move.moved < 8) {
        clickAtClientPoint(event.clientX, event.clientY);
      }
      return;
    }
    if (touchLook && touchLook.pointerId === event.pointerId) {
      var look = touchLook;
      touchLook = null;
      if (!cancelled && look.moved < 8) {
        clickAtClientPoint(event.clientX, event.clientY);
      }
    }
  }

  function onSurfacePointerUp(event) {
    finishPointer(event, false);
  }

  function onSurfacePointerCancel(event) {
    finishPointer(event, true);
  }

  function onKeyDown(event) {
    if (!active) return;
    var target = event.target;
    var tag = target && target.tagName ? String(target.tagName).toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;
    if (modalOpen()) return;
    markActivity();
    var code = event.code || '';
    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
        code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      keys[code] = true;
      event.preventDefault();
      return;
    }
    if (code === 'KeyE') {
      if (!event.repeat) toggleOptions();
      event.preventDefault();
      return;
    }
    if (code === 'KeyF') {
      if (!event.repeat) toggleFullscreen();
      event.preventDefault();
      return;
    }
    if (code === 'Space' || event.key === ' ') {
      if (!optionsOpen && !isMobileLayout && !vrOnly && localSeat > 0) standUp();
      if (!optionsOpen) event.preventDefault();
      return;
    }
    var emoteDef = Rules.emoteForNumberKey(event.key);
    if (emoteDef) {
      if (!event.repeat) triggerEmote(emoteDef.id);
      event.preventDefault();
    } else if (event.key === '1' || event.key === '2' || event.key === '3' || event.key === '4') {
      var byKey = Rules.emoteForNumberKey(event.key);
      if (byKey && !event.repeat) triggerEmote(byKey.id);
    }
  }

  function onKeyUp(event) {
    if (!active) return;
    var code = event.code || '';
    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
        code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      keys[code] = false;
    }
  }

  function onWindowBlur() {
    resetInputState();
  }

  function onFullscreenChange() {
    updateFullscreenLabel();
    resizeRenderer();
    markActivity();
    syncMouseLookLock();
  }

  function onDocumentVisibility() {
    if (document.hidden) resetInputState();
  }

  function bindDom() {
    surface.addEventListener('pointerdown', onSurfacePointerDown);
    surface.addEventListener('pointermove', onSurfacePointerMove);
    surface.addEventListener('pointerup', onSurfacePointerUp);
    surface.addEventListener('pointercancel', onSurfacePointerCancel);
    surface.addEventListener('contextmenu', function (event) { event.preventDefault(); });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('resize', resizeRenderer);
    window.addEventListener('orientationchange', function () { setTimeout(resizeRenderer, 120); });
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('webkitpointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);
    document.addEventListener('visibilitychange', onDocumentVisibility);

    if (emoteToggle) {
      emoteToggle.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        setEmoteMenuOpen(!emoteMenuOpen);
      });
    }
    if (stopEmoteBtn) {
      stopEmoteBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        stopEmote();
      });
    }
    if (optionsToggle) {
      optionsToggle.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        if (!optionsOpen) openOptions();
        else markActivity();
      });
    }
    if (fullscreenBtn) {
      fullscreenBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        toggleFullscreen();
      });
    }
    if (standBtn) {
      standBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        standUp();
      });
    }
    if (gyroToggleBtn) {
      gyroToggleBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        if (stereoActive) disableStereoGyro();
        else enableStereoGyro();
      });
    }
    if (standHintEl) {
      standHintEl.addEventListener('pointerdown', function (event) {
        event.stopPropagation();
        markActivity();
      });
    }
    if (exitBtn) {
      exitBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        fireCallback('onExitRequest');
      });
    }
    if (optionsClose) {
      optionsClose.addEventListener('click', function (event) {
        event.stopPropagation();
        closeOptions();
      });
    }
    if (panelEls.exitFlat) {
      panelEls.exitFlat.addEventListener('click', function (event) {
        event.stopPropagation();
        markActivity();
        fireCallback('onExitRequest');
      });
    }

    var emoteButtons = document.querySelectorAll('#immersive-emote-menu [data-emote]');
    for (var i = 0; i < emoteButtons.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (event) {
          event.stopPropagation();
          var id = parseInt(btn.getAttribute('data-emote'), 10);
          triggerEmote(id);
          setEmoteMenuOpen(false);
        });
      }(emoteButtons[i]));
    }

    bindPanelAction(panelEls.mic, 'mic');
    bindPanelAction(panelEls.privacy, 'privacy');
    bindPanelAction(panelEls.quality, 'quality');
    bindPanelAction(panelEls.switchCamera, 'switch-camera');
    bindPanelAction(panelEls.stopSharing, 'stop-sharing');
    bindPanelAction(panelEls.leave, 'leave');

    var panel = q('immersive-options');
    if (panel) {
      panel.addEventListener('pointerdown', function (event) {
        event.stopPropagation();
        markActivity();
      });
    }

    updateFullscreenLabel();
  }

  function bindPanelAction(el, action) {
    if (!el) return;
    el.addEventListener('click', function (event) {
      event.stopPropagation();
      markActivity();
      fireCallback('onAction', action);
    });
  }

  function init(config) {
    cb = config || {};
    if (initialized) return;
    initialized = true;

    canvas = q('immersive-canvas');
    surface = q('immersive-touch');
    hudEl = q('immersive-hud');
    statusEl = q('immersive-status');
    hintEl = q('immersive-hint');
    stickEl = q('immersive-stick');
    stickKnobEl = q('immersive-stick-knob');
    optionsEl = q('immersive-options');
    optionsToggle = q('immersive-options-toggle');
    optionsClose = q('immersive-options-close');
    emoteMenuEl = q('immersive-emote-menu');
    emoteToggle = q('immersive-emotes-toggle');
    stopEmoteBtn = q('immersive-stop-emote');
    fullscreenBtn = q('immersive-fullscreen');
    standBtn = q('immersive-stand');
    standHintEl = q('immersive-stand-hint');
    gyroToggleBtn = q('immersive-gyro-toggle');
    exitBtn = q('immersive-exit');
    reticleEl = q('immersive-reticle');

    panelEls = {
      mic: q('imm-mic'),
      privacy: q('imm-privacy'),
      quality: q('imm-quality'),
      switchCamera: q('imm-switch-camera'),
      stopSharing: q('imm-stop-sharing'),
      leave: q('imm-leave'),
      exitFlat: q('imm-exit-flat')
    };

    if (copy) {
      fullscreenLabels.enter = copy.fullscreen || 'Fullscreen';
      fullscreenLabels.exit = copy.fullscreenExit || 'Exit fullscreen';
      if (emoteToggle) {
        emoteToggle.textContent = copy.emotes || 'Emotes';
        emoteToggle.setAttribute('aria-label', copy.emotes || 'Emotes');
      }
      if (stopEmoteBtn) {
        stopEmoteBtn.textContent = copy.stopEmote || 'Stop emote';
        stopEmoteBtn.setAttribute('aria-label', copy.stopEmote || 'Stop emote');
      }
      if (fullscreenBtn) fullscreenBtn.textContent = fullscreenLabels.enter;
      if (optionsToggle) {
        optionsToggle.textContent = copy.options || 'Options';
        optionsToggle.setAttribute('aria-label', copy.options || 'Options');
      }
      if (standBtn) {
        standBtn.textContent = copy.stand || 'Stand up';
        standBtn.setAttribute('aria-label', copy.stand || 'Stand up');
      }
      if (standHintEl) standHintEl.textContent = copy.standHint || 'Press SPACE to stand up';
      if (gyroToggleBtn) {
        gyroToggleBtn.textContent = copy.xrMode || 'XR 3DOF';
        gyroToggleBtn.setAttribute('aria-label', copy.xrMode || 'XR 3DOF');
      }
      if (exitBtn) {
        exitBtn.textContent = copy.exitFlat || 'Flat 2D';
        exitBtn.setAttribute('aria-label', copy.exitFlat || 'Flat 2D');
      }
      if (optionsClose) {
        optionsClose.textContent = 'X';
        optionsClose.setAttribute('aria-label', copy.closeOptions || 'Close options');
      }
      var title = q('immersive-options-title');
      if (title) title.textContent = copy.options || 'Options';
      if (panelEls.exitFlat) panelEls.exitFlat.textContent = copy.exitFlat || 'Flat 2D';
      if (hintEl && copy.immersiveHintDesktop) hintEl.textContent = copy.immersiveHintDesktop;
      var emoteButtons = document.querySelectorAll('#immersive-emote-menu [data-emote]');
      for (var i = 0; i < emoteButtons.length; i++) {
        var eid = parseInt(emoteButtons[i].getAttribute('data-emote'), 10);
        var def = Rules.emoteById(eid);
        var label = def ? (def.id + ' ' + def.name) : '';
        emoteButtons[i].textContent = label;
        emoteButtons[i].setAttribute('aria-label', label);
      }
    }

    if (canvas && surface && hudEl) bindDom();
    refreshPrefs();
    updateHands(0, false);
    updateGyroUi();
  }

  function enter(options) {
    var opts = options || {};
    if (!initialized) init({});
    if (!canvas || !surface) return false;
    if (!buildScene()) return false;

    refreshPrefs();
    disableStereoGyro();
    roll = 0;
    var overlay = q('immersive');
    if (overlay) overlay.hidden = false;
    document.body.classList.add('in-immersive');
    active = true;
    isMobileLayout = !!opts.mobile;
    vrOnly = !!opts.vrOnly;
    setAvatar(opts.avatar || null);
    setVideoElement(opts.videoElement || null);

    localSeat = Rules.normalizeSeat(opts.localSeat);
    if (localSeat > 0 && !Rules.seatById(localSeat)) localSeat = 0;
    updateStandUi();
    updateGyroUi();
    if (stopEmoteBtn) stopEmoteBtn.hidden = true;
    var initialPos = opts.position;
    if (localSeat > 0 && Rules.seatById(localSeat)) {
      applySeatPose();
    } else {
      camera.position.set(
        initialPos && isFinite(initialPos.x) ? initialPos.x : 0,
        1.68,
        initialPos && isFinite(initialPos.z) ? initialPos.z : 9.6
      );
      yaw = initialPos && isFinite(initialPos.yaw) ? initialPos.yaw : 0;
      pitch = 0;
      syncCameraRotation();
    }
    emote = null;
    updateHands(0, false);
    if (opts.occupiedSeats) setSeatStates(opts.occupiedSeats, localSeat);
    else updateSeatVisuals();
    if (exitBtn) exitBtn.hidden = vrOnly;
    if (panelEls.exitFlat) panelEls.exitFlat.hidden = vrOnly;
    resetInputState();
    setEmoteMenuOpen(false);
    setOptionsOpen(false);
    hudFaded = false;
    if (hudEl) hudEl.classList.remove('is-faded');
    if (hintEl) {
      var hintText = opts.mobile
        ? (copy && copy.immersiveHintTouch)
        : (copy && copy.immersiveHintDesktop);
      hintEl.textContent = hintText || '';
    }
    lastActivity = nowMs();
    lastFrameTime = 0;
    resizeRenderer();
    updateFullscreenLabel();
    setStatusText(opts.initialStatus || (localSeat > 0 ? 'Seated in seat ' + localSeat : 'Standing'));
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(renderFrame);
    return true;
  }

  function exit() {
    if (!active) return;
    active = false;
    disableStereoGyro();
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    resetInputState();
    setEmoteMenuOpen(false);
    setOptionsOpen(false);
    emote = null;
    releaseMouseLookLock();
    if (stopEmoteBtn) stopEmoteBtn.hidden = true;
    if (statusFlashTimer) {
      clearTimeout(statusFlashTimer);
      statusFlashTimer = null;
    }
    if (hudEl) hudEl.classList.remove('is-faded');
    hudFaded = false;
    var overlay = q('immersive');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('in-immersive');
    updateStandUi();
    if (standHintEl) standHintEl.hidden = true;
    activeGamepad = null;
    if (renderer && camera) renderer.render(scene, camera);
  }

  function getState() {
    return {
      active: active,
      webgl: !!renderer,
      seat: localSeat,
      emote: emote && emote.def ? emote.def.key : null,
      cameraBlocked: isScaredActive(),
      position: camera ? { x: camera.position.x, y: camera.position.y, z: camera.position.z } : null,
      yaw: yaw,
      pitch: pitch,
      roll: roll,
      stereoActive: stereoActive,
      gyroActive: gyroActive,
      gyroSupported: supportsGyroOrientation(),
      gyroToggleVisible: !!(gyroToggleBtn && !gyroToggleBtn.hidden),
      optionsOpen: optionsOpen,
      emoteMenuOpen: emoteMenuOpen,
      hudFaded: hudFaded,
      videoReady: !!videoEl && videoEl.readyState >= 2,
      videoElementId: videoEl ? videoEl.id : null,
      usingPlaceholder: usingPlaceholder !== videoTexture,
      seatCount: seatMetas.length,
      vrOnly: vrOnly,
      mobile: isMobileLayout,
      prefs: {
        moveDeadzone: localPrefs.moveDeadzone,
        lookDeadzone: localPrefs.lookDeadzone
      },
      fullscreen: isFullscreenActive(),
      pointerLocked: isPointerLockedSurface(),
      mouseLookFullscreen: shouldLockMouseLook(),
      stopEmoteVisible: !!(stopEmoteBtn && !stopEmoteBtn.hidden),
      standVisible: !!(standBtn && !standBtn.hidden),
      standHintVisible: !!(standHintEl && !standHintEl.hidden),
      gamepadConnected: !!activeGamepad,
      remoteCount: Object.keys(remoteActors).length,
      remoteUsers: (function () {
        var list = [];
        var ids = Object.keys(remoteActors);
        for (var i = 0; i < ids.length; i++) {
          var actor = remoteActors[ids[i]];
          var emoteDef = actor.emoteId ? Rules.emoteById(actor.emoteId) : null;
          list.push({
            id: actor.id,
            name: actor.displayName,
            label: actor.labelText,
            mode: actor.mode,
            frozen: actor.frozen,
            seated: actor.seated,
            worldSeat: actor.worldSeat,
            speaking: actor.speaking,
            emote: emoteDef ? emoteDef.key : null,
            emoteId: actor.emoteId,
            hands: actor.handsActive,
            flatHandsHidden: actor.avatarFlatHandsHidden,
            backfaceCount: actor.backfaces ? actor.backfaces.length : 0,
            facingYaw: actor.bodyGroup ? actor.bodyGroup.rotation.y : actor.yaw,
            x: actor.targetX,
            z: actor.targetZ,
            yaw: actor.targetYaw,
            handLx: actor.handLx,
            handLy: actor.handLy,
            handRx: actor.handRx,
            handRy: actor.handRy,
            handWorld: {
              lx: actor.handL.position.x,
              ly: actor.handL.position.y,
              lz: actor.handL.position.z,
              rx: actor.handR.position.x,
              ry: actor.handR.position.y,
              rz: actor.handR.position.z,
              scale: actor.handL.scale.x
            }
          });
        }
        return list;
      })()
    };
  }

  function projectSeat(seatId) {
    var seat = Rules.seatById(seatId);
    if (!seat || !camera || !window.THREE) return null;
    camera.updateMatrixWorld();
    var v = new THREE.Vector3(seat.x, 0.95, seat.z + 0.08).project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * (window.innerWidth || 1280),
      y: (-v.y * 0.5 + 0.5) * (window.innerHeight || 720),
      inFront: v.z < 1 && v.z > -1
    };
  }

  window.ComsitImmersive = {
    init: init,
    enter: enter,
    exit: exit,
    isActive: function () { return active; },
    setAvatar: setAvatar,
    setVideoElement: setVideoElement,
    setPanel: setPanel,
    setStatus: setStatusText,
    flashStatus: flashStatus,
    setSeatStates: setSeatStates,
    sitAt: sitAt,
    standUp: standUp,
    triggerEmote: triggerEmote,
    stopEmote: stopEmote,
    openOptions: openOptions,
    closeOptions: closeOptions,
    toggleOptions: toggleOptions,
    toggleFullscreen: toggleFullscreen,
    refreshPrefs: refreshPrefs,
    getPrefs: function () { return localPrefs; },
    getState: getState,
    getPose: getPose,
    setRemoteUsers: setRemoteUsers,
    projectSeat: projectSeat
  };
}());
