'use strict';

// Dev-only headless Chrome smoke test over CDP. Not part of `npm test` or runtime.
// Usage: node test-support/browserSmoke.js

const http = require('http');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { startServer, stopServer } = require('./helpers');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome/Edge not found; set CHROME_PATH');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = require('http').createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function httpRequest(options) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForDevTools(port, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 15000);
  while (Date.now() < deadline) {
    try {
      const res = await httpRequest({ host: '127.0.0.1', port, path: '/json/version', method: 'GET' });
      if (res.status === 200) return JSON.parse(res.body);
    } catch (err) {
      /* not ready */
    }
    await delay(150);
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function newPageTarget(port) {
  const res = await httpRequest({ host: '127.0.0.1', port, path: '/json/new?about:blank', method: 'PUT' });
  if (res.status !== 200) throw new Error('Failed to create target: ' + res.status + ' ' + res.body);
  return JSON.parse(res.body);
}

class Page {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    this.ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch (err) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        this.exceptions.push((d.text || '') + ' ' + (d.exception && d.exception.description || ''));
      }
    });
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }

  send(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  async init() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  async addInitScript(source) {
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: source });
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      try {
        const ready = await this.evaluate('document.readyState');
        if (ready === 'complete') return;
      } catch (err) { /* navigating */ }
      await delay(100);
    }
    throw new Error('Page did not load: ' + url);
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression: expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (result.exceptionDetails) {
      const d = result.exceptionDetails;
      throw new Error('Evaluate failed: ' + (d.exception && d.exception.description || d.text));
    }
    return result.result.value;
  }

  async waitFor(expression, label, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 10000);
    let last;
    while (Date.now() < deadline) {
      try {
        last = await this.evaluate(expression);
        if (last) return last;
      } catch (err) {
        last = err.message;
      }
      await delay(150);
    }
    throw new Error('Timed out waiting for ' + (label || expression) + ' (last=' + JSON.stringify(last) + ')');
  }

  close() {
    try { this.ws.close(); } catch (err) { /* ignore */ }
  }
}

