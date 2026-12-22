// Routes HTTP traffic to the live container of each service by host name:
// <route>.<anything> goes to the container registered under <route>. Switching a route is one
// map update, so traffic moves to a new deployment only after it passed its health check.
import { createServer, request } from 'node:http';
import { connect } from 'node:net';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function routeName(host = '') {
  return host.split(':')[0].split('.')[0].toLowerCase();
}

/** The host suffix of the platform's own addresses: 'https://{route}.fbnex.com' -> '.fbnex.com'. */
export function platformSuffix(urlTemplate = '') {
  const m = String(urlTemplate).match(/\{route\}((?:\.[A-Za-z0-9-]+)+)/);
  return m ? m[1].toLowerCase() : '';
}

// Reserved address of the engine's own health report, used by the uptime check.
export const STATUS_ROUTE = 'fbnex-status';

export function createProxy({ health = null, suffix = '' } = {}) {
  const routes = new Map(); // route -> { port, serviceId }
  let domains = new Map(); // custom hostname -> route
  // <route>.fbnex.com finds its site by name. Any other host must be an active custom domain: a
  // domain still waiting for its DNS check, or a stranger's name pointed at the server
  // (bafly.example.com), never reaches a site nor gets a certificate.
  const byName = (host) => {
    if (!suffix) return routeName(host);
    const label = host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
    return label && !label.includes('.') ? label : null;
  };
  const lookup = (host = '') => {
    const h = host.split(':')[0].toLowerCase();
    const route = domains.get(h) ?? byName(h);
    return route ? routes.get(route) : undefined;
  };
  const isStatus = (host = '') => byName(host.split(':')[0].toLowerCase()) === STATUS_ROUTE;

  const page = (res, status, title, text) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#0c0d0f;color:#f1f1ef;display:grid;place-items:center;min-height:90vh"><main><h1>${title}</h1><p>${text}</p></main>`);
  };

  const server = createServer((req, res) => {
    // Caddy asks here before issuing an HTTPS certificate on demand: only for live routes,
    // so nobody can make the server request certificates for arbitrary names.
    if (req.url.startsWith('/__fbnex/tls-allowed') && LOOPBACK.has(req.socket.remoteAddress)) {
      const domain = new URL(req.url, 'http://x').searchParams.get('domain') ?? '';
      res.writeHead(lookup(domain) || (health && isStatus(domain)) ? 200 : 404).end();
      return;
    }
    if (health && isStatus(req.headers.host)) {
      Promise.resolve(health()).then((report) => {
        res.writeHead(report.ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(report));
      }, () => { res.writeHead(503).end(); });
      return;
    }
    const target = lookup(req.headers.host);
    if (!target) return page(res, 404, 'No service here', 'No FBNEX service is live at this address.');
    const upstream = request({ host: '127.0.0.1', port: target.port, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-host': req.headers['x-forwarded-host'] ?? req.headers.host ?? '', 'x-forwarded-proto': req.headers['x-forwarded-proto'] ?? 'http' } }, (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) page(res, 502, 'Service not responding', 'The service is live but did not answer. Check its logs in the FBNEX dashboard.'); else res.destroy(); });
    req.pipe(upstream);
  });

  // WebSockets and other upgrades: a plain TCP pipe to the container.
  server.on('upgrade', (req, socket, head) => {
    const target = lookup(req.headers.host);
    if (!target) return socket.destroy();
    const upstream = connect(target.port, '127.0.0.1', () => {
      upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });

  return {
    server,
    set: (route, port, serviceId = null) => routes.set(route, { port, serviceId }),
    /** Forgets the routes of a deleted service, so its address answers 404 instead of 502. */
    removeService: (serviceId) => { for (const [route, target] of routes) if (target.serviceId === serviceId) routes.delete(route); },
    remove: (route) => routes.delete(route),
    setDomains: (map) => { domains = new Map(map); },
    get: (route) => routes.get(route),
    listen: (port, host) => new Promise((resolve) => server.listen(port, host, resolve)),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
