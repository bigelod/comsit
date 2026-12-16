'use strict';

var createApp = require('./server/app').createApp;
var loadConfig = require('./server/config').loadConfig;

var config = loadConfig(process.env);
var app = createApp({ config: config });

app.listen(config.port, config.host, function () {
  app.log.info('server_start', {
    rooms: app.store.count(),
    connections: app.stats.connections
  });
});

var stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  app.log.info('server_stop', { reason: signal });
  app.close(function () {
    process.exit(0);
  });
  setTimeout(function () {
    process.exit(0);
  }, 2000).unref();
}

process.on('SIGINT', function () { shutdown('SIGINT'); });
process.on('SIGTERM', function () { shutdown('SIGTERM'); });
