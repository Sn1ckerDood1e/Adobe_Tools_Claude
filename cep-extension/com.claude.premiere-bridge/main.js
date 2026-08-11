/* Claude Premiere Bridge — localhost-only HTTP server that evals ExtendScript
 * inside Premiere Pro via CSInterface.evalScript.
 *   GET  /        -> JSON status {alive, app, version}
 *   POST /eval    -> body = raw JSX string; response = evalScript result string
 * Bound to 127.0.0.1 only: never reachable from the network.
 */
(function () {
  var PORT = 3017;
  var statusEl = document.getElementById('status');
  function setStatus(t) { if (statusEl) statusEl.textContent = t; }

  var req = null;
  try {
    if (typeof cep_node !== 'undefined' && cep_node.require) req = cep_node.require;
    else if (typeof require !== 'undefined') req = require;
  } catch (e) {}
  if (!req) { setStatus('FATAL: no Node runtime'); return; }

  function evalJSX(code, cb) {
    try { window.__adobe_cep__.evalScript(code, function (r) { cb(String(r)); }); }
    catch (e) { cb('[BRIDGEERROR] ' + e); }
  }

  var http = req('http');
  var server = http.createServer(function (request, response) {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (request.method === 'POST') {
      var body = '';
      request.on('data', function (c) { body += c; });
      request.on('end', function () {
        evalJSX(body, function (result) {
          response.writeHead(200);
          response.end(result);
        });
      });
    } else {
      evalJSX('app.version', function (v) {
        response.writeHead(200);
        response.end(JSON.stringify({ alive: true, app: 'PPRO', version: v }));
      });
    }
  });
  server.on('error', function (e) { setStatus('server error: ' + e.message); });
  server.listen(PORT, '127.0.0.1', function () { setStatus('listening on 127.0.0.1:' + PORT); });
})();
