'use strict';

var LEVELS = { error: 0, warn: 1, info: 2 };
var ALLOWED_FIELDS = ['rooms', 'connections', 'count', 'reason', 'code', 'durationMs', 'error'];

function scrubError(value) {
  if (value && typeof value.name === 'string' && value.name.length > 0) return value.name;
  return 'Error';
}

function createLogger(options) {
  var opts = options || {};
  var silent = !!opts.silent;
  var minLevel = LEVELS[opts.level] !== undefined ? LEVELS[opts.level] : LEVELS.info;
  var sink = typeof opts.sink === 'function' ? opts.sink : function (line) { console.log(line); };

  function emit(level, event, fields) {
    if (silent || LEVELS[level] > minLevel) return;
    var line = {
      ts: new Date().toISOString(),
      level: level,
      event: String(event)
    };
    if (fields) {
      for (var i = 0; i < ALLOWED_FIELDS.length; i++) {
        var key = ALLOWED_FIELDS[i];
        if (fields[key] === undefined || fields[key] === null) continue;
        line[key] = key === 'error' ? scrubError(fields[key]) : fields[key];
      }
    }
    sink(JSON.stringify(line));
  }

  return {
    info: function (event, fields) { emit('info', event, fields); },
    warn: function (event, fields) { emit('warn', event, fields); },
    error: function (event, fields) { emit('error', event, fields); }
  };
}

module.exports = {
  createLogger: createLogger,
  ALLOWED_FIELDS: ALLOWED_FIELDS
};
