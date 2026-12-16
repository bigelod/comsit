(function () {
  'use strict';

  function supportsDisplayCapture() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
    if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') return false;
    if (typeof window !== 'undefined' && window.isSecureContext === false) return false;
    return true;
  }

  // Firefox ignores getDisplayMedia audio=true; Safari desktop also lacks
  // reliable display audio capture. Chromium-based browsers can capture at least tab audio.
  function supportsDisplayAudio() {
    if (typeof navigator === 'undefined') return false;
    var ua = navigator.userAgent || '';
    if (/Firefox\//i.test(ua)) return false;
    if (/Safari\//i.test(ua) && !/Chrome|Chromium|Edg|OPR|CriOS|FxiOS/i.test(ua)) return false;
    return /Chrome\//i.test(ua) || /Chromium\//i.test(ua) || /Edg\//i.test(ua);
  }

  // On Windows and ChromeOS Chromium can capture whole-screen audio; on Linux/macOS
  // Chromium only captures audio for browser tab shares.
  function supportsSystemDisplayAudio() {
    if (typeof navigator === 'undefined') return false;
    var ua = navigator.userAgent || '';
    var platform = navigator.platform || '';
    if (/CrOS/i.test(ua) || /Windows/i.test(ua) || /Win32|Win64/i.test(platform)) return true;
    return false;
  }

  function supportsCameraCapture() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return false;
    if (typeof navigator.mediaDevices.getUserMedia !== 'function') return false;
    if (typeof window !== 'undefined' && window.isSecureContext === false) return false;
    return true;
  }

  function supportsMicCapture() {
    return supportsCameraCapture();
  }

  function isMobileLike() {
    if (typeof navigator === 'undefined') return false;
    var ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
    if (navigator.userAgentData && navigator.userAgentData.mobile) return true;
    if (/Macintosh/i.test(ua) && navigator.maxTouchPoints && navigator.maxTouchPoints > 1) return true;
    return false;
  }

  // Camera is host-only and only for mobile devices, where system screen capture is not
  // available in the browser. Desktop never uses the camera fallback.
  function captureMode() {
    if (isMobileLike() && supportsCameraCapture()) return 'camera';
    if (supportsDisplayCapture()) return 'screen';
    return null;
  }

  function supportsHosting() {
    return captureMode() !== null;
  }

  function makeFailure(code) {
    var err = new Error(code || 'capture-failed');
    err.code = code || 'capture-failed';
    return err;
  }

  function stopStream(stream) {
    if (!stream || typeof stream.getTracks !== 'function') return;
    var tracks = stream.getTracks();
    for (var i = 0; i < tracks.length; i++) {
      try {
        tracks[i].stop();
      } catch (err) {
        /* already stopped */
      }
    }
  }

  function liveVideoTrack(stream) {
    if (!stream || typeof stream.getVideoTracks !== 'function') return null;
    var tracks = stream.getVideoTracks();
    for (var i = 0; i < tracks.length; i++) {
      if (tracks[i].readyState === 'live') return tracks[i];
    }
    return null;
  }

  function hasDimensions(track) {
    if (!track || typeof track.getSettings !== 'function') return false;
    try {
      var settings = track.getSettings();
      return settings.width > 0 && settings.height > 0;
    } catch (err) {
      return false;
    }
  }

  function supportsFrameCallback() {
    if (typeof document === 'undefined') return false;
    try {
      var probe = document.createElement('video');
      return typeof probe.requestVideoFrameCallback === 'function';
    } catch (err) {
      return false;
    }
  }

  // Resolves true once the track produces a frame, false on timeout.
  // Used when requestVideoFrameCallback is available; without it the caller accepts a live
  // track with valid dimensions (RK-21) instead of failing on a slow/static first frame.
  function waitForFrame(stream, timeoutMs) {
    return new Promise(function (resolve) {
      var video = document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden', 'true');
      video.style.position = 'fixed';
      video.style.left = '-9999px';
      video.style.width = '2px';
      video.style.height = '2px';
      video.style.opacity = '0';
      document.body.appendChild(video);
      video.srcObject = stream;

      var finished = false;
      var timer = setTimeout(function () {
        finish(false);
      }, timeoutMs);

      function cleanup() {
        clearTimeout(timer);
        try {
          video.pause();
        } catch (err) {
          /* ignore */
        }
        video.srcObject = null;
        if (video.parentNode) video.parentNode.removeChild(video);
      }

      function finish(ok) {
        if (finished) return;
        finished = true;
        cleanup();
        resolve(ok);
      }

      function onFrame() {
        finish(true);
      }

      var playing = video.play();
      if (playing && typeof playing.catch === 'function') {
        playing.catch(function () {
          /* muted autoplay is normally allowed; a frame callback decides */
        });
      }

      if (typeof video.requestVideoFrameCallback === 'function') {
        video.requestVideoFrameCallback(function () {
          finish(true);
        });
      }

      video.addEventListener('loadeddata', function () {
        if (video.videoWidth > 0 && video.videoHeight > 0) onFrame();
      });
      video.addEventListener('canplay', function () {
        if (video.videoWidth > 0 && video.videoHeight > 0) onFrame();
      });
    });
  }

  // Content audio is best-effort (D-004). Try video+audio first; if the combined request is
  // rejected for a non-user-cancel reason, fall back to video-only so a capable host is not
  // blocked by audio constraints.
  function requestDisplayStream() {
    var videoConstraints = { frameRate: { ideal: 30, max: 60 } };
    return Promise.resolve().then(function () {
      return navigator.mediaDevices.getDisplayMedia({
        video: videoConstraints,
        audio: true
      });
    }).catch(function (err) {
      var name = err && err.name;
      if (name === 'NotAllowedError' || name === 'AbortError' || name === 'SecurityError') {
        throw err;
      }
      return navigator.mediaDevices.getDisplayMedia({
        video: videoConstraints,
        audio: false
      });
    });
  }

  function cameraConstraints(facing, exact) {
    return {
      video: {
        facingMode: exact ? { exact: facing } : facing,
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 60 }
      },
      audio: false
    };
  }

  function isPermissionError(err) {
    var name = err && err.name;
    return name === 'NotAllowedError' || name === 'AbortError' || name === 'SecurityError';
  }

  function requestCameraStream(facingMode, exact) {
    var facing = facingMode === 'environment' ? 'environment' : 'user';
    return Promise.resolve().then(function () {
      return navigator.mediaDevices.getUserMedia(cameraConstraints(facing, exact === true));
    }).catch(function (err) {
      if (isPermissionError(err)) throw err;
      if (exact === true) {
        // Retry with an ideal facing preference (some devices reject exact constraints).
        return navigator.mediaDevices.getUserMedia(cameraConstraints(facing, false));
      }
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    });
  }

  function requestCaptureStream(mode) {
    if (mode === 'camera') {
      return requestCameraStream('user').then(function (stream) {
        return { stream: stream, mode: 'camera' };
      });
    }
    return requestDisplayStream().then(function (stream) {
      return { stream: stream, mode: 'screen' };
    });
  }

  function validateCapture(capture) {
    var stream = capture.stream;
    var track = liveVideoTrack(stream);
    if (!track || !hasDimensions(track)) {
      stopStream(stream);
      throw makeFailure('no-live-video');
    }
    var frameConfirmed = supportsFrameCallback();
    return waitForFrame(stream, frameConfirmed ? 2000 : 600).then(function (sawFrame) {
      if (track.readyState !== 'live') {
        stopStream(stream);
        throw makeFailure('no-live-track');
      }
      if (frameConfirmed && !sawFrame) {
        stopStream(stream);
        throw makeFailure('no-frame');
      }
      return { stream: stream, track: track, mode: capture.mode };
    });
  }

  // Gate 1: local-only host self-check. No server call happens here.
  function selfCheck() {
    return Promise.resolve().then(function () {
      var mode = captureMode();
      if (!mode) throw makeFailure('unsupported');
      return requestCaptureStream(mode);
    }).then(validateCapture);
  }

  // Used by a mobile camera host to switch between front ('user') and back ('environment').
  // Stop the old camera stream before calling this on devices that allow only one open camera.
  function openCameraStream(facingMode, exact) {
    return Promise.resolve().then(function () {
      if (!supportsCameraCapture()) throw makeFailure('unsupported');
      return requestCameraStream(facingMode || 'user', exact !== false);
    }).then(function (stream) {
      return validateCapture({ stream: stream, mode: 'camera' });
    });
  }

  function requestMicStream() {
    var constraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    };
    return Promise.resolve().then(function () {
      if (!supportsMicCapture()) throw makeFailure('unsupported');
      return navigator.mediaDevices.getUserMedia(constraints);
    }).catch(function (err) {
      var name = err && err.name;
      if (name === 'NotAllowedError' || name === 'AbortError' || name === 'SecurityError') {
        throw err;
      }
      if (!supportsMicCapture()) throw err;
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    });
  }

  window.ComsitMedia = {
    supportsDisplayCapture: supportsDisplayCapture,
    supportsDisplayAudio: supportsDisplayAudio,
    supportsSystemDisplayAudio: supportsSystemDisplayAudio,
    isMobileDevice: isMobileLike,
    supportsCameraCapture: supportsCameraCapture,
    supportsMicCapture: supportsMicCapture,
    supportsHosting: supportsHosting,
    captureMode: captureMode,
    selfCheck: selfCheck,
    openCameraStream: openCameraStream,
    requestMicStream: requestMicStream,
    stopStream: stopStream,
    liveVideoTrack: liveVideoTrack
  };
}());
