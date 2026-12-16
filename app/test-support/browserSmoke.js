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
    console.log('OK legal footer + terms page');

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
    await mobile.navigate(serverUrl);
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
    await firefox.navigate(serverUrl);
    if (await firefox.evaluate("document.getElementById('name').value") !== '' ||
        await firefox.evaluate("document.getElementById('avatar-hair-style').value") !== 'short' ||
        await firefox.evaluate("document.getElementById('remember-prefs').checked !== false")) {
      throw new Error('Unchecked remember should give blank name/default avatar and stay unchecked');
    }
    console.log('OK Firefox audio warning + host without sound + local prefs persistence/opt-out');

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
