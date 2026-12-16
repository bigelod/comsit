'use strict';

const http = require('http');
const WebSocket = require('ws');
const { createApp } = require('../server/app');

let clientSeq = 0;

function startServer(overrides) {
  const config = Object.assign({
    host: '127.0.0.1',
    port: 0,
    heartbeatMs: 1000,
    maxRooms: 100,
    maxConnections: 100,
    maxGuests: 10,
    logLevel: 'error'
  }, overrides || {});

  const app = createApp({ config: config, silent: true });
  return new Promise((resolve) => {
    app.listen(0, '127.0.0.1', () => {
      resolve({ app: app, port: app.server.address().port });
    });
  });
}

function stopServer(ctx) {
  return new Promise((resolve) => {
    ctx.app.close(() => resolve());
    setTimeout(resolve, 1500);
  });
}

function connect(port, options) {
  const wsOptions = options && options.headers ? { headers: options.headers } : undefined;
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws', wsOptions);
  const inbox = [];
  const waiters = [];
  const closed = new Promise((resolve) => {
    ws.on('close', (code, reason) => resolve({ code: code, reason: reason.toString() }));
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (err) {
      return;
    }
    for (let i = 0; i < waiters.length; i++) {
      if (waiters[i].predicate(msg)) {
        const waiter = waiters.splice(i, 1)[0];
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
        return;
      }
    }
    inbox.push(msg);
  });

  const client = {
    ws: ws,
    closed: closed,
    next: function (predicate, label, timeoutMs) {
      return new Promise((resolve, reject) => {
        for (let i = 0; i < inbox.length; i++) {
          if (predicate(inbox[i])) {
            resolve(inbox.splice(i, 1)[0]);
            return;
          }
        }
        const waiter = {
          predicate: predicate,
          resolve: resolve,
          timer: null
        };
        waiter.timer = setTimeout(() => {
          const idx = waiters.indexOf(waiter);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error('Timed out waiting for ' + (label || 'message')));
        }, timeoutMs || 3000);
        waiters.push(waiter);
      });
    },
    send: function (type, data, id) {
      ws.send(JSON.stringify({ v: 1, type: type, data: data, id: id }));
    },
    sendRaw: function (text) {
      ws.send(text);
    },
    request: function (type, data) {
      clientSeq += 1;
      const id = 't-' + clientSeq;
      client.send(type, data, id);
      return client.next((msg) => msg.id === id, type + ' reply');
    },
    close: function () {
      ws.close();
    }
  };

  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}

function hello(client, overrides) {
  clientSeq += 1;
  const id = 'h-' + clientSeq;
  const data = Object.assign({
    clientVersion: 'test',
    mode: '2d',
    capabilities: { displayMedia: true, webxr: false, gamepad: false }
  }, overrides || {});
  client.send('hello', data, id);
  return client.next((msg) => msg.id === id, 'welcome').then((msg) => {
    if (msg.type !== 'welcome') throw new Error('Expected welcome, got ' + msg.type);
    return msg.data.selfId;
  });
}

async function readyClient(port, options) {
  const client = await connect(port, options);
  const selfId = await hello(client);
  client.selfId = selfId;
  return client;
}

function createRoom(client, fields) {
  return client.request('create', Object.assign({
    room: 'Family',
    code: 'X7K2',
    name: 'Daven',
    mode: '2d'
  }, fields || {}));
}

function joinRoom(client, fields) {
  return client.request('join', Object.assign({
    room: 'Family',
    code: 'X7K2',
    name: 'Guest',
    mode: '2d'
  }, fields || {}));
}

function getJson(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: port, path: path }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (err) {
          reject(err);
        }
      });
    }).on('error', reject);
  });
}

module.exports = {
  startServer: startServer,
  stopServer: stopServer,
  connect: connect,
  hello: hello,
  readyClient: readyClient,
  createRoom: createRoom,
  joinRoom: joinRoom,
  getJson: getJson
};
