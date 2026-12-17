(function () {
  'use strict';

  var copy = window.Comsit.copy;
  var Avatar = window.Comsit.avatar;

  function $(id) {
    return document.getElementById(id);
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function init() {
    document.title = copy.appTitle;
    setText('app-title', copy.appTitle);
    setText('tagline', copy.tagline);
    setText('avatar-summary', copy.avatarTitle);
    setText('immersive-preview-label', copy.immersivePreview);
    setText('avatar-randomize', copy.randomizeAvatar);
    setText('remember-label', copy.rememberLabel);
    setText('name-label', copy.nameLabel);
    setText('room-label', copy.roomLabel);
    setText('code-label', copy.codeLabel);
    setCodeVisible(false);
    setText('field-hint', copy.fieldHint);
    setText('join', copy.join);
    setText('host-test-text', copy.testHosting);
    setText('test-host', copy.test);
    setText('decline-host', copy.testDecline);
    setText('host-audio-warning-text', copy.hostAudioWarning);
    setText('host-anyway', copy.hostAnyway);
    setText('host-audio-cancel', copy.hostAudioCancel);
    setText('guest-waiting', copy.waitingForHost);
    setText('guest-paused-text', copy.hostPaused);
    setText('confirm-yes', copy.confirmYes);
    setText('confirm-no', copy.confirmNo);
    setText('roster-title', copy.rosterTitle);
    setText('quality', copy.quality480);
    setText('switch-camera', copy.switchCamera);
    setText('host-fullscreen', copy.fullscreen);
    setText('guest-fullscreen', copy.fullscreen);
    setText('host-mic', copy.micOff);
    setText('guest-mic', copy.micOff);
    setText('privacy', copy.privacyOff);
    setText('stop-sharing', copy.stopSharing);
    setText('leave', copy.leave);
    setText('host-immersive', copy.enterImmersive);
    setText('guest-immersive', copy.enterImmersive);
    setText('control-prefs-summary', copy.controlPrefsTitle);
    setText('pref-move-label', copy.moveDeadzoneLabel);
    setText('pref-look-label', copy.lookDeadzoneLabel);
    setText('pref-controls-hint', copy.controlPrefsHint);
    setText('portrait-text', copy.rotate);
    setText('portrait-continue', copy.portraitContinue);
    setText('legal-rights', copy.legalRights);
    setText('legal-terms', copy.legalTerms);
    setText('legal-abuse-label', copy.legalAbuse);
    setText('open-source-text', copy.openSourceNotice);
    setText('open-source-link', copy.openSourceLink);
    var repoLink = $('open-source-link');
    if (repoLink) {
      repoLink.href = copy.repoUrl || 'https://github.com/bigelod/comsit';
      repoLink.setAttribute('aria-label', copy.openSourceLink + ' (opens in a new tab)');
    }
    var abuseLink = $('legal-abuse');
    if (abuseLink) {
      abuseLink.textContent = copy.legalAbuseEmail;
      abuseLink.href = 'mailto:' + copy.legalAbuseEmail;
    }
    setText('status', '');
    setText('room-status', '');
    setText('form-error', '');
  }

  // Called synchronously inside the Join/Test gesture so strict mobile autoplay
  // policies can treat that press as approval to play the guest video later.
  function primeGuestVideoPlayback() {
    var video = $('guest-video');
    if (video) {
      try {
        video.muted = true;
        video.autoplay = true;
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        var playing = video.play();
        if (playing && playing.catch) playing.catch(function () { /* no source yet */ });
      } catch (err) {
        /* ignore */
      }
    }
    var audio = $('guest-audio');
    if (audio) {
      try {
        var ap = audio.play();
        if (ap && ap.catch) ap.catch(function () { /* no source yet */ });
      } catch (err2) {
        /* ignore */
      }
    }
    if (window.ComsitAudio && typeof window.ComsitAudio.unlock === 'function') {
      window.ComsitAudio.unlock();
    }
  }

  function bind(handlers) {
    $('join-form').addEventListener('submit', function (event) {
      event.preventDefault();
      primeGuestVideoPlayback();
      handlers.onJoin();
    });
    $('test-host').addEventListener('click', function () {
      primeGuestVideoPlayback();
      handlers.onTestHost();
    });
    $('decline-host').addEventListener('click', handlers.onDeclineHost);
    $('host-anyway').addEventListener('click', handlers.onHostAnyway);
    $('host-audio-cancel').addEventListener('click', handlers.onHostAudioCancel);
    $('remember-prefs').addEventListener('change', function () {
      if (typeof handlers.onRememberChange === 'function') {
        handlers.onRememberChange($('remember-prefs').checked);
      }
    });
    $('name').addEventListener('change', function () {
      if (typeof handlers.onNameChange === 'function') {
        handlers.onNameChange($('name').value);
      }
    });
    $('portrait-continue').addEventListener('click', function () {
      if (typeof handlers.onPortraitContinue === 'function') {
        handlers.onPortraitContinue();
      }
    });
    $('toggle-code').addEventListener('click', toggleCodeVisibility);
    $('confirm-yes').addEventListener('click', function () {
      if (typeof handlers.onConfirmYes === 'function') handlers.onConfirmYes();
    });
    $('confirm-no').addEventListener('click', function () {
      if (typeof handlers.onConfirmNo === 'function') handlers.onConfirmNo();
    });
    document.addEventListener('keydown', function (event) {
      var dialog = $('confirm-dialog');
      if (!dialog || dialog.hidden) return;
      if (event.key === 'Escape' && typeof handlers.onConfirmNo === 'function') {
        handlers.onConfirmNo();
      }
    });
    $('leave').addEventListener('click', handlers.onLeave);
    $('stop-sharing').addEventListener('click', handlers.onStopSharing);
    $('quality').addEventListener('click', handlers.onQuality);
    $('switch-camera').addEventListener('click', handlers.onSwitchCamera);
    $('host-mic').addEventListener('click', handlers.onToggleHostMic);
    $('guest-mic').addEventListener('click', handlers.onToggleGuestMic);
    $('privacy').addEventListener('click', handlers.onPrivacy);
    $('host-fullscreen').addEventListener('click', function () {
      toggleFullscreen($('preview'));
    });
    $('guest-fullscreen').addEventListener('click', function () {
      toggleFullscreen($('guest-video'));
    });
    $('host-immersive').addEventListener('click', function () {
      if (typeof handlers.onEnterImmersive === 'function') handlers.onEnterImmersive();
    });
    $('guest-immersive').addEventListener('click', function () {
      if (typeof handlers.onEnterImmersive === 'function') handlers.onEnterImmersive();
    });
    $('pref-move-deadzone').addEventListener('input', onDeadzoneInput);
    $('pref-look-deadzone').addEventListener('input', onDeadzoneInput);
  }

  function onDeadzoneInput() {
    var prefs = readDeadzoneInputs();
    setDeadzoneControls(prefs);
    if (window.ComsitImmersive && typeof window.ComsitImmersive.refreshPrefs === 'function') {
      window.ComsitImmersive.refreshPrefs();
    }
    if (window.Comsit && window.Comsit.controlPrefs) {
      window.Comsit.controlPrefs.save(prefs);
    }
  }

  function readDeadzoneInputs() {
    var move = parseFloat($('pref-move-deadzone') ? $('pref-move-deadzone').value : '0.2');
    var look = parseFloat($('pref-look-deadzone') ? $('pref-look-deadzone').value : '0.2');
    return {
      moveDeadzone: isFinite(move) ? move : 0.2,
      lookDeadzone: isFinite(look) ? look : 0.2
    };
  }

  function formatDeadzone(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    return Math.round(n * 100) + '%';
  }

  function setDeadzoneControls(prefs) {
    var p = prefs || { moveDeadzone: 0.2, lookDeadzone: 0.2 };
    var move = $('pref-move-deadzone');
    var look = $('pref-look-deadzone');
    if (move) move.value = String(p.moveDeadzone);
    if (look) look.value = String(p.lookDeadzone);
    setText('pref-move-value', formatDeadzone(p.moveDeadzone));
    setText('pref-look-value', formatDeadzone(p.lookDeadzone));
  }

  function toggleFullscreen(video) {
    if (!video) return;
    var fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement;
    if (fullscreenElement) {
      if (typeof document.exitFullscreen === 'function') {
        var p = document.exitFullscreen();
        if (p && p.catch) p.catch(function () { /* ignore */ });
      } else if (typeof document.webkitExitFullscreen === 'function') {
        document.webkitExitFullscreen();
      }
      return;
    }
    if (typeof video.requestFullscreen === 'function') {
      var req = video.requestFullscreen();
      if (req && req.catch) req.catch(function () { /* ignore */ });
    } else if (typeof video.webkitRequestFullscreen === 'function') {
      video.webkitRequestFullscreen();
    } else if (typeof video.webkitEnterFullscreen === 'function') {
      video.webkitEnterFullscreen();
    }
  }

  function setStatus(text) {
    setText('status', text || '');
  }

  function setRoomStatus(text) {
    setText('room-status', text || '');
  }

  function setFormError(text) {
    setText('form-error', text || '');
  }

  function markInvalid(ids) {
    clearInvalid();
    var list = Array.isArray(ids) ? ids : [];
    for (var i = 0; i < list.length; i++) {
      var el = $(list[i]);
      if (el) el.setAttribute('aria-invalid', 'true');
    }
  }

  function clearInvalid() {
    var ids = ['name', 'room', 'code'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (el) el.removeAttribute('aria-invalid');
    }
  }

  function focusFirstInvalid() {
    var ids = ['name', 'room', 'code'];
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (el && el.getAttribute('aria-invalid') === 'true') {
        el.focus();
        return;
      }
    }
  }

  function setBusy(busy) {
    var join = $('join');
    if (join) join.disabled = !!busy;
    var test = $('test-host');
    if (test) test.disabled = !!busy;
  }

  function showTitle() {
    document.body.classList.remove('in-room');
    $('title-screen').hidden = false;
    $('room-screen').hidden = true;
  }

  function showRoomScreen() {
    document.body.classList.add('in-room');
    $('title-screen').hidden = true;
    $('room-screen').hidden = false;
  }

  function showHostArea(show) {
    $('host-area').hidden = !show;
  }

  function showGuestArea(show) {
    $('guest-area').hidden = !show;
  }

  function showHostTest(show) {
    $('host-test').hidden = !show;
  }

  function showSwitchCamera(show) {
    var button = $('switch-camera');
    if (button) button.hidden = !show;
  }

  function ignorePortrait(ignore) {
    if (ignore) document.body.classList.add('ignore-portrait');
    else document.body.classList.remove('ignore-portrait');
  }

  function setCodeVisible(visible) {
    var input = $('code');
    var toggle = $('toggle-code');
    if (!input || !toggle) return;
    input.type = visible ? 'text' : 'password';
    toggle.className = 'code-toggle' + (visible ? ' is-visible' : '');
    toggle.setAttribute('aria-pressed', visible ? 'true' : 'false');
    toggle.setAttribute('aria-label', visible ? copy.hideCode : copy.showCode);
  }

  function toggleCodeVisibility() {
    var input = $('code');
    if (!input) return;
    setCodeVisible(input.type === 'password');
  }

  function setMobileDevice(isMobile) {
    if (isMobile) document.body.classList.add('mobile-device');
    else document.body.classList.remove('mobile-device');
  }

  function showHostAudioWarning(show) {
    var panel = $('host-audio-warning');
    if (panel) panel.hidden = !show;
  }

  function showHostAudioStatus(show, text) {
    var el = $('host-audio-status');
    if (!el) return;
    el.textContent = show ? (text || '') : '';
    el.hidden = !show;
  }

  function setHostPaused(paused) {
    var overlay = $('guest-paused');
    if (!overlay) return;
    overlay.hidden = !paused;
  }

  var confirmReturnFocus = null;

  function showConfirmDialog(text) {
    var dialog = $('confirm-dialog');
    if (!dialog) return;
    confirmReturnFocus = document.activeElement || null;
    setText('confirm-text', text || '');
    dialog.hidden = false;
    var no = $('confirm-no');
    if (no && typeof no.focus === 'function') no.focus();
  }

  function hideConfirmDialog() {
    var dialog = $('confirm-dialog');
    if (!dialog) return;
    dialog.hidden = true;
    if (confirmReturnFocus && typeof confirmReturnFocus.focus === 'function') {
      try { confirmReturnFocus.focus(); } catch (err) { /* ignore */ }
    }
    confirmReturnFocus = null;
  }

  function renderRoster(peers, selfId, options) {
    var ul = $('roster');
    if (!ul) return;
    while (ul.firstChild) ul.removeChild(ul.firstChild);

    var opts = options || {};
    var list = Array.isArray(peers) ? peers : [];
    for (var i = 0; i < list.length; i++) {
      var peer = list[i];
      var li = document.createElement('li');
      if (Avatar) {
        var avatarCanvas = document.createElement('canvas');
        avatarCanvas.className = 'avatar-small';
        avatarCanvas.width = 36;
        avatarCanvas.height = 36;
        Avatar.drawAvatar(avatarCanvas, peer.avatar || Avatar.defaults());
        li.appendChild(avatarCanvas);
      }
      var name = document.createElement('span');
      name.textContent = peer.displayName || peer.name || '';
      li.appendChild(name);

      var tags = [];
      if (peer.seat === 0) tags.push(copy.hostTag);
      if (peer.id === selfId) tags.push(copy.youTag);
      if (tags.length > 0) {
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = ' (' + tags.join(', ') + ')';
        li.appendChild(tag);
      }

      li.setAttribute('data-peer-id', peer.id || '');
      if (opts.speaking && opts.speaking[peer.id]) {
        li.className = 'speaking';
      }

      if (opts.canHide && peer.seat !== 0) {
        var hideButton = document.createElement('button');
        hideButton.type = 'button';
        hideButton.className = 'button small danger';
        hideButton.textContent = copy.hide;
        if (typeof opts.onHide === 'function') {
          hideButton.setAttribute('aria-label', copy.hide + ' ' + (peer.displayName || peer.name || ''));
          hideButton.addEventListener('click', (function (peerId) {
            return function () { opts.onHide(peerId); };
          }(peer.id)));
        }
        li.appendChild(hideButton);
      }
      ul.appendChild(li);
    }
  }

  function setPreviewStream(stream) {
    var video = $('preview');
    if (!video) return;
    if (stream) {
      video.srcObject = stream;
      var playing = video.play();
      if (playing && playing.catch) playing.catch(function () { /* muted autoplay should work */ });
    } else {
      try { video.pause(); } catch (err) { /* ignore */ }
      video.srcObject = null;
    }
  }

  function setGuestVideoStream(stream) {
    var video = $('guest-video');
    var waiting = $('guest-waiting');
    var fullscreen = $('guest-fullscreen');
    if (!video) return;
    if (stream) {
      if (waiting) waiting.hidden = true;
      video.hidden = false;
      if (fullscreen) fullscreen.hidden = false;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.srcObject = stream;
      var playing = video.play();
      if (playing && playing.catch) playing.catch(function () {
        /* Retry once on the next user gesture if a strict autoplay policy blocks it. */
        var retry = function () {
          var current = $('guest-video');
          if (current && current.srcObject) {
            var p = current.play();
            if (p && p.catch) p.catch(function () { /* ignore */ });
          }
        };
        document.addEventListener('pointerdown', retry, { once: true });
        document.addEventListener('touchstart', retry, { once: true });
      });
    } else {
      try { video.pause(); } catch (err) { /* ignore */ }
      video.srcObject = null;
      video.hidden = true;
      if (fullscreen) fullscreen.hidden = true;
      if (waiting) waiting.hidden = false;
    }
  }

  function setGuestAudioStream(stream) {
    var audio = $('guest-audio');
    if (!audio) return;
    if (stream) {
      audio.srcObject = stream;
      audio.hidden = false;
      var playing = audio.play();
      if (playing && playing.catch) playing.catch(function () {
        var retry = function () {
          var current = $('guest-audio');
          if (current && current.srcObject) {
            var p = current.play();
            if (p && p.catch) p.catch(function () { /* ignore */ });
          }
        };
        document.addEventListener('pointerdown', retry, { once: true });
        document.addEventListener('touchstart', retry, { once: true });
      });
    } else {
      try { audio.pause(); } catch (err) { /* ignore */ }
      audio.srcObject = null;
      audio.hidden = true;
    }
  }

  function setButtonText(id, text) {
    setText(id, text || '');
  }

  function setImmersionButtonText(text) {
    setText('host-immersive', text || copy.enterImmersive);
    setText('guest-immersive', text || copy.enterImmersive);
  }

  function showImmersionButtons(show) {
    var hostBtn = $('host-immersive');
    var guestBtn = $('guest-immersive');
    if (hostBtn) hostBtn.hidden = !show;
    if (guestBtn) guestBtn.hidden = !show;
  }

  function setSpeaking(peerId, speaking) {
    var ul = $('roster');
    if (!ul || !peerId) return;
    var items = ul.querySelectorAll('li');
    for (var i = 0; i < items.length; i++) {
      if (items[i].getAttribute('data-peer-id') === peerId) {
        if (speaking) items[i].className = 'speaking';
        else items[i].className = '';
      }
    }
  }

  function setQualityLabel(text) {
    setText('quality', text || copy.quality);
  }

  function readFields() {
    return {
      name: $('name').value,
      room: $('room').value,
      code: $('code').value
    };
  }

  function clearRoomCode() {
    var room = $('room');
    var code = $('code');
    if (room) room.value = '';
    if (code) code.value = '';
    setCodeVisible(false);
    clearInvalid();
    if (room) room.focus();
  }

  function setNameValue(name) {
    var input = $('name');
    if (input) input.value = name || '';
  }

  function setRememberChecked(remember) {
    var box = $('remember-prefs');
    if (box) box.checked = !!remember;
  }

  function isRememberChecked() {
    var box = $('remember-prefs');
    return !box || box.checked !== false;
  }

  function setAvatarControl(id, value) {
    var el = $(id);
    if (el) el.value = value;
  }

  function readAvatarFromControls() {
    if (!Avatar) return null;
    return Avatar.sanitize({
      head: $('avatar-head') ? $('avatar-head').value : '',
      skin: $('avatar-skin') ? $('avatar-skin').value : '',
      hairStyle: $('avatar-hair-style') ? $('avatar-hair-style').value : '',
      hairColor: $('avatar-hair-color') ? $('avatar-hair-color').value : '',
      facialHair: $('avatar-facial-hair') ? $('avatar-facial-hair').value : '',
      eyeStyle: $('avatar-eye-style') ? $('avatar-eye-style').value : '',
      eyeColor: $('avatar-eye-color') ? $('avatar-eye-color').value : '',
      browStyle: $('avatar-brow-style') ? $('avatar-brow-style').value : '',
      nose: $('avatar-nose') ? $('avatar-nose').value : '',
      mouth: $('avatar-mouth') ? $('avatar-mouth').value : '',
      lipstick: $('avatar-lipstick') ? $('avatar-lipstick').value : '',
      shirt: $('avatar-shirt') ? $('avatar-shirt').value : ''
    });
  }

  function setAvatarControls(avatar) {
    if (!Avatar) return;
    var a = Avatar.sanitize(avatar);
    setAvatarControl('avatar-head', a.head);
    setAvatarControl('avatar-skin', a.skin);
    setAvatarControl('avatar-hair-style', a.hairStyle);
    setAvatarControl('avatar-hair-color', a.hairColor);
    setAvatarControl('avatar-facial-hair', a.facialHair);
    setAvatarControl('avatar-eye-style', a.eyeStyle);
    setAvatarControl('avatar-eye-color', a.eyeColor);
    setAvatarControl('avatar-brow-style', a.browStyle);
    setAvatarControl('avatar-nose', a.nose);
    setAvatarControl('avatar-mouth', a.mouth);
    setAvatarControl('avatar-lipstick', a.lipstick);
    setAvatarControl('avatar-shirt', a.shirt);
    var preview = $('avatar-preview');
    if (preview) Avatar.drawAvatar(preview, a);
    var immersive = $('avatar-immersive-preview');
    if (immersive && Avatar.drawImmersiveAvatar) Avatar.drawImmersiveAvatar(immersive, a);
  }

  function initAvatar(avatar, onChange) {
    setAvatarControls(avatar);
    var randomize = $('avatar-randomize');
    if (randomize && !randomize.getAttribute('data-bound')) {
      randomize.setAttribute('data-bound', '1');
      randomize.addEventListener('click', function () {
        if (!Avatar) return;
        var next = Avatar.randomize();
        setAvatarControls(next);
        if (typeof onChange === 'function') onChange(next);
      });
    }
    var ids = [
      'avatar-head', 'avatar-skin', 'avatar-hair-style', 'avatar-hair-color',
      'avatar-facial-hair', 'avatar-eye-style', 'avatar-eye-color', 'avatar-brow-style',
      'avatar-nose', 'avatar-mouth', 'avatar-lipstick', 'avatar-shirt'
    ];
    for (var i = 0; i < ids.length; i++) {
      (function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener('change', function () {
          var next = readAvatarFromControls();
          setAvatarControls(next);
          if (typeof onChange === 'function') onChange(next);
        });
      }(ids[i]));
    }
  }

  window.ComsitUI = {
    init: init,
    bind: bind,
    setStatus: setStatus,
    setRoomStatus: setRoomStatus,
    setFormError: setFormError,
    markInvalid: markInvalid,
    clearInvalid: clearInvalid,
    focusFirstInvalid: focusFirstInvalid,
    setBusy: setBusy,
    showTitle: showTitle,
    showRoomScreen: showRoomScreen,
    showHostArea: showHostArea,
    showGuestArea: showGuestArea,
    showHostTest: showHostTest,
    showHostAudioWarning: showHostAudioWarning,
    showHostAudioStatus: showHostAudioStatus,
    setHostPaused: setHostPaused,
    showConfirmDialog: showConfirmDialog,
    hideConfirmDialog: hideConfirmDialog,
    showSwitchCamera: showSwitchCamera,
    ignorePortrait: ignorePortrait,
    setCodeVisible: setCodeVisible,
    setMobileDevice: setMobileDevice,
    renderRoster: renderRoster,
    setPreviewStream: setPreviewStream,
    setGuestVideoStream: setGuestVideoStream,
    setGuestAudioStream: setGuestAudioStream,
    primeGuestVideoPlayback: primeGuestVideoPlayback,
    setButtonText: setButtonText,
    setImmersionButtonText: setImmersionButtonText,
    showImmersionButtons: showImmersionButtons,
    setDeadzoneControls: setDeadzoneControls,
    readDeadzoneInputs: readDeadzoneInputs,
    setSpeaking: setSpeaking,
    setQualityLabel: setQualityLabel,
    readFields: readFields,
    clearRoomCode: clearRoomCode,
    setNameValue: setNameValue,
    setRememberChecked: setRememberChecked,
    isRememberChecked: isRememberChecked,
    readAvatarFromControls: readAvatarFromControls,
    initAvatar: initAvatar
  };
}());