async function main() {
  const ctx = await startServer();
  const serverUrl = 'http://127.0.0.1:' + ctx.port + '/';
  const pressSpace = (page) => page.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }))");
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comsit-smoke-'));
  const chrome = spawn(findChrome(), [
    '--headless=new',
    '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + userDataDir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--auto-select-desktop-capture-source=Entire screen',
    '--window-size=1280,800'
  ], { stdio: 'ignore' });

  const pages = [];
  let failed = false;
  try {
    await waitForDevTools(debugPort);
    const hostTarget = await newPageTarget(debugPort);
    const guestTarget = await newPageTarget(debugPort);
    const host = new Page(hostTarget.webSocketDebuggerUrl);
    const guest = new Page(guestTarget.webSocketDebuggerUrl);
    pages.push(host, guest);
    await host.open();
    await guest.open();
    await host.init();
    await guest.init();
    const recordPcsScript = `
      (function () {
        var Orig = window.RTCPeerConnection;
        window.__comsitPcs = [];
        window.RTCPeerConnection = function (config) {
          var pc = new Orig(config);
          window.__comsitPcs.push(pc);
          return pc;
        };
        window.RTCPeerConnection.prototype = Orig.prototype;
      })();
    `;
    await host.addInitScript(recordPcsScript);
    await guest.addInitScript(recordPcsScript);

    await host.navigate(serverUrl);
    await guest.navigate(serverUrl);

    const codeHiddenInitially = await host.evaluate(`({
      type: document.getElementById('code').type,
      pressed: document.getElementById('toggle-code').getAttribute('aria-pressed'),
      label: document.getElementById('toggle-code').getAttribute('aria-label')
    })`);
    if (codeHiddenInitially.type !== 'password' || codeHiddenInitially.pressed !== 'false' || codeHiddenInitially.label !== 'Show code') {
      throw new Error('Code should be hidden by default with Show code toggle: ' + JSON.stringify(codeHiddenInitially));
    }
    await host.evaluate("document.getElementById('toggle-code').click()");
    const codeShown = await host.evaluate(`({
      type: document.getElementById('code').type,
      pressed: document.getElementById('toggle-code').getAttribute('aria-pressed'),
      label: document.getElementById('toggle-code').getAttribute('aria-label')
    })`);
    if (codeShown.type !== 'text' || codeShown.pressed !== 'true' || codeShown.label !== 'Hide code') {
      throw new Error('Code toggle should reveal code: ' + JSON.stringify(codeShown));
    }
    await host.evaluate("document.getElementById('toggle-code').click()");
    if (await host.evaluate("document.getElementById('code').type") !== 'password') {
      throw new Error('Code toggle should hide code again');
    }
    console.log('OK code show/hide toggle');

    const legalText = await host.evaluate("document.getElementById('legal').textContent");
    if (legalText.indexOf('Only share content you have the right to share.') < 0 ||
        legalText.indexOf('fl5o3b2wp@mozmail.com') < 0) {
      throw new Error('Legal footer missing clause/contact: ' + legalText);
    }
    const termsStatus = await host.evaluate("fetch('/terms.html').then(function (r) { return r.status; })");
    if (termsStatus !== 200) throw new Error('Terms page status: ' + termsStatus);
    const openSourceUi = await host.evaluate(`({
      notice: document.getElementById('open-source-text').textContent,
      linkText: document.getElementById('open-source-link').textContent,
      href: document.getElementById('open-source-link').href,
      inTitle: document.getElementById('title-screen').contains(document.getElementById('open-source-link')),
      display: getComputedStyle(document.getElementById('open-source-link')).display
    })`);
    if (openSourceUi.notice !== 'comsit is open source.' ||
        openSourceUi.linkText !== 'View the code on GitHub' ||
        openSourceUi.href !== 'https://github.com/bigelod/comsit' ||
        !openSourceUi.inTitle || openSourceUi.display === 'none') {
      throw new Error('Title screen open-source link mismatch: ' + JSON.stringify(openSourceUi));
    }
    console.log('OK legal footer + terms page + open-source title link');

    // Host: join empty room -> No room -> Test -> create.
    await host.evaluate(`
      document.getElementById('name').value = 'Daven';
      document.getElementById('room').value = 'Family';
      document.getElementById('code').value = 'X7K2';
      document.getElementById('join').click();
    `);
    await host.waitFor("document.getElementById('status').textContent === 'No room'", 'host no-room');
    const promptText = await host.evaluate("document.getElementById('host-test-text').textContent");
    if (promptText !== "This room doesn't exist yet, want to try to Host?") {
      throw new Error('Unexpected host prompt: ' + promptText);
    }
    if ((await host.evaluate("document.getElementById('test-host').textContent")) !== 'YES' ||
        (await host.evaluate("document.getElementById('decline-host').textContent")) !== 'NO') {
      throw new Error('Expected YES/NO host prompt buttons');
    }
    await host.evaluate("document.getElementById('decline-host').click()");
    const cleared = await host.evaluate(`({
      name: document.getElementById('name').value,
      room: document.getElementById('room').value,
      code: document.getElementById('code').value,
      hostTestHidden: document.getElementById('host-test').hidden
    })`);
    if (cleared.name !== 'Daven' || cleared.room !== '' || cleared.code !== '' || !cleared.hostTestHidden) {
      throw new Error('NO should keep username and clear room/code: ' + JSON.stringify(cleared));
    }
    const fillFieldsText = await host.evaluate("document.getElementById('join').click(); document.getElementById('form-error').textContent");
    if (fillFieldsText !== 'Please fill in Name, Room, and Code.') {
      throw new Error('Blank fields should be required, got: ' + fillFieldsText);
    }
    await host.evaluate(`
      document.getElementById('room').value = 'Family';
      document.getElementById('code').value = 'X7K2';
      document.getElementById('join').click();
    `);
    await host.waitFor("document.getElementById('status').textContent === 'No room'", 'host no-room again');
    await host.evaluate("document.getElementById('test-host').click()");
    await host.waitFor("!document.getElementById('room-screen').hidden && document.getElementById('room-status').textContent === 'You are hosting'", 'host created', 15000);
    if (await host.evaluate("document.querySelector('#roster canvas.avatar-small') === null")) {
      throw new Error('Host roster should render an avatar canvas');
    }
    if (await host.evaluate("document.getElementById('switch-camera').hidden !== true")) {
      throw new Error('Desktop screen host should not show camera switch button');
    }
    if (await host.evaluate("document.getElementById('host-fullscreen').hidden === true")) {
      throw new Error('Host fullscreen button should be visible');
    }
    await host.waitFor("document.getElementById('host-mic').textContent === 'Mute me'", 'host mic ready', 10000);
    if ((await host.evaluate("document.getElementById('privacy').textContent")) !== 'Privacy mode: Off') {
      throw new Error('Privacy button should start Off');
    }
    await host.evaluate("document.getElementById('privacy').click()");
    await host.waitFor("document.getElementById('privacy').textContent === 'Privacy mode: On'", 'privacy on', 5000);
    if (await host.evaluate("document.getElementById('host-mic').textContent") !== 'Mute me') {
      throw new Error('Privacy mode should not mute host mic');
    }
    await host.evaluate("document.getElementById('privacy').click()");
    await host.waitFor("document.getElementById('privacy').textContent === 'Privacy mode: Off'", 'privacy off', 5000);
    if (await host.evaluate("document.getElementById('host-mic').textContent") !== 'Mute me') {
      throw new Error('Host mic should stay live after privacy off');
    }
    // A portrait/aspect desktop PC window must never show the mobile rotate gate.
    await host.send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(150);
    const desktopPortrait = await host.evaluate(`({
      isMobileClass: document.body.classList.contains('mobile-device'),
      portraitDisplay: getComputedStyle(document.querySelector('.portrait')).display,
      appDisplay: getComputedStyle(document.getElementById('app')).display
    })`);
    if (desktopPortrait.isMobileClass || desktopPortrait.portraitDisplay !== 'none' || desktopPortrait.appDisplay === 'none') {
      throw new Error('PC must not show rotate-to-landscape gate: ' + JSON.stringify(desktopPortrait));
    }
    await host.send('Emulation.clearDeviceMetricsOverride');
    await delay(150);
    console.log('OK host created room + mic + privacy toggle + PC portrait bypass');

    // Guest joins and receives host video.
    await guest.evaluate(`
      document.getElementById('name').value = 'Guest';
      document.getElementById('room').value = 'family';
      document.getElementById('code').value = 'x7k2';
      document.getElementById('join').click();
    `);
    await guest.waitFor("!document.getElementById('room-screen').hidden && document.getElementById('room-status').textContent.indexOf('You joined as') === 0", 'guest joined', 15000);
    console.log('OK guest joined room');

    await guest.waitFor(`
      (function () {
        var v = document.getElementById('guest-video');
        return !v.hidden && v.srcObject && v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2;
      })()
    `, 'guest video frames', 20000);
    const videoInfo = await guest.evaluate(`
      (function () {
        var v = document.getElementById('guest-video');
        return { width: v.videoWidth, height: v.videoHeight, frames: v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames : -1, muted: v.muted, paused: v.paused };
      })()
    `);
    console.log('OK guest video', JSON.stringify(videoInfo));
    if (!videoInfo.muted || videoInfo.paused) throw new Error('Guest video should be muted and playing: ' + JSON.stringify(videoInfo));
    if (await guest.evaluate("document.getElementById('guest-fullscreen').hidden !== false")) {
      throw new Error('Guest fullscreen button should be visible when video is shown');
    }
    await guest.waitFor("document.getElementById('guest-mic').textContent === 'Mute me'", 'guest mic ready', 10000);
    await guest.evaluate("document.getElementById('guest-mic').click()");
    await guest.waitFor("document.getElementById('guest-mic').textContent === 'Unmute me'", 'guest mic muted', 5000);
    await guest.evaluate("document.getElementById('guest-mic').click()");
    await guest.waitFor("document.getElementById('guest-mic').textContent === 'Mute me'", 'guest mic unmuted', 5000);
    await guest.waitFor(`
      (function () {
        var a = document.getElementById('guest-audio');
        return a.srcObject && a.srcObject.getAudioTracks && a.srcObject.getAudioTracks().length > 0;
      })()
    `, 'guest receives host audio stream', 15000);
    console.log('OK guest mic toggle + host audio stream');

    const collectAudioStats = function (page) {
      return page.evaluate(`
        (async function () {
          var out = { outboundBytes: 0, inboundBytes: 0, outboundPackets: 0, inboundPackets: 0 };
          var pcs = window.__comsitPcs || [];
          for (var i = 0; i < pcs.length; i++) {
            var stats = await pcs[i].getStats();
            stats.forEach(function (r) {
              if (r.type === 'outbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
                out.outboundBytes += r.bytesSent || 0;
                out.outboundPackets += r.packetsSent || 0;
              }
              if (r.type === 'inbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
                out.inboundBytes += r.bytesReceived || 0;
                out.inboundPackets += r.packetsReceived || 0;
              }
            });
          }
          return out;
        })()
      `);
    };
    await delay(1500);
    const hostAudioStats = await collectAudioStats(host);
    const guestAudioStats = await collectAudioStats(guest);
    console.log('Audio stats host=', JSON.stringify(hostAudioStats), 'guest=', JSON.stringify(guestAudioStats));
    if (hostAudioStats.inboundPackets <= 0 || guestAudioStats.outboundPackets <= 0) {
      throw new Error('Guest mic audio is not flowing to host: host=' + JSON.stringify(hostAudioStats) + ' guest=' + JSON.stringify(guestAudioStats));
    }
    if (await host.evaluate("document.querySelector('audio.host-guest-audio') === null || !document.querySelector('audio.host-guest-audio').srcObject")) {
      throw new Error('Host should play guest mic through a hidden audio element');
    }

    // Roster sync: host sees both names, guest sees host tag.
    await host.waitFor("document.querySelectorAll('#roster li').length === 2", 'host roster 2');
    const roster = await host.evaluate("document.getElementById('roster').textContent");
    if (roster.indexOf('Daven') < 0 || roster.indexOf('Guest') < 0) throw new Error('Host roster missing names: ' + roster);
    console.log('OK host roster synced');

    // Quality button cycles labels.
    const labels = [];
    for (let i = 0; i < 4; i++) {
      await host.evaluate("document.getElementById('quality').click()");
      labels.push(await host.evaluate("document.getElementById('quality').textContent"));
    }
    console.log('OK quality cycle', labels.join(' | '));
    if (labels[0].indexOf('720p') < 0 || labels[1].indexOf('Auto') < 0 || labels[2].indexOf('360p') < 0 || labels[3].indexOf('480p') < 0) {
      throw new Error('Unexpected quality labels: ' + labels);
    }

    // Guest control channel works: guest sends a stats message path; host stats handler
    // is internal, so verify via a second guest join and roster update to first guest (R-28).
    const guest2Target = await newPageTarget(debugPort);
    const guest2 = new Page(guest2Target.webSocketDebuggerUrl);
    pages.push(guest2);
    await guest2.open();
    await guest2.init();
    await guest2.navigate(serverUrl);
    await guest2.evaluate(`
      document.getElementById('name').value = 'Daven';
      document.getElementById('room').value = 'Family';
      document.getElementById('code').value = 'X7K2';
      document.getElementById('join').click();
    `);
    await guest2.waitFor("!document.getElementById('room-screen').hidden && document.getElementById('room-status').textContent.indexOf('You joined as') === 0", 'guest2 joined', 15000);
    await guest.waitFor("document.querySelectorAll('#roster li').length === 3", 'guest1 roster updated to 3', 10000);
    await host.waitFor("document.querySelectorAll('#roster li').length === 3", 'host roster 3', 10000);
    await guest2.waitFor(`
      (function () {
        var v = document.getElementById('guest-video');
        return !v.hidden && v.srcObject && v.videoWidth > 0;
      })()
    `, 'guest2 video', 20000);
    console.log('OK multi-guest roster + second video');

    // Host hides Guest (first guest): target returns to title hidden, host roster shrinks,
    // remaining guest roster updates to 2.
    await host.evaluate(`
      (function () {
        var buttons = document.querySelectorAll('#roster button');
        if (!buttons.length) throw new Error('no hide buttons');
        buttons[0].click();
      })()
    `);
    await guest.waitFor("!document.getElementById('title-screen').hidden && document.getElementById('status').textContent.indexOf('hidden') >= 0", 'guest hidden', 10000);
    await host.waitFor("document.querySelectorAll('#roster li').length === 2", 'host roster after hide', 10000);
    await guest2.waitFor("document.querySelectorAll('#roster li').length === 2", 'guest2 roster after hide', 10000);
    console.log('OK hide flow');

    // Desktop immersive drive-in mode: seats, HUD/options, PC keys, emotes, gamepad.
    await host.evaluate(`
      (function () {
        window.__mockPad = {
          index: 0,
          id: 'Mock Xbox Controller',
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 16 }, function () { return { pressed: false, value: 0 }; })
        };
        window.__padQueries = 0;
        Object.defineProperty(navigator, 'getGamepads', {
          configurable: true,
          value: function () { window.__padQueries += 1; return [window.__mockPad]; }
        });
        window.__fsRequests = 0;
        window.__fakeFullscreen = false;
        window.__pointerLockRequests = 0;
        window.__fakePointerLock = false;
        Object.defineProperty(document, 'fullscreenElement', {
          configurable: true,
          get: function () { return window.__fakeFullscreen ? document.documentElement : null; }
        });
        Object.defineProperty(document, 'pointerLockElement', {
          configurable: true,
          get: function () { return window.__fakePointerLock ? document.getElementById('immersive-touch') : null; }
        });
        document.documentElement.requestFullscreen = function () {
          window.__fsRequests += 1;
          window.__fakeFullscreen = true;
          document.dispatchEvent(new Event('fullscreenchange'));
          return Promise.resolve();
        };
        document.exitFullscreen = function () {
          window.__fakeFullscreen = false;
          document.dispatchEvent(new Event('fullscreenchange'));
          return Promise.resolve();
        };
        document.exitPointerLock = function () {
          if (!window.__fakePointerLock) return;
          window.__fakePointerLock = false;
          document.dispatchEvent(new Event('pointerlockchange'));
        };
        document.getElementById('immersive-touch').requestPointerLock = function () {
          window.__pointerLockRequests += 1;
          window.__fakePointerLock = true;
          document.dispatchEvent(new Event('pointerlockchange'));
          return Promise.resolve();
        };
      })()
    `);
    // Flat non-immersive mode must ignore gamepads completely.
    await host.evaluate("window.__mockPad.axes[1] = -1; window.__mockPad.buttons[0].pressed = true;");
    await delay(350);
    if (await host.evaluate("window.__padQueries") !== 0) {
      throw new Error('Flat 2D mode must not poll gamepads');
    }
    await host.evaluate("window.__mockPad.axes[1] = 0; window.__mockPad.buttons[0].pressed = false;");

    await host.send('Page.bringToFront');
    await host.evaluate("document.getElementById('host-immersive').click()");
    await host.waitFor(
      "window.ComsitImmersive && window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().webgl",
      'host immersive enters', 6000
    );
    await host.waitFor(
      "window.ComsitImmersive.getState().videoReady && window.ComsitImmersive.getState().videoElementId === 'preview'",
      'host immersive video texture ready', 8000
    );
    const hostImm0 = await host.evaluate(`({
      overlay: !document.getElementById('immersive').hidden,
      inClass: document.body.classList.contains('in-immersive'),
      state: window.ComsitImmersive.getState(),
      emoteButtons: document.querySelectorAll('#immersive-emote-menu [data-emote]').length,
      canvasW: document.getElementById('immersive-canvas').width,
      canvasH: document.getElementById('immersive-canvas').height,
      stopEmoteText: document.getElementById('immersive-stop-emote').textContent,
      stopEmoteHidden: document.getElementById('immersive-stop-emote').hidden,
      gyroHidden: document.getElementById('immersive-gyro-toggle').hidden,
      xrBtnHidden: document.getElementById('immersive-enter-vr').hidden,
      xrBtnText: document.getElementById('immersive-enter-vr').textContent
    })`);
    if (!hostImm0.overlay || !hostImm0.inClass || !hostImm0.state.active || hostImm0.state.seatCount !== 10 ||
        hostImm0.emoteButtons !== 4 || hostImm0.canvasW < 100 || hostImm0.canvasH < 100 ||
        hostImm0.stopEmoteText !== 'Stop emote' || hostImm0.stopEmoteHidden !== true || hostImm0.gyroHidden !== true ||
        hostImm0.xrBtnHidden !== false || hostImm0.xrBtnText !== 'Try PC VR') {
      throw new Error('Desktop immersive overlay/scene did not initialize correctly: ' + JSON.stringify(hostImm0));
    }
    // PC VR opt-in fallback: trying WebXR when unavailable/failing keeps regular immersive mode.
    await host.evaluate("document.getElementById('immersive-enter-vr').click()");
    await host.waitFor("document.getElementById('immersive-status').textContent.indexOf('Staying in immersive mode') >= 0 && window.ComsitImmersive.isActive() === true && window.ComsitImmersive.getState().xrPresenting === false", 'PC VR opt-in failure falls back to regular immersive', 2500);
    if (await host.evaluate("document.getElementById('immersive-enter-vr').textContent") !== 'Try PC VR') {
      throw new Error('PC VR opt-in button should remain available after a failed attempt');
    }
    await host.waitFor("window.__padQueries > 0", 'immersive polls gamepad', 3000);
    console.log('OK desktop immersive scene + seats + WebGL video texture');

    // E opens the floating options panel; panel never auto-hides; X closes it.
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true }))");
    await host.waitFor("window.ComsitImmersive.getState().optionsOpen && document.getElementById('immersive-options').hidden === false", 'E opens options', 2000);
    const hostPanel = await host.evaluate(`({
      mic: document.getElementById('imm-mic').textContent,
      privacy: document.getElementById('imm-privacy').textContent,
      quality: document.getElementById('imm-quality').textContent,
      stopHidden: document.getElementById('imm-stop-sharing').hidden,
      privacyHidden: document.getElementById('imm-privacy').hidden,
      exitHidden: document.getElementById('imm-exit-flat').hidden,
      close: document.getElementById('immersive-options-close').textContent
    })`);
    if (hostPanel.mic !== 'Mute me' || hostPanel.privacy !== 'Privacy mode: Off' || hostPanel.quality !== 'Quality: 480p' ||
        hostPanel.stopHidden || hostPanel.privacyHidden || hostPanel.exitHidden || hostPanel.close !== 'X') {
      throw new Error('Host options panel labels/actions mismatch: ' + JSON.stringify(hostPanel));
    }
    await delay(4300);
    const hostHeld = await host.evaluate("({ open: window.ComsitImmersive.getState().optionsOpen, faded: window.ComsitImmersive.getState().hudFaded, hidden: document.getElementById('immersive-options').hidden })");
    if (!hostHeld.open || hostHeld.faded || hostHeld.hidden) {
      throw new Error('Options panel must stay pinned and never auto-hide: ' + JSON.stringify(hostHeld));
    }
    // Mirror flat host actions through the panel.
    await host.evaluate("document.getElementById('imm-quality').click()");
    await host.waitFor("document.getElementById('imm-quality').textContent === 'Quality: 720p' && document.getElementById('quality').textContent === 'Quality: 720p'", 'panel quality mirrors flat', 2000);
    await host.evaluate("document.getElementById('imm-mic').click()");
    await host.waitFor("document.getElementById('imm-mic').textContent === 'Unmute me' && document.getElementById('host-mic').textContent === 'Unmute me'", 'panel mic mirrors flat', 2000);
    await host.evaluate("document.getElementById('imm-mic').click()");
    await host.waitFor("document.getElementById('imm-mic').textContent === 'Mute me' && document.getElementById('host-mic').textContent === 'Mute me'", 'panel mic restored', 2000);
    await host.evaluate("document.getElementById('imm-stop-sharing').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === false", 'panel stop-sharing confirm', 3000);
    await host.evaluate("document.getElementById('confirm-no').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === true && !document.getElementById('immersive-options').hidden", 'confirm cancel keeps immersive panel', 3000);
    await host.evaluate("document.getElementById('immersive-options-close').click()");
    await host.waitFor("!window.ComsitImmersive.getState().optionsOpen && document.getElementById('immersive-options').hidden === true", 'X closes options', 2000);

    // HUD fades slowly after keyboard input stops, then returns on input.
    await delay(4300);
    if (!(await host.evaluate("window.ComsitImmersive.getState().hudFaded"))) {
      throw new Error('Immersive HUD should fade after input stops');
    }
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true }))");
    await host.waitFor("!window.ComsitImmersive.getState().hudFaded", 'HUD returns on input', 1000);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true }))");
    console.log('OK immersive options panel + E/X + HUD fade');

    // Click/tap a seat via projected screen coordinates -> sit; stand back up.
    const hostSeatPoint = await host.evaluate("window.ComsitImmersive.projectSeat(10)");
    if (!hostSeatPoint || !hostSeatPoint.inFront) throw new Error('Seat 10 should project into view: ' + JSON.stringify(hostSeatPoint));
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        var x = ${JSON.stringify(hostSeatPoint.x)};
        var y = ${JSON.stringify(hostSeatPoint.y)};
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'mouse', button: 0, buttons: 0, clientX: x, clientY: y, bubbles: true }));
      })()
    `);
    await host.waitFor("window.ComsitImmersive.getState().seat === 10", 'click seat 10 to sit', 2000);
    const standUi = await host.evaluate(`({
      buttonHidden: document.getElementById('immersive-stand').hidden,
      hintHidden: document.getElementById('immersive-stand-hint').hidden,
      hintText: document.getElementById('immersive-stand-hint').textContent,
      hintNearEmotes: document.getElementById('immersive-stand-hint').previousElementSibling === document.getElementById('immersive-emotes-toggle').parentElement,
      hintInsideHud: !!document.getElementById('immersive-stand-hint').closest('#immersive-hud'),
      stateHint: window.ComsitImmersive.getState().standHintVisible
    })`);
    if (!standUi.buttonHidden || standUi.hintHidden || standUi.hintText !== 'Press SPACE to stand up' ||
        !standUi.hintNearEmotes || !standUi.hintInsideHud || standUi.stateHint !== true) {
      throw new Error('PC should show Press SPACE to stand up hint (not a clickable button) near Emotes: ' + JSON.stringify(standUi));
    }
    // Clicking/tapping the floor while seated must NOT accidentally stand up.
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 70, pointerType: 'mouse', button: 0, buttons: 1, clientX: 640, clientY: 780, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 70, pointerType: 'mouse', button: 0, buttons: 0, clientX: 640, clientY: 780, bubbles: true }));
      })()
    `);
    await delay(180);
    if (await host.evaluate("window.ComsitImmersive.getState().seat") !== 10) {
      throw new Error('Ground click must not leave a seat; only SPACE (PC) or Stand up (phone) should');
    }
    await pressSpace(host);
    await host.waitFor("window.ComsitImmersive.getState().seat === 0", 'SPACE stands up from seat 10', 2000);
    if (await host.evaluate("document.getElementById('immersive-stand-hint').hidden !== true")) {
      throw new Error('PC stand hint should hide when standing');
    }

    // Standing up puts the camera in front of seat 10 (toward the screen), so the
    // center reticle now looks at the seat directly ahead: row 1 seat 5.
    await host.evaluate("window.__mockPad.buttons[0].pressed = true; window.__mockPad.buttons[0].value = 1;");
    await host.waitFor("window.ComsitImmersive.getState().seat === 5", 'gamepad A clicks seat 5 ahead after standing in front of seat 10', 2000);
    await host.evaluate("window.__mockPad.buttons[0].pressed = false; window.__mockPad.buttons[0].value = 0;");
    await delay(120);
    await pressSpace(host);
    await host.waitFor("window.ComsitImmersive.getState().seat === 0", 'stand after gamepad A via SPACE', 2000);

    // PC WASD movement.
    const hostPosBeforeW = await host.evaluate("window.ComsitImmersive.getState().position");
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }))");
    await delay(320);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }))");
    const hostPosAfterW = await host.evaluate("window.ComsitImmersive.getState().position");
    if (!(hostPosAfterW.z < hostPosBeforeW.z - 0.25)) {
      throw new Error('W should move camera forward: ' + JSON.stringify({ hostPosBeforeW, hostPosAfterW }));
    }
    // PC mouse drag look.
    const hostYawBeforeDrag = await host.evaluate("window.ComsitImmersive.getState().yaw");
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'mouse', button: 0, buttons: 1, clientX: 300, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 8, pointerType: 'mouse', button: 0, buttons: 1, clientX: 380, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'mouse', button: 0, buttons: 0, clientX: 380, clientY: 300, bubbles: true }));
      })()
    `);
    const hostYawAfterDrag = await host.evaluate("window.ComsitImmersive.getState().yaw");
    if (!(hostYawAfterDrag < hostYawBeforeDrag - 0.1)) {
      throw new Error('Mouse drag should turn camera: ' + JSON.stringify({ hostYawBeforeDrag, hostYawAfterDrag }));
    }
    console.log('OK seats sit/stand + gamepad A + WASD + mouse look');

    // Keyboard emotes 1-4; scared covers camera and blocks move/look; Stop emote appears underneath Emotes.
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1', bubbles: true }))");
    await host.waitFor("window.ComsitImmersive.getState().emote === 'wave'", 'key 1 wave emote', 1500);
    const stopEmoteUi = await host.evaluate(`(function () {
      var stop = document.getElementById('immersive-stop-emote');
      var emoteBtn = document.getElementById('immersive-emotes-toggle');
      var sr = stop.getBoundingClientRect();
      var er = emoteBtn.getBoundingClientRect();
      return {
        hidden: stop.hidden,
        text: stop.textContent,
        under: sr.top >= er.bottom - 1 && sr.left < er.right && sr.right > er.left
      };
    })()`);
    if (stopEmoteUi.hidden !== false || stopEmoteUi.text !== 'Stop emote' || !stopEmoteUi.under) {
      throw new Error('Stop emote button should appear directly under Emotes while emoting: ' + JSON.stringify(stopEmoteUi));
    }
    await host.evaluate("document.getElementById('immersive-stop-emote').click()");
    await host.waitFor("window.ComsitImmersive.getState().emote === null && !window.ComsitImmersive.getState().stopEmoteVisible && document.getElementById('immersive-stop-emote').hidden === true", 'stop emote cancels wave', 1500);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4', key: '4', bubbles: true }))");
    await host.waitFor("window.ComsitImmersive.getState().emote === 'scared' && window.ComsitImmersive.getState().cameraBlocked === true", 'key 4 scared emote', 1500);
    const hostScaredBefore = await host.evaluate("({ pos: window.ComsitImmersive.getState().position, yaw: window.ComsitImmersive.getState().yaw })");
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }))");
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'mouse', button: 0, buttons: 1, clientX: 300, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'mouse', button: 0, buttons: 1, clientX: 420, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'mouse', button: 0, buttons: 0, clientX: 420, clientY: 300, bubbles: true }));
      })()
    `);
    await delay(300);
    const hostScaredAfter = await host.evaluate("({ pos: window.ComsitImmersive.getState().position, yaw: window.ComsitImmersive.getState().yaw })");
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }))");
    if (Math.abs(hostScaredAfter.pos.z - hostScaredBefore.pos.z) > 0.001 ||
        Math.abs(hostScaredAfter.pos.x - hostScaredBefore.pos.x) > 0.001 ||
        Math.abs(hostScaredAfter.yaw - hostScaredBefore.yaw) > 0.001) {
      throw new Error('Scared emote must block move and look: ' + JSON.stringify({ hostScaredBefore, hostScaredAfter }));
    }
    await host.evaluate("document.getElementById('immersive-stop-emote').click()");
    await host.waitFor("window.ComsitImmersive.getState().emote === null && window.ComsitImmersive.getState().cameraBlocked === false && !window.ComsitImmersive.getState().stopEmoteVisible", 'stop emote cancels scared/occlusion', 1500);
    console.log('OK keyboard emotes 1-4 + scared occlusion + stop emote button');

    // Gamepad sticks + D-pad + START + Y; F toggles window fullscreen (documentElement, not video).
    const hostPosBeforePad = await host.evaluate("window.ComsitImmersive.getState().position");
    await host.evaluate("window.__mockPad.axes[1] = -1;");
    await delay(320);
    await host.evaluate("window.__mockPad.axes[1] = 0;");
    const hostPosAfterPad = await host.evaluate("window.ComsitImmersive.getState().position");
    const padDist = Math.hypot(hostPosAfterPad.x - hostPosBeforePad.x, hostPosAfterPad.z - hostPosBeforePad.z);
    if (!(padDist > 0.25)) throw new Error('Gamepad left stick should move camera: ' + padDist);
    const hostYawBeforePad = await host.evaluate("window.ComsitImmersive.getState().yaw");
    await host.evaluate("window.__mockPad.axes[2] = 0.8;");
    await delay(280);
    await host.evaluate("window.__mockPad.axes[2] = 0;");
    const hostYawAfterPad = await host.evaluate("window.ComsitImmersive.getState().yaw");
    if (!(hostYawAfterPad < hostYawBeforePad - 0.1)) {
      throw new Error('Gamepad right stick should turn camera: ' + JSON.stringify({ hostYawBeforePad, hostYawAfterPad }));
    }
    await host.evaluate("window.__mockPad.buttons[14].pressed = true; window.__mockPad.buttons[14].value = 1;");
    await host.waitFor("window.ComsitImmersive.getState().emote === 'wave'", 'D-pad left wave emote', 2000);
    await host.evaluate("window.__mockPad.buttons[14].pressed = false; window.__mockPad.buttons[14].value = 0;");
    await host.evaluate("window.__mockPad.buttons[9].pressed = true; window.__mockPad.buttons[9].value = 1;");
    await host.waitFor("window.ComsitImmersive.getState().optionsOpen", 'gamepad START opens options', 2000);
    await host.evaluate("window.__mockPad.buttons[9].pressed = false; window.__mockPad.buttons[9].value = 0;");
    await host.evaluate("document.getElementById('immersive-options-close').click()");
    await host.waitFor("!window.ComsitImmersive.getState().optionsOpen", 'options closed before Y test', 1500);
    await host.evaluate("window.__mockPad.buttons[3].pressed = true; window.__mockPad.buttons[3].value = 1;");
    await host.waitFor("window.__fsRequests === 1 && window.ComsitImmersive.getState().fullscreen === true", 'gamepad Y enters fullscreen', 2000);
    await host.evaluate("window.__mockPad.buttons[3].pressed = false; window.__mockPad.buttons[3].value = 0;");
    await host.waitFor("window.ComsitImmersive.getState().pointerLocked === true && window.ComsitImmersive.getState().mouseLookFullscreen === true", 'fullscreen locks PC mouselook', 2000);
    // Fullscreen PC mouselook is always on: a pointermove rotates with no button held.
    const yawBeforeLockLook = await host.evaluate("window.ComsitImmersive.getState().yaw");
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        var ev = new PointerEvent('pointermove', { pointerId: 71, pointerType: 'mouse', clientX: 400, clientY: 300, bubbles: true });
        Object.defineProperty(ev, 'movementX', { value: 120 });
        Object.defineProperty(ev, 'movementY', { value: 0 });
        s.dispatchEvent(ev);
      })()
    `);
    await delay(120);
    const yawAfterLockLook = await host.evaluate("window.ComsitImmersive.getState().yaw");
    if (!(yawAfterLockLook < yawBeforeLockLook - 0.2)) {
      throw new Error('Fullscreen locked mouselook should turn without mouse drag: ' + JSON.stringify({ yawBeforeLockLook, yawAfterLockLook }));
    }
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true }))");
    await host.waitFor("window.__fsRequests === 1 && window.ComsitImmersive.getState().fullscreen === false && window.ComsitImmersive.getState().pointerLocked === false", 'F exits fullscreen and releases mouselook', 2000);
    if (await host.evaluate("window.__fsRequests !== 1")) {
      throw new Error('Fullscreen must target app documentElement, not the video element');
    }
    console.log('OK gamepad sticks/D-pad/START/Y + F window fullscreen + locked PC mouselook');

    // Exit back to flat 2D without dropping the room/video.
    await host.evaluate("document.getElementById('immersive-exit').click()");
    await host.waitFor("!window.ComsitImmersive.isActive() && document.getElementById('immersive').hidden === true && !document.body.classList.contains('in-immersive')", 'exit immersive to flat', 2000);
    if (await host.evaluate("document.getElementById('room-screen').hidden || !document.getElementById('preview').srcObject")) {
      throw new Error('Returning to flat mode should keep the room and preview stream alive');
    }

    // Desktop guest immersive: uses guest video element, guest-only options.
    await guest2.send('Page.bringToFront');
    await delay(150);
    await guest2.evaluate("document.getElementById('guest-immersive').click()");
    await guest2.waitFor("window.ComsitImmersive && window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().webgl", 'guest immersive enters', 5000);
    await guest2.waitFor("window.ComsitImmersive.getState().videoReady && window.ComsitImmersive.getState().videoElementId === 'guest-video'", 'guest immersive video ready', 6000);
    await guest2.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true }))");
    await guest2.waitFor("window.ComsitImmersive.getState().optionsOpen", 'guest E options', 2000);
    const guestPanel = await guest2.evaluate(`({
      privacyHidden: document.getElementById('imm-privacy').hidden,
      qualityHidden: document.getElementById('imm-quality').hidden,
      stopHidden: document.getElementById('imm-stop-sharing').hidden,
      switchHidden: document.getElementById('imm-switch-camera').hidden,
      leaveHidden: document.getElementById('imm-leave').hidden,
      exitHidden: document.getElementById('imm-exit-flat').hidden,
      mic: document.getElementById('imm-mic').textContent
    })`);
    if (!guestPanel.privacyHidden || !guestPanel.qualityHidden || !guestPanel.stopHidden || !guestPanel.switchHidden ||
        guestPanel.leaveHidden || guestPanel.exitHidden || guestPanel.mic !== 'Mute me') {
      throw new Error('Guest options panel should show only guest controls: ' + JSON.stringify(guestPanel));
    }
    await guest2.evaluate("document.getElementById('immersive-options-close').click()");
    await guest2.evaluate("document.getElementById('immersive-exit').click()");
    await guest2.waitFor("!window.ComsitImmersive.isActive()", 'guest exits immersive', 2000);
    console.log('OK guest immersive video texture + guest options + flat return');

    // Phase B: multiplayer presence, seat sync, pose snapshots, remote avatars.
    await guest2.send('Page.bringToFront');
    await delay(120);
    await guest2.evaluate("document.getElementById('guest-immersive').click()");
    await guest2.waitFor("window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().seat === 2", 'guest re-enters seated in seat 2', 5000);
    await host.send('Page.bringToFront');
    await delay(120);
    await host.evaluate("document.getElementById('host-immersive').click()");
    await host.waitFor("window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().seat === 0", 'host re-enters standing', 5000);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.mode === 'immersive' && u.seated === true && u.worldSeat === 2 && u.frozen === false &&
        u.flatHandsHidden === false && u.backfaceCount >= 3;
    })()`, 'host sees guest remote avatar seated in seat 2', 6000);
    await guest2.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.mode === 'immersive' && u.seated === false && u.worldSeat === 0 && u.label.indexOf('Daven') >= 0;
    })()`, 'guest sees host standing remote avatar', 6000);
    const hostSeesGuest = await host.evaluate("window.ComsitImmersive.getState().remoteUsers[0]");
    if (Math.abs(hostSeesGuest.x - (-2.3)) > 0.25 || Math.abs(hostSeesGuest.z - 2.52) > 0.25 ||
        hostSeesGuest.label.indexOf('Daven (1)') < 0 ||
        hostSeesGuest.backfaceTransparentCorner !== true || hostSeesGuest.backfaceCenterOpaque !== true) {
      throw new Error('Host remote guest placement/label/backface silhouette mismatch: ' + JSON.stringify(hostSeesGuest));
    }
    console.log('OK presence sync + remote billboard avatars + 2D seated default');

    // Seat changes propagate via control channel + host-authoritative roster.
    await guest2.send('Page.bringToFront');
    await delay(100);
    await pressSpace(guest2);
    await guest2.waitFor("window.ComsitImmersive.getState().seat === 0", 'guest stands for seat sync via SPACE', 2000);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.worldSeat === 0 && u.seated === false && u.mode === 'immersive';
    })()`, 'host sees guest stand', 5000);
    // Guest stood in front of seat 2 (face toward the screen); turn around to sit back.
    await guest2.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 24, pointerType: 'mouse', button: 0, buttons: 1, clientX: 300, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 24, pointerType: 'mouse', button: 0, buttons: 1, clientX: 1500, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 24, pointerType: 'mouse', button: 0, buttons: 0, clientX: 1500, clientY: 300, bubbles: true }));
      })()
    `);
    await guest2.waitFor("Math.abs(window.ComsitImmersive.getState().yaw) > 3.0", 'guest turns around to face seat 2', 2000);
    const guestSeatPoint = await guest2.evaluate("window.ComsitImmersive.projectSeat(2)");
    if (!guestSeatPoint || !guestSeatPoint.inFront) throw new Error('Guest seat 2 should be in view: ' + JSON.stringify(guestSeatPoint));
    await guest2.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        var x = ${JSON.stringify(guestSeatPoint.x)};
        var y = ${JSON.stringify(guestSeatPoint.y)};
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 21, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 21, pointerType: 'mouse', button: 0, buttons: 0, clientX: x, clientY: y, bubbles: true }));
      })()
    `);
    await guest2.waitFor("window.ComsitImmersive.getState().seat === 2", 'guest sits seat 2 again', 2000);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.worldSeat === 2 && u.seated === true;
    })()`, 'host sees guest re-seated', 5000);
    // Host sits in seat 10 and guest sees the roster seat + seated actor.
    await host.send('Page.bringToFront');
    await delay(100);
    const hostSeatPointB = await host.evaluate("window.ComsitImmersive.projectSeat(10)");
    if (!hostSeatPointB || !hostSeatPointB.inFront) throw new Error('Host seat 10 should be in view: ' + JSON.stringify(hostSeatPointB));
    await host.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        var x = ${JSON.stringify(hostSeatPointB.x)};
        var y = ${JSON.stringify(hostSeatPointB.y)};
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 22, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 22, pointerType: 'mouse', button: 0, buttons: 0, clientX: x, clientY: y, bubbles: true }));
      })()
    `);
    await host.waitFor("window.ComsitImmersive.getState().seat === 10", 'host sits seat 10', 2000);
    await guest2.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.worldSeat === 10 && u.seated === true;
    })()`, 'guest sees host seated in seat 10', 5000);
    await pressSpace(host);
    await host.waitFor("window.ComsitImmersive.getState().seat === 0", 'host stands after seat sync via SPACE', 2000);
    await guest2.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.worldSeat === 0 && u.seated === false;
    })()`, 'guest sees host stand', 5000);
    await guest2.send('Page.bringToFront');
    await delay(100);
    await pressSpace(guest2);
    await guest2.waitFor("window.ComsitImmersive.getState().seat === 0", 'guest stands for movement via SPACE', 2000);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.worldSeat === 0 && u.seated === false;
    })()`, 'host sees guest standing for movement', 5000);
    console.log('OK seat sync guest<->host + host-authoritative world seats');

    // Guest pose travels over state DataChannel -> host remote actor follows.
    await guest2.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }))");
    await delay(320);
    await guest2.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }))");
    const guestPoseMoved = await guest2.evaluate("window.ComsitImmersive.getState().position");
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && Math.abs(u.x - (${guestPoseMoved.x})) < 0.2 && Math.abs(u.z - (${guestPoseMoved.z})) < 0.2;
    })()`, 'host remote actor follows guest pose', 3000);
    // Guest turns with mouse drag; remote avatar quad target yaw follows and has stacked backfaces.
    await guest2.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 23, pointerType: 'mouse', button: 0, buttons: 1, clientX: 300, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 23, pointerType: 'mouse', button: 0, buttons: 1, clientX: 380, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 23, pointerType: 'mouse', button: 0, buttons: 0, clientX: 380, clientY: 300, bubbles: true }));
      })()
    `);
    const guestYawTurned = await guest2.evaluate("window.ComsitImmersive.getState().yaw");
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && Math.abs(u.yaw - (${guestYawTurned})) < 0.05 && u.backfaceCount >= 3;
    })()`, 'host remote avatar follows guest yaw', 3000);
    await guest2.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1', bubbles: true }))");
    await guest2.waitFor("window.ComsitImmersive.getState().emote === 'wave'", 'guest emote wave for broadcast', 1500);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.emote === 'wave' && u.hands === true && u.emoteId === 1 && u.flatHandsHidden === true;
    })()`, 'host sees guest wave emote/hand state with static hands hidden', 2500);
    await guest2.evaluate("document.getElementById('immersive-stop-emote').click()");
    await guest2.waitFor("window.ComsitImmersive.getState().emote === null", 'guest stops wave emote', 1500);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.emote === null && u.hands === false && u.flatHandsHidden === false;
    })()`, 'host sees static hands return after emote stops', 3000);
    // Scared emote from another client: hand cubes cover the avatar's eye line, not above the head.
    await guest2.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4', key: '4', bubbles: true }))");
    await guest2.waitFor("window.ComsitImmersive.getState().emote === 'scared' && window.ComsitImmersive.getState().cameraBlocked === true", 'guest scared emote for broadcast', 1500);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      if (!u || u.emote !== 'scared' || u.emoteId !== 4 || u.hands !== true || u.flatHandsHidden !== true) return false;
      var hw = u.handWorld;
      return hw && hw.ly > 1.2 && hw.ly < 1.45 && hw.ry > 1.2 && hw.ry < 1.45 &&
        Math.abs(hw.ly - hw.ry) < 0.05 && hw.scale > 1.5;
    })()`, 'host sees scared eye-cover hands at avatar face height', 2500);
    await guest2.evaluate("document.getElementById('immersive-stop-emote').click()");
    await guest2.waitFor("window.ComsitImmersive.getState().emote === null && window.ComsitImmersive.getState().cameraBlocked === false", 'guest stops scared emote', 1500);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.emote === null && u.hands === false && u.flatHandsHidden === false;
    })()`, 'host sees static hands return after scared stops', 3000);
    console.log('OK guest pose + yaw-facing avatar + emote/hand state + hidden/restored static hands + scared eye-cover height');

    // Host pose snapshot broadcasts to guest; guest sees host move + emote.
    await host.send('Page.bringToFront');
    await delay(150);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && Math.abs(u.facingYaw - u.yaw) < 0.1;
    })()`, 'host remote avatar quad faces its smoothed yaw', 2500);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }))");
    await delay(320);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }))");
    const hostPoseMoved = await host.evaluate("window.ComsitImmersive.getState().position");
    await guest2.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && Math.abs(u.x - (${hostPoseMoved.x})) < 0.2 && Math.abs(u.z - (${hostPoseMoved.z})) < 0.2;
    })()`, 'guest remote actor follows host snapshot pose', 3000);
    await host.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2', key: '2', bubbles: true }))");
    await host.waitFor("window.ComsitImmersive.getState().emote === 'clap'", 'host emote clap for snapshot', 1500);
    await guest2.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.emote === 'clap' && u.hands === true && u.emoteId === 2 && u.flatHandsHidden === true;
    })()`, 'guest sees host clap emote/hand state with static hands hidden', 2500);
    console.log('OK host pose snapshot broadcast + guest remote emote state');

    // 2D-only user freezes in place (no hands/emote) and exits clean up actors.
    await guest2.send('Page.bringToFront');
    await delay(100);
    await guest2.evaluate("document.getElementById('immersive-exit').click()");
    await guest2.waitFor("!window.ComsitImmersive.isActive()", 'guest exits to 2D for freeze test', 2000);
    await host.waitFor(`(function () {
      var u = window.ComsitImmersive.getState().remoteUsers[0];
      return u && u.mode === '2d' && u.frozen === true && u.emote === null && u.hands === false && u.seated === false &&
        u.z > 14.5 && Math.abs(u.z - 16) < 0.25 && Math.abs(u.x - (-4.65)) < 0.25;
    })()`, 'host sees flat guest standing along the back boundary outside walk bounds', 5000);
    await host.send('Page.bringToFront');
    await delay(100);
    await host.evaluate("document.getElementById('immersive-exit').click()");
    await host.waitFor("!window.ComsitImmersive.isActive()", 'host exits after Phase B', 2000);
    console.log('OK 2D frozen remote avatar + immersive cleanup');

    // Host Stop sharing and Leave require YES/NO confirmation.
    await host.evaluate("document.getElementById('stop-sharing').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === false", 'stop sharing confirm', 5000);
    if ((await host.evaluate("document.getElementById('confirm-text').textContent")).indexOf('close the room for everyone') < 0) {
      throw new Error('Stop sharing confirm should mention closing room');
    }
    await host.evaluate("document.getElementById('confirm-no').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === true && document.getElementById('room-screen').hidden === false", 'stop sharing cancel', 5000);

    await host.evaluate("document.getElementById('leave').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === false", 'leave confirm', 5000);
    if ((await host.evaluate("document.getElementById('confirm-text').textContent")).indexOf('Leave? This will close the room for everyone.') < 0) {
      throw new Error('Leave confirm should mention closing room');
    }
    await host.evaluate("document.getElementById('confirm-no').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === true && document.getElementById('room-screen').hidden === false", 'leave cancel', 5000);
    await host.evaluate("document.getElementById('leave').click()");
    await host.waitFor("document.getElementById('confirm-dialog').hidden === false", 'leave confirm again', 5000);
    await host.evaluate("document.getElementById('confirm-yes').click()");
    await guest2.waitFor("!document.getElementById('title-screen').hidden && document.getElementById('status').textContent.length > 0", 'guest2 room closed', 10000);
    console.log('OK host confirm dialogs + room close');

    // Mobile UA should choose camera host capture and stream to a guest.
    const mobileTarget = await newPageTarget(debugPort);
    const mobile = new Page(mobileTarget.webSocketDebuggerUrl);
    pages.push(mobile);
    await mobile.open();
    await mobile.init();
    await mobile.send('Network.enable');
    await mobile.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      acceptLanguage: 'en-US,en'
    });
    await mobile.send('Emulation.setDeviceMetricsOverride', {
      width: 844,
      height: 390,
      deviceScaleFactor: 1,
      mobile: true
    });
    await mobile.addInitScript(`
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        value: { isSessionSupported: function () { return Promise.resolve(true); } }
      });
    `);
    await mobile.navigate(serverUrl);
    await delay(150);
    if (await mobile.evaluate("document.body.classList.contains('vr-device')") !== false) {
      throw new Error('Phone with WebXR support must not be treated as a VR-only headset');
    }
    const mode = await mobile.evaluate('window.ComsitMedia.captureMode()');
    if (mode !== 'camera') throw new Error('Expected mobile captureMode camera, got ' + mode);
    if (await mobile.evaluate("document.body.classList.contains('mobile-device')") !== true) {
      throw new Error('Mobile UA should set mobile-device class');
    }

    // Portrait should be allowed at the title screen.
    await mobile.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await delay(200);
    const titlePortrait = await mobile.evaluate(`({
      portraitDisplay: getComputedStyle(document.querySelector('.portrait')).display,
      appDisplay: getComputedStyle(document.getElementById('app')).display
    })`);
    if (titlePortrait.portraitDisplay !== 'none' || titlePortrait.appDisplay === 'none') {
      throw new Error('Title screen should stay portrait on mobile: ' + JSON.stringify(titlePortrait));
    }
    await mobile.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await delay(200);

    await mobile.evaluate(`
      document.getElementById('name').value = 'PhoneHost';
      document.getElementById('room').value = 'PhoneRoom';
      document.getElementById('code').value = 'Cam1';
      document.getElementById('join').click();
    `);
    await mobile.waitFor("document.getElementById('status').textContent === 'No room'", 'mobile no-room', 10000);
    await mobile.evaluate("document.getElementById('test-host').click()");
    await mobile.waitFor("!document.getElementById('room-screen').hidden && document.getElementById('room-status').textContent === 'You are hosting'", 'mobile camera host', 15000);
    if (await mobile.evaluate("window.ComsitImmersive && window.ComsitImmersive.isActive()")) {
      throw new Error('Flat phone host must stay in flat 2D mode, not auto-enter touchscreen immersive');
    }
    // In-room portrait must show only the rotate prompt.
    await mobile.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await delay(200);
    const roomPortrait = await mobile.evaluate(`({
      portraitDisplay: getComputedStyle(document.querySelector('.portrait')).display,
      appDisplay: getComputedStyle(document.getElementById('app')).display
    })`);
    if (roomPortrait.portraitDisplay !== 'flex' || roomPortrait.appDisplay !== 'none') {
      throw new Error('Room should require landscape in portrait: ' + JSON.stringify(roomPortrait));
    }
    await mobile.evaluate("document.getElementById('portrait-continue').click()");
    await delay(100);
    const ignoredPortrait = await mobile.evaluate(`({
      hasClass: document.body.classList.contains('ignore-portrait'),
      portraitDisplay: getComputedStyle(document.querySelector('.portrait')).display,
      appDisplay: getComputedStyle(document.getElementById('app')).display
    })`);
    if (!ignoredPortrait.hasClass || ignoredPortrait.portraitDisplay !== 'none' || ignoredPortrait.appDisplay === 'none') {
      throw new Error('Continue anyway should bypass landscape gate: ' + JSON.stringify(ignoredPortrait));
    }
    await mobile.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await delay(200);
    if (await mobile.evaluate("getComputedStyle(document.getElementById('app')).display === 'none'")) {
      throw new Error('Room should return to landscape UI');
    }
    if (await mobile.evaluate("document.getElementById('switch-camera').hidden !== false")) {
      throw new Error('Camera host should show switch camera button');
    }
    await mobile.waitFor("document.getElementById('host-mic').textContent === 'Mute me'", 'mobile host mic ready', 10000);
    await mobile.waitFor(`
      (function () {
        var v = document.getElementById('preview');
        return v.srcObject && v.videoWidth > 0 && v.readyState >= 2;
      })()
    `, 'mobile preview frames', 10000);

    await guest2.evaluate(`
      document.getElementById('name').value = 'Guest3';
      document.getElementById('room').value = 'PhoneRoom';
      document.getElementById('code').value = 'Cam1';
      document.getElementById('join').click();
    `);
    await guest2.waitFor(`
      (function () {
        var v = document.getElementById('guest-video');
        return !document.getElementById('room-screen').hidden && !v.hidden && v.srcObject && v.videoWidth > 0;
      })()
    `, 'guest receives mobile camera video', 20000);
    if (await guest2.evaluate("document.getElementById('guest-fullscreen').hidden !== false")) {
      throw new Error('Guest2 fullscreen button should be visible for mobile camera host');
    }
    const sampleGuestPixel = function () {
      return guest2.evaluate(`
        (function () {
          var v = document.getElementById('guest-video');
          var c = document.createElement('canvas');
          c.width = 64;
          c.height = 36;
          var ctx = c.getContext('2d');
          ctx.drawImage(v, 0, 0, c.width, c.height);
          var data = ctx.getImageData(0, 0, c.width, c.height).data;
          var sum = 0;
          for (var i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
          return sum / (data.length / 4 * 3);
        })()
      `);
    };
    const lumaBefore = await sampleGuestPixel();
    await mobile.evaluate("document.getElementById('privacy').click()");
    await mobile.waitFor("document.getElementById('privacy').textContent === 'Privacy mode: On'", 'mobile privacy on', 5000);
    if (await mobile.evaluate("document.getElementById('host-mic').textContent") !== 'Mute me') {
      throw new Error('Privacy mode should not mute host mic');
    }
    await guest2.waitFor("document.getElementById('guest-paused').hidden === false", 'guest paused overlay', 5000);
    const pausedText = await guest2.evaluate("document.getElementById('guest-paused-text').textContent");
    if (pausedText !== 'HOST HAS PAUSED STREAMING') throw new Error('Unexpected paused text: ' + pausedText);
    await delay(1000);
    const lumaAfter = await sampleGuestPixel();
    console.log('OK privacy black frames luma', lumaBefore.toFixed(1), '->', lumaAfter.toFixed(1));
    if (!(lumaAfter < 5)) throw new Error('Guest video should be black in privacy mode: ' + lumaAfter);
    await mobile.evaluate("document.getElementById('privacy').click()");
    await mobile.waitFor("document.getElementById('privacy').textContent === 'Privacy mode: Off'", 'mobile privacy off', 5000);
    await guest2.waitFor("document.getElementById('guest-paused').hidden === true", 'guest paused overlay hidden', 5000);
    await delay(600);
    const lumaRestored = await sampleGuestPixel();
    if (!(lumaRestored > lumaAfter)) throw new Error('Guest video should resume after privacy mode: ' + lumaRestored);
    const beforeSwitchTrack = await mobile.evaluate("document.getElementById('preview').srcObject.getVideoTracks()[0].id");
    await mobile.evaluate("document.getElementById('switch-camera').click()");
    await mobile.waitFor("document.getElementById('room-status').textContent === 'You are hosting'", 'camera switch complete', 10000);
    await mobile.waitFor(`(function(){ var v=document.getElementById('preview'); return v.srcObject && v.srcObject.getVideoTracks()[0] && v.srcObject.getVideoTracks()[0].id !== ${JSON.stringify(beforeSwitchTrack)}; })()`, 'camera track replaced', 10000);
    await guest2.waitFor(`
      (function () {
        var v = document.getElementById('guest-video');
        return !v.hidden && v.srcObject && v.videoWidth > 0;
      })()
    `, 'guest video after camera switch', 10000);
    console.log('OK mobile camera host + camera switch + guest video');

    // Phone immersive: touch move stick, drag look, top icons, HUD fade, options X-only.
    await mobile.send('Page.bringToFront');
    await delay(150);
    await mobile.evaluate(`
      (function () {
        window.__fsRequests = 0;
        document.documentElement.requestFullscreen = function () {
          window.__fsRequests += 1;
          return Promise.resolve();
        };
        document.getElementById('host-immersive').click();
      })()
    `);
    await mobile.waitFor(
      "window.ComsitImmersive && window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().webgl && window.ComsitImmersive.getState().mobile",
      'mobile immersive enters', 6000
    );
    await mobile.waitFor(
      "window.ComsitImmersive.getState().videoReady && window.ComsitImmersive.getState().videoElementId === 'preview'",
      'mobile immersive video texture ready', 8000
    );
    const mobileImm = await mobile.evaluate(`({
      overlay: !document.getElementById('immersive').hidden,
      emoteToggle: document.getElementById('immersive-emotes-toggle').textContent,
      fullscreen: document.getElementById('immersive-fullscreen').textContent,
      options: document.getElementById('immersive-options-toggle').textContent,
      exit: document.getElementById('immersive-exit').textContent,
      xrBtnHidden: document.getElementById('immersive-enter-vr').hidden
    })`);
    if (!mobileImm.overlay || mobileImm.emoteToggle !== 'Emotes' || mobileImm.fullscreen !== 'Fullscreen' ||
        mobileImm.options !== 'Options' || mobileImm.exit !== 'Flat 2D' || mobileImm.xrBtnHidden !== true) {
      throw new Error('Mobile immersive top icons mismatch: ' + JSON.stringify(mobileImm));
    }
    // Phone HUD fades when the screen is untouched, and wakes on touch input.
    await delay(4300);
    if (!(await mobile.evaluate("window.ComsitImmersive.getState().hudFaded"))) {
      throw new Error('Phone immersive HUD should fade after screen is untouched');
    }
    await mobile.evaluate("document.getElementById('immersive-touch').dispatchEvent(new PointerEvent('pointermove', { pointerId: 90, pointerType: 'touch', clientX: 500, clientY: 300, bubbles: true }))");
    await mobile.waitFor("!window.ComsitImmersive.getState().hudFaded", 'phone HUD returns on touch', 1000);

    // Left-side virtual thumbstick moves; appears under thumb.
    const mobilePosBefore = await mobile.evaluate("window.ComsitImmersive.getState().position");
    await mobile.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 150, clientY: 300, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 150, clientY: 230, bubbles: true }));
      })()
    `);
    await mobile.waitFor("document.getElementById('immersive-stick').hidden === false", 'virtual stick visible', 1000);
    await delay(330);
    await mobile.evaluate("document.getElementById('immersive-touch').dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 150, clientY: 230, bubbles: true }))");
    const mobilePosAfter = await mobile.evaluate("window.ComsitImmersive.getState().position");
    if (!(mobilePosAfter.z < mobilePosBefore.z - 0.25)) {
      throw new Error('Phone virtual stick should move forward: ' + JSON.stringify({ mobilePosBefore, mobilePosAfter }));
    }
    if (await mobile.evaluate("document.getElementById('immersive-stick').hidden") !== true) {
      throw new Error('Virtual stick should hide on touch release');
    }

    // Tap a seat to sit, then stand.
    const mobileSeatPoint = await mobile.evaluate("window.ComsitImmersive.projectSeat(8)");
    if (!mobileSeatPoint || !mobileSeatPoint.inFront) throw new Error('Phone seat 8 should be in view: ' + JSON.stringify(mobileSeatPoint));
    await mobile.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        var x = ${JSON.stringify(mobileSeatPoint.x)};
        var y = ${JSON.stringify(mobileSeatPoint.y)};
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 13, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 13, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
      })()
    `);
    await mobile.waitFor("window.ComsitImmersive.getState().seat === 8", 'phone tap seat 8', 2000);
    const phoneStandUi = await mobile.evaluate(`({
      hidden: document.getElementById('immersive-stand').hidden,
      text: document.getElementById('immersive-stand').textContent,
      hintHidden: document.getElementById('immersive-stand-hint').hidden
    })`);
    if (phoneStandUi.hidden !== false || phoneStandUi.text !== 'Stand up' || phoneStandUi.hintHidden !== true) {
      throw new Error('Phone should show clickable Stand up button (not PC SPACE hint) while seated: ' + JSON.stringify(phoneStandUi));
    }
    await mobile.evaluate("document.getElementById('immersive-stand').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().seat === 0", 'phone stand up', 2000);

    // Right-side touch drag looks around.
    const mobileYawBefore = await mobile.evaluate("window.ComsitImmersive.getState().yaw");
    await mobile.evaluate(`
      (function () {
        var s = document.getElementById('immersive-touch');
        s.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 600, clientY: 200, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointermove', { pointerId: 12, pointerType: 'touch', clientX: 680, clientY: 200, bubbles: true }));
        s.dispatchEvent(new PointerEvent('pointerup', { pointerId: 12, pointerType: 'touch', clientX: 680, clientY: 200, bubbles: true }));
      })()
    `);
    const mobileYawAfter = await mobile.evaluate("window.ComsitImmersive.getState().yaw");
    if (!(mobileYawAfter < mobileYawBefore - 0.1)) {
      throw new Error('Phone right-side touch drag should look: ' + JSON.stringify({ mobileYawBefore, mobileYawAfter }));
    }

    // Top icons: emote picker, options popup closes only with X, fullscreen.
    await mobile.evaluate("document.getElementById('immersive-emotes-toggle').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().emoteMenuOpen && document.getElementById('immersive-emote-menu').hidden === false", 'phone emote menu', 1500);
    await mobile.evaluate("document.querySelector('#immersive-emote-menu [data-emote=\"2\"]').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().emote === 'clap' && !window.ComsitImmersive.getState().emoteMenuOpen", 'phone emote picker clap', 1500);
    await mobile.waitFor("window.ComsitImmersive.getState().stopEmoteVisible === true && document.getElementById('immersive-stop-emote').hidden === false", 'phone stop emote button appears', 1000);
    await mobile.evaluate("document.getElementById('immersive-stop-emote').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().emote === null && window.ComsitImmersive.getState().stopEmoteVisible === false", 'phone stop emote stops clap', 1500);
    await mobile.evaluate("document.getElementById('immersive-options-toggle').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().optionsOpen", 'phone options open', 1500);
    await mobile.evaluate("document.getElementById('immersive-options-toggle').click()");
    await delay(120);
    if (!(await mobile.evaluate("window.ComsitImmersive.getState().optionsOpen"))) {
      throw new Error('Phone options popup should not close from its top icon; only X closes it');
    }
    await mobile.evaluate("document.getElementById('immersive-options-close').click()");
    await mobile.waitFor("!window.ComsitImmersive.getState().optionsOpen", 'phone options X close', 1500);
    await mobile.evaluate("document.getElementById('immersive-fullscreen').click()");
    await mobile.waitFor("window.__fsRequests === 1", 'phone fullscreen toggles app window', 1500);
    await mobile.evaluate("document.getElementById('immersive-exit').click()");
    await mobile.waitFor("!window.ComsitImmersive.isActive() && document.getElementById('room-screen').hidden === false", 'phone exit to flat', 2000);
    console.log('OK phone immersive touch stick/look + tap seat + top icons + HUD fade');

    // Phone opt-in XR 3DOF: stereo SBS + gyro head look via DeviceOrientation.
    await mobile.evaluate("document.getElementById('host-immersive').click()");
    await mobile.waitFor("window.ComsitImmersive.isActive() && window.ComsitImmersive.getState().mobile", 'phone re-enters for XR 3DOF test', 4000);
    await mobile.waitFor("window.ComsitImmersive.getState().gyroSupported === true && window.ComsitImmersive.getState().gyroToggleVisible === true && document.getElementById('immersive-gyro-toggle').hidden === false", 'phone shows opt-in XR 3DOF button', 2000);
    if (await mobile.evaluate("document.getElementById('immersive-gyro-toggle').textContent") !== 'XR 3DOF') {
      throw new Error('Phone XR toggle should start as XR 3DOF');
    }
    await mobile.evaluate("document.getElementById('immersive-gyro-toggle').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().stereoActive === true && window.ComsitImmersive.getState().gyroActive === true && document.getElementById('immersive-gyro-toggle').textContent === 'Exit XR'", 'phone enters opt-in XR stereo/gyro mode', 2000);
    const beforeGyro = await mobile.evaluate("({ yaw: window.ComsitImmersive.getState().yaw, pitch: window.ComsitImmersive.getState().pitch, roll: window.ComsitImmersive.getState().roll })");
    await mobile.evaluate(`
      (function () {
        function fire(alpha, beta, gamma) {
          var ev = new Event('deviceorientation');
          Object.defineProperty(ev, 'alpha', { value: alpha });
          Object.defineProperty(ev, 'beta', { value: beta });
          Object.defineProperty(ev, 'gamma', { value: gamma });
          window.dispatchEvent(ev);
        }
        fire(0, 90, 0);
        fire(30, 60, 15);
      })()
    `);
    await mobile.waitFor(`(function () {
      var s = window.ComsitImmersive.getState();
      return Math.abs(s.yaw - (${beforeGyro.yaw})) > 0.05 ||
        Math.abs(s.pitch - (${beforeGyro.pitch})) > 0.05 ||
        Math.abs(s.roll - (${beforeGyro.roll})) > 0.05;
    })()`, 'gyro orientation drives camera head look', 1500);
    await mobile.evaluate("document.getElementById('immersive-gyro-toggle').click()");
    await mobile.waitFor("window.ComsitImmersive.getState().stereoActive === false && window.ComsitImmersive.getState().gyroActive === false && document.getElementById('immersive-gyro-toggle').textContent === 'XR 3DOF'", 'phone exits XR stereo/gyro mode', 1500);
    await mobile.evaluate("document.getElementById('immersive-exit').click()");
    await mobile.waitFor("!window.ComsitImmersive.isActive()", 'phone exits after XR 3DOF test', 2000);
    console.log('OK phone XR 3DOF opt-in stereo + gyro head look');

    // VR remote avatars hide their flat drawn hands (real hand cubes always present) and face yaw.
    await mobile.evaluate(`
      (function () {
        var av = window.Comsit.avatar.sanitize({});
        window.ComsitImmersive.setRemoteUsers([{
          id: 'vr_probe', name: 'VRUser', mode: 'vr', worldSeat: 0, avatar: av,
          x: 0, z: 5, yaw: 1.25, speaking: false, hands: false, emoteId: 0,
          handLx: -0.3, handLy: -0.26, handRx: 0.3, handRy: -0.26
        }]);
      })()
    `);
    const vrProbe = await mobile.evaluate("window.ComsitImmersive.getState().remoteUsers[0]");
    if (!vrProbe || vrProbe.flatHandsHidden !== true || vrProbe.hands !== true || vrProbe.backfaceCount < 3 ||
        Math.abs(vrProbe.facingYaw - 1.25) > 0.01) {
      throw new Error('VR remote avatar should hide flat hands, show hand cubes, and face its yaw: ' + JSON.stringify(vrProbe));
    }
    await mobile.evaluate("window.ComsitImmersive.setRemoteUsers([])");

    // A true VR device always enters immersive mode and has no flat escape.
    const vrTarget = await newPageTarget(debugPort);
    const vr = new Page(vrTarget.webSocketDebuggerUrl);
    pages.push(vr);
    await vr.open();
    await vr.init();
    await vr.addInitScript(`
      (function () {
        function resolved() { return Promise.resolve(); }
        if (window.WebGLRenderingContext && window.WebGLRenderingContext.prototype) {
          window.WebGLRenderingContext.prototype.makeXRCompatible = resolved;
        }
        if (window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype) {
          window.WebGL2RenderingContext.prototype.makeXRCompatible = resolved;
        }
        function perspectiveMatrix(fov, aspect, near, far) {
          var f = 1 / Math.tan(fov / 2);
          var nf = 1 / (near - far);
          return new Float32Array([
            f / aspect, 0, 0, 0,
            0, f, 0, 0,
            0, 0, (far + near) * nf, -1,
            0, 0, 2 * far * near * nf, 0
          ]);
        }
        function transformMatrix(x, y, z, yaw) {
          var c = typeof yaw === 'number' ? Math.cos(yaw) : 1;
          var s = typeof yaw === 'number' ? Math.sin(yaw) : 0;
          return new Float32Array([
            c, 0, -s, 0,
            0, 1, 0, 0,
            s, 0, c, 0,
            x, y, z, 1
          ]);
        }
        var eyeProj = perspectiveMatrix(1.2, 1.6, 0.05, 220);
        var eyeTransform = transformMatrix(0, 1.6, 0);

        function makeFrame(s) {
          return {
            session: s,
            getViewerPose: function () {
              return {
                views: [
                  { transform: { matrix: eyeTransform }, projectionMatrix: eyeProj, viewport: { x: 0, y: 0, width: 640, height: 400 } },
                  { transform: { matrix: eyeTransform }, projectionMatrix: eyeProj, viewport: { x: 640, y: 0, width: 640, height: 400 } }
                ]
              };
            },
            getPose: function (space) {
              var m = s._poses.get(space);
              return m ? { transform: { matrix: m } } : null;
            }
          };
        }

        function createSession() {
          var listeners = {};
          var poses = new Map();
          var s = {
            visibilityState: 'visible',
            inputSources: [],
            renderState: {},
            _poses: poses,
            _ended: false,
            addEventListener: function (type, fn) {
              if (!listeners[type]) listeners[type] = [];
              listeners[type].push(fn);
            },
            removeEventListener: function (type, fn) {
              if (!listeners[type]) return;
              listeners[type] = listeners[type].filter(function (f) { return f !== fn; });
            },
            dispatchEvent: function (ev) {
              var list = listeners[ev.type] ? listeners[ev.type].slice() : [];
              for (var i = 0; i < list.length; i++) {
                try { list[i](ev); } catch (err) { console.error(err); }
              }
              return true;
            },
            updateRenderState: function (state) {
              this.renderState = Object.assign(this.renderState || {}, state);
            },
            requestReferenceSpace: function () {
              return Promise.resolve({ __fakeReferenceSpace: true });
            },
            requestAnimationFrame: function (cb) {
              return window.requestAnimationFrame(function (time) {
                cb(time, makeFrame(s));
              });
            },
            cancelAnimationFrame: function (id) {
              window.cancelAnimationFrame(id);
            },
            end: function () {
              if (s._ended) return Promise.resolve();
              s._ended = true;
              s.dispatchEvent({ type: 'end', session: s });
              return Promise.resolve();
            }
          };
          return s;
        }

        function makeButton() {
          return { pressed: false, touched: false, value: 0 };
        }
        function makeGamepad() {
          var buttons = [];
          for (var i = 0; i < 6; i++) buttons.push(makeButton());
          return {
            mapping: 'xr-standard',
            connected: true,
            index: 0,
            axes: [0, 0, 0, 0],
            buttons: buttons
          };
        }

        var fake = {
          session: null,
          controllers: {},
          addController: function (hand, x, y, z) {
            var s = window.__fakeXRSession;
            var source = {
              handedness: hand,
              targetRayMode: 'tracked-pointer',
              profiles: ['generic-trigger'],
              targetRaySpace: { __fakeSpace: hand },
              gripSpace: null,
              hand: null,
              gamepad: makeGamepad()
            };
            var px = x == null ? (hand === 'left' ? -0.25 : 0.25) : x;
            var py = y == null ? 1.55 : y;
            var pz = z == null ? -0.35 : z;
            s._poses.set(source.targetRaySpace, transformMatrix(px, py, pz));
            s.inputSources.push(source);
            fake.controllers[hand] = source;
            s.dispatchEvent({ type: 'inputsourceschange', added: [source], removed: [], session: s });
            return source;
          },
          setControllerPosition: function (hand, x, y, z, yaw) {
            var src = fake.controllers[hand];
            if (!src || !window.__fakeXRSession) return;
            window.__fakeXRSession._poses.set(src.targetRaySpace, transformMatrix(x, y, z, yaw));
          },
          setStick: function (hand, x, y) {
            var src = fake.controllers[hand];
            if (!src) return;
            src.gamepad.axes[2] = x;
            src.gamepad.axes[3] = y;
          },
          pressButton: function (hand, index, pressed) {
            var src = fake.controllers[hand];
            if (!src || !src.gamepad.buttons[index]) return;
            src.gamepad.buttons[index].pressed = !!pressed;
            src.gamepad.buttons[index].value = pressed ? 1 : 0;
          },
          triggerSelect: function (hand) {
            var src = fake.controllers[hand];
            var s = window.__fakeXRSession;
            if (!src || !s) return;
            s.dispatchEvent({ type: 'selectstart', inputSource: src, session: s });
            s.dispatchEvent({ type: 'selectend', inputSource: src, session: s });
          }
        };
        window.__fakeXR = fake;

        Object.defineProperty(navigator, 'xr', {
          configurable: true,
          value: {
            isSessionSupported: function (mode) {
              return Promise.resolve(mode === 'immersive-vr' || mode === 'immersive-ar');
            },
            addEventListener: function () {},
            requestSession: function () {
              var s = createSession();
              window.__fakeXRSession = s;
              fake.session = s;
              fake.controllers = {};
              return Promise.resolve(s);
            }
          }
        });
        window.XRWebGLLayer = function (sessionArg, gl, layerInit) {
          this.framebuffer = null;
          this.antialias = layerInit && layerInit.antialias;
          this.getViewport = function (view) {
            return (view && view.viewport) || { x: 0, y: 0, width: 800, height: 600 };
          };
        };
      })();
    `);
    await vr.navigate(serverUrl + '?debug=device');
    await vr.send('Page.bringToFront');
    await vr.waitFor("document.body.classList.contains('vr-device')", 'vr device detected', 4000);
    await vr.waitFor("document.getElementById('device-debug-badge') && document.getElementById('device-debug-badge').textContent.indexOf('form=headset') >= 0 && document.getElementById('device-debug-badge').textContent.indexOf('canVR=true') >= 0", 'device debug badge shows detection', 2000);
    await vr.evaluate(`
      document.getElementById('name').value = 'VrGuest';
      document.getElementById('room').value = 'PhoneRoom';
      document.getElementById('code').value = 'Cam1';
      document.getElementById('join').click();
    `);
    await vr.waitFor("!document.getElementById('room-screen').hidden && window.ComsitImmersive && window.ComsitImmersive.isActive()", 'vr auto immersive', 12000);
    const vrState = await vr.evaluate(`({
      vrOnly: window.ComsitImmersive.getState().vrOnly,
      exitHidden: document.getElementById('immersive-exit').hidden,
      flatExitHidden: document.getElementById('imm-exit-flat').hidden,
      flatButtonHidden: document.getElementById('guest-immersive').hidden,
      standButtonHidden: document.getElementById('immersive-stand').hidden,
      standHintHidden: document.getElementById('immersive-stand-hint').hidden,
      vrClass: document.body.classList.contains('vr-device')
    })`);
    if (!vrState.vrOnly || !vrState.exitHidden || !vrState.flatExitHidden || !vrState.flatButtonHidden ||
        !vrState.standButtonHidden || !vrState.standHintHidden || !vrState.vrClass) {
      throw new Error('VR device should be locked to immersive mode: ' + JSON.stringify(vrState));
    }
    await vr.evaluate("document.getElementById('immersive-exit').click()");
    await delay(150);
    const vrStill = await vr.evaluate("({ active: window.ComsitImmersive.isActive(), status: document.getElementById('immersive-status').textContent })");
    if (!vrStill.active || vrStill.status !== 'VR is always immersive') {
      throw new Error('VR device must never leave immersive mode: ' + JSON.stringify(vrStill));
    }
    console.log('OK VR device always immersive (no flat escape)');

    // Phase C: WebXR session, controllers, laser-pointer menu, seat click, sticks.
    const vrEnterUi = await vr.evaluate(`({
      visible: window.ComsitImmersive.getState().xrButtonVisible,
      hidden: document.getElementById('immersive-enter-vr').hidden,
      text: document.getElementById('immersive-enter-vr').textContent
    })`);
    if (!vrEnterUi.visible || vrEnterUi.hidden || vrEnterUi.text !== 'Enter VR') {
      throw new Error('VR device should show Enter VR button: ' + JSON.stringify(vrEnterUi));
    }
    await vr.evaluate("document.getElementById('immersive-enter-vr').click()");
    await vr.waitFor("window.ComsitImmersive.getState().xrPresenting === true && window.ComsitImmersive.getState().xrSessionActive === true", 'WebXR session starts', 6000);
    await vr.waitFor("window.ComsitImmersive.getState().xrButtonVisible === false", 'Enter VR button hidden while in XR', 1500);
    await vr.evaluate("window.__fakeXR.addController('left'); window.__fakeXR.addController('right');");
    await vr.waitFor(`(function () {
      var s = window.ComsitImmersive.getState();
      return s.xrControllers.left === true && s.xrControllers.right === true &&
        s.xrHandCubesVisible.left === true && s.xrHandCubesVisible.right === true;
    })()`, 'WebXR controllers connect + hand cubes show', 3000);
    // Left controller Y toggles the menu popup open and closed.
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, true)");
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuOpen === true", 'left controller Y opens VR menu', 2000);
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, false)");
    await delay(140);
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, true)");
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuOpen === false", 'left controller Y closes VR menu', 2000);
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, false)");
    await delay(160);
    // Open menu and click the Stand up button using right-controller laser hover + trigger.
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, true)");
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuOpen === true", 'VR menu reopens for laser menu test', 2000);
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, false)");
    await delay(120);
    const standMenuRect = await vr.evaluate("(function () { var s = window.ComsitImmersive.getState(); var b = s.vrMenuButtons.filter(function (x) { return x.action === 'stand'; })[0]; return b && b.rect; })()");
    if (!standMenuRect) throw new Error('VR menu should include Stand up while seated');
    const menuAim = (rect) => {
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      return {
        x: (cx / 1024 - 0.5) * 1.28,
        y: 1.55 + (0.5 - cy / 640) * 0.8
      };
    };
    const standAim = menuAim(standMenuRect);
    await vr.evaluate(`window.__fakeXR.setControllerPosition('right', ${standAim.x}, ${standAim.y}, -0.35)`);
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuHover === 'stand' && window.ComsitImmersive.getState().xrPointerVisible === true && window.ComsitImmersive.getState().xrLaserVisible === true", 'right laser hovers Stand up menu button', 2500);
    await vr.evaluate("window.__fakeXR.triggerSelect('right')");
    await vr.waitFor("window.ComsitImmersive.getState().seat === 0 && window.ComsitImmersive.getState().vrMenuOpen === false", 'right trigger clicks Stand up in VR menu', 3000);
    // Standing in front of seat 2 faces the screen; aim the controller back at the
    // chair (yaw PI) to sit via the right trigger laser ray.
    await vr.evaluate("window.__fakeXR.setControllerPosition('right', 0, 1.2, -0.3, Math.PI)");
    await delay(140);
    await vr.evaluate("window.__fakeXR.triggerSelect('right')");
    await vr.waitFor("window.ComsitImmersive.getState().seat === 2", 'right trigger laser clicks seat 2 behind after standing in front', 3000);
    await vr.evaluate("window.ComsitImmersive.standUp()");
    await vr.waitFor("window.ComsitImmersive.getState().seat === 0", 'VR stand before stick movement', 2000);
    // Left stick move, right stick turn left/right.
    const vrRigBefore = await vr.evaluate("window.ComsitImmersive.getState().xrRig");
    await vr.evaluate("window.__fakeXR.setStick('left', 0, -1)");
    await delay(320);
    await vr.evaluate("window.__fakeXR.setStick('left', 0, 0)");
    const vrRigAfter = await vr.evaluate("window.ComsitImmersive.getState().xrRig");
    if (!(vrRigAfter.z < vrRigBefore.z - 0.25)) {
      throw new Error('VR left stick should move rig forward: ' + JSON.stringify({ vrRigBefore, vrRigAfter }));
    }
    const vrYawBefore = await vr.evaluate("window.ComsitImmersive.getState().yaw");
    await vr.evaluate("window.__fakeXR.setStick('right', 0.8, 0)");
    await delay(280);
    await vr.evaluate("window.__fakeXR.setStick('right', 0, 0)");
    const vrYawAfter = await vr.evaluate("window.ComsitImmersive.getState().yaw");
    if (!(vrYawAfter < vrYawBefore - 0.1)) {
      throw new Error('VR right stick should turn rig: ' + JSON.stringify({ vrYawBefore, vrYawAfter }));
    }
    // Menu laser click Close, then Exit VR ends the WebXR session and restores flat immersive.
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, true)");
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuOpen === true", 'VR menu opens for close/exit', 2000);
    await vr.evaluate("window.__fakeXR.pressButton('left', 5, false)");
    await delay(120);
    const closeRect = await vr.evaluate("(function () { var s = window.ComsitImmersive.getState(); var b = s.vrMenuButtons.filter(function (x) { return x.action === 'close'; })[0]; return b && b.rect; })()");
    if (!closeRect) throw new Error('VR menu should include Close');
    const closeAim = menuAim(closeRect);
    await vr.evaluate(`window.__fakeXR.setControllerPosition('right', ${closeAim.x}, ${closeAim.y}, -0.35)`);
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuHover === 'close'", 'right laser hovers Close', 2500);
    await vr.evaluate("window.__fakeXR.triggerSelect('right')");
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuOpen === false", 'right trigger clicks Close', 2000);
    // In-headset host confirm dialog renders in the VR menu and is clickable by laser.
    await vr.evaluate("window.ComsitImmersive.showVRConfirm('Leave? This will close the room for everyone.')");
    await vr.waitFor("window.ComsitImmersive.getState().vrConfirmActive === true && window.ComsitImmersive.getState().vrMenuOpen === true", 'VR confirm dialog appears in menu', 1500);
    const confirmNoRect = await vr.evaluate("(function () { var s = window.ComsitImmersive.getState(); var b = s.vrMenuButtons.filter(function (x) { return x.action === 'confirm-no'; })[0]; return b && b.rect; })()");
    if (!confirmNoRect) throw new Error('VR confirm should include NO');
    const confirmNoAim = menuAim(confirmNoRect);
    await vr.evaluate(`window.__fakeXR.setControllerPosition('right', ${confirmNoAim.x}, ${confirmNoAim.y}, -0.35)`);
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuHover === 'confirm-no'", 'right laser hovers VR confirm NO', 2500);
    await vr.evaluate("window.__fakeXR.triggerSelect('right')");
    await vr.waitFor("window.ComsitImmersive.getState().vrConfirmActive === false && window.ComsitImmersive.getState().vrMenuOpen === true", 'VR confirm NO clears and returns to menu', 2000);
    const exitXrRect = await vr.evaluate("(function () { var s = window.ComsitImmersive.getState(); var b = s.vrMenuButtons.filter(function (x) { return x.action === 'exit-xr'; })[0]; return b && b.rect; })()");
    if (!exitXrRect) throw new Error('VR menu should include Exit VR');
    const exitXrAim = menuAim(exitXrRect);
    await vr.evaluate(`window.__fakeXR.setControllerPosition('right', ${exitXrAim.x}, ${exitXrAim.y}, -0.35)`);
    await vr.waitFor("window.ComsitImmersive.getState().vrMenuHover === 'exit-xr'", 'right laser hovers Exit VR', 2500);
    await vr.evaluate("window.__fakeXR.triggerSelect('right')");
    await vr.waitFor("window.ComsitImmersive.getState().xrPresenting === false && window.ComsitImmersive.getState().xrSessionActive === false", 'Exit VR ends WebXR session', 4000);
    await vr.waitFor("window.ComsitImmersive.isActive() === true && window.ComsitImmersive.getState().vrMenuOpen === false", 'flat immersive remains after WebXR session ends', 2000);
    console.log('OK Phase C WebXR session + controller sticks/laser menu/seat click + Exit VR');

    // Detection test override: ?device=flat opts a headset-capable browser out of VR-only mode.
    await vr.navigate(serverUrl + '?device=flat&debug=device');
    await vr.waitFor("window.Comsit && window.Comsit.deviceDetect && document.getElementById('device-debug-badge') && document.getElementById('device-debug-badge').textContent.indexOf('(flat override)') >= 0", 'device flat override badge', 3000);
    await vr.waitFor("!document.body.classList.contains('vr-device') && !window.ComsitImmersive.isActive()", 'device flat override stays flat', 2000);
    console.log('OK device debug badge + ?device=flat override');

    // Firefox desktop should warn about missing screen-audio support before hosting,
    // but still allow hosting without sound.
    const firefoxTarget = await newPageTarget(debugPort);
    const firefox = new Page(firefoxTarget.webSocketDebuggerUrl);
    pages.push(firefox);
    await firefox.open();
    await firefox.init();
    await firefox.send('Network.enable');
    await firefox.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0',
      platform: 'Win32',
      acceptLanguage: 'en-US,en'
    });
    await firefox.navigate(serverUrl);
    if (await firefox.evaluate('window.ComsitMedia.supportsDisplayAudio()') !== false) {
      throw new Error('Firefox UA should report no display audio support');
    }
    if (await firefox.evaluate("document.getElementById('remember-prefs').checked !== true")) {
      throw new Error('Remember checkbox should default to checked');
    }
    if (await firefox.evaluate("document.getElementById('immersive-preview-label').textContent") !== 'Immersive Preview' ||
        await firefox.evaluate("document.getElementById('avatar-immersive-preview') === null") ||
        await firefox.evaluate("document.getElementById('avatar-immersive-preview').toDataURL().length") < 100) {
      throw new Error('Immersive avatar preview should render');
    }
    await firefox.evaluate("document.getElementById('avatar-randomize').click()");
    const randomizedPrefs = await firefox.evaluate("JSON.parse(localStorage.getItem('comsit.prefs.v1'))");
    const randomizedControl = await firefox.evaluate("document.getElementById('avatar-head').value");
    if (!randomizedPrefs || !randomizedPrefs.avatar || randomizedPrefs.avatar.head !== randomizedControl) {
      throw new Error('Randomize should update controls and save avatar: ' + JSON.stringify(randomizedPrefs));
    }
    await firefox.evaluate(`
      document.getElementById('avatar-hair-style').value = 'long';
      document.getElementById('avatar-hair-style').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('avatar-head').value = 'oval';
      document.getElementById('avatar-head').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('avatar-facial-hair').value = 'beard';
      document.getElementById('avatar-facial-hair').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('avatar-lipstick').value = 'red';
      document.getElementById('avatar-lipstick').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('name').value = 'FoxHost';
      document.getElementById('name').dispatchEvent(new Event('change', { bubbles: true }));
    `);
    const savedPrefs = await firefox.evaluate("JSON.parse(localStorage.getItem('comsit.prefs.v1'))");
    if (savedPrefs.name !== 'FoxHost' || savedPrefs.avatar.hairStyle !== 'long' || savedPrefs.avatar.head !== 'oval') {
      throw new Error('Prefs not saved: ' + JSON.stringify(savedPrefs));
    }
    await firefox.evaluate(`
      (function () {
        var move = document.getElementById('pref-move-deadzone');
        move.value = '0.45';
        move.dispatchEvent(new Event('input', { bubbles: true }));
        var look = document.getElementById('pref-look-deadzone');
        look.value = '0.65';
        look.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `);
    const savedControls = await firefox.evaluate("JSON.parse(localStorage.getItem('comsit.controls.v1'))");
    if (!savedControls || savedControls.moveDeadzone !== 0.45 || savedControls.lookDeadzone !== 0.65 ||
        await firefox.evaluate("document.getElementById('pref-move-value').textContent") !== '45%' ||
        await firefox.evaluate("document.getElementById('pref-look-value').textContent") !== '65%') {
      throw new Error('Deadzone preferences should save separately: ' + JSON.stringify(savedControls));
    }
    await firefox.evaluate(`
      document.getElementById('room').value = 'FfRoom';
      document.getElementById('code').value = 'Ff1';
      document.getElementById('join').click();
    `);
    await firefox.waitFor("document.getElementById('status').textContent === 'No room'", 'firefox no-room', 10000);
    await firefox.evaluate("document.getElementById('test-host').click()");
    await firefox.waitFor("document.getElementById('host-audio-warning').hidden === false", 'firefox audio warning', 5000);
    const warningText = await firefox.evaluate("document.getElementById('host-audio-warning-text').textContent");
    if (warningText.indexOf('Google Chrome') < 0) throw new Error('Firefox warning should advise Google Chrome: ' + warningText);
    if (await firefox.evaluate("document.getElementById('test-host').textContent") && await firefox.evaluate("document.getElementById('host-test').hidden !== true")) {
      throw new Error('Host prompt should hide behind the audio warning');
    }
    await firefox.evaluate("document.getElementById('host-audio-cancel').click()");
    await firefox.waitFor("document.getElementById('host-audio-warning').hidden === true && document.getElementById('host-test').hidden === false", 'firefox warning cancel', 5000);
    await firefox.evaluate("document.getElementById('test-host').click()");
    await firefox.waitFor("document.getElementById('host-audio-warning').hidden === false", 'firefox audio warning again', 5000);
    await firefox.evaluate("document.getElementById('host-anyway').click()");
    await firefox.waitFor("!document.getElementById('room-screen').hidden && document.getElementById('room-status').textContent === 'You are hosting'", 'firefox host without sound', 15000);
    await firefox.evaluate("document.getElementById('stop-sharing').click()");
    await firefox.waitFor("document.getElementById('confirm-dialog').hidden === false", 'firefox stop confirm', 5000);
    await firefox.evaluate("document.getElementById('confirm-no').click()");
    await firefox.waitFor("document.getElementById('confirm-dialog').hidden === true && document.getElementById('room-screen').hidden === false", 'firefox stop cancel', 5000);
    await firefox.evaluate("document.getElementById('stop-sharing').click()");
    await firefox.waitFor("document.getElementById('confirm-dialog').hidden === false", 'firefox stop confirm again', 5000);
    await firefox.evaluate("document.getElementById('confirm-yes').click()");
    await firefox.waitFor("!document.getElementById('title-screen').hidden && document.getElementById('status').textContent.length > 0", 'firefox room closed', 10000);
    await firefox.navigate(serverUrl);
    if (await firefox.evaluate("document.getElementById('name').value") !== 'FoxHost' ||
        await firefox.evaluate("document.getElementById('avatar-hair-style').value") !== 'long' ||
        await firefox.evaluate("document.getElementById('avatar-head').value") !== 'oval' ||
        await firefox.evaluate("document.getElementById('avatar-facial-hair').value") !== 'beard' ||
        await firefox.evaluate("document.getElementById('avatar-lipstick').value") !== 'red') {
      throw new Error('Saved username/avatar did not restore on reload');
    }
    await firefox.evaluate("document.getElementById('remember-prefs').click()");
    const clearedPrefs = await firefox.evaluate("JSON.parse(localStorage.getItem('comsit.prefs.v1'))");
    if (clearedPrefs.remember !== false || clearedPrefs.name !== undefined || clearedPrefs.avatar !== undefined) {
      throw new Error('Unchecking remember should clear saved name/avatar: ' + JSON.stringify(clearedPrefs));
    }
    const controlsAfterOptOut = await firefox.evaluate("JSON.parse(localStorage.getItem('comsit.controls.v1'))");
    if (!controlsAfterOptOut || controlsAfterOptOut.moveDeadzone !== 0.45 || controlsAfterOptOut.lookDeadzone !== 0.65) {
      throw new Error('Deadzone preferences must persist when remember name/avatar is unchecked: ' + JSON.stringify(controlsAfterOptOut));
    }
    await firefox.navigate(serverUrl);
    if (await firefox.evaluate("document.getElementById('name').value") !== '' ||
        await firefox.evaluate("document.getElementById('avatar-hair-style').value") !== 'short' ||
        await firefox.evaluate("document.getElementById('remember-prefs').checked !== false")) {
      throw new Error('Unchecked remember should give blank name/default avatar and stay unchecked');
    }
    const restoredControls = await firefox.evaluate(`({
      move: document.getElementById('pref-move-deadzone').value,
      look: document.getElementById('pref-look-deadzone').value,
      moveText: document.getElementById('pref-move-value').textContent,
      lookText: document.getElementById('pref-look-value').textContent,
      immersivePrefs: window.ComsitImmersive.getPrefs()
    })`);
    if (restoredControls.move !== '0.45' || restoredControls.look !== '0.65' ||
        restoredControls.moveText !== '45%' || restoredControls.lookText !== '65%' ||
        restoredControls.immersivePrefs.moveDeadzone !== 0.45 || restoredControls.immersivePrefs.lookDeadzone !== 0.65) {
      throw new Error('Deadzone preferences should restore on reload: ' + JSON.stringify(restoredControls));
    }
    console.log('OK Firefox audio warning + host without sound + local prefs persistence/opt-out + deadzones');

    for (const page of pages) {
      if (page.consoleErrors.length) throw new Error('Console errors: ' + page.consoleErrors.join(' | '));
      if (page.exceptions.length) throw new Error('Page exceptions: ' + page.exceptions.join(' | '));
    }
    console.log('ALL BROWSER SMOKE CHECKS PASSED');
  } catch (err) {
    failed = true;
    console.error('SMOKE FAILED:', err && err.stack || err);
    for (const page of pages) {
      if (page.consoleErrors.length) console.error('console errors:', page.consoleErrors);
      if (page.exceptions.length) console.error('page exceptions:', page.exceptions);
    }
  } finally {
    for (const page of pages) page.close();
    try { chrome.kill(); } catch (err) { /* ignore */ }
    await stopServer(ctx);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
