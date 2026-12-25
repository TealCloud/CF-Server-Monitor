import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

export const fixtureJwt = 'fixture-jwt';
export const fixtureTurnstileToken = 'fixture-turnstile-token';
export const primaryServerId = '11111111-1111-4111-8111-111111111111';
export const secondaryServerId = '22222222-2222-4222-8222-222222222222';
export const primaryServerName = 'Tokyo Relay';

const distribution = fileURLToPath(new URL('../dist', import.meta.url));
const mount = '/theme/';
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const flags = {
  '/flags/jp.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><path fill="#fff" d="M0 0h30v20H0z"/><circle cx="15" cy="10" r="6" fill="#bc002d"/></svg>',
  '/flags/de.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 18"><path d="M0 0h30v6H0z"/><path fill="#dd0000" d="M0 6h30v6H0z"/><path fill="#ffce00" d="M0 12h30v6H0z"/></svg>',
};

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function sendData(response, data) {
  sendJson(response, 200, data);
}

function listen(server) {
  return new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolveListen(`http://127.0.0.1:${server.address().port}`);
    });
  });
}

function close(server) {
  return new Promise((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
    server.closeAllConnections();
  });
}

function fixtureServers(language) {
  const now = Date.now();
  const primary = {
    id: primaryServerId,
    name: primaryServerName,
    server_group: language === 'zh' ? '亚太' : 'Asia Pacific',
    region: 'JP',
    os: 'Ubuntu 24.04',
    kernel_version: '6.8.0-60-generic',
    cpu: 24,
    cpu_cores: 4,
    load_avg: '0.8 0.54 0.33',
    processes: 119,
    tcp_conn: 24,
    udp_conn: 7,
    ip_v4: 1,
    ip_v6: 1,
    boot_time: now - 5 * 86_400_000,
    expire_date: '2027-08-25',
    price: '117.00',
    billing_cycle: 'quarter',
    currency: '¥',
    ram_used: 2475,
    ram_total: 8192,
    disk_used: 18022,
    disk_total: 51200,
    net_in_speed: 160152,
    net_out_speed: 71024,
    net_rx: 8.5 * 1024 ** 3,
    net_tx: 10.25 * 1024 ** 3,
    net_rx_monthly: 1.25 * 1024 ** 3,
    net_tx_monthly: 2.5 * 1024 ** 3,
    traffic_limit: 1000,
    traffic_calc_type: 'max',
    online: true,
    last_updated: now,
    ping: [
      { ts: now - 180_000, ct: 36, cu: 26, cm: false },
      { ts: now - 120_000, ct: 40, cu: 22, cm: false },
      { ts: now - 60_000, ct: 33, cu: 29, cm: false },
      { ts: now, ct: null, cu: 24, cm: false },
    ],
    loss: [
      { ts: now - 180_000, ct: 0, cu: 0, cm: false },
      { ts: now - 120_000, ct: 3, cu: 0, cm: false },
      { ts: now - 60_000, ct: 0, cu: 0, cm: false },
      { ts: now, ct: 0, cu: 0, cm: false },
    ],
  };
  const secondary = {
    ...primary,
    id: secondaryServerId,
    name: 'Frankfurt Archive',
    server_group: language === 'zh' ? '欧洲' : 'Europe',
    region: 'DE',
    os: 'Debian 12',
    kernel_version: '6.1.0-33-amd64',
    cpu: 18,
    net_rx: 5.25 * 1024 ** 3,
    net_tx: 3.75 * 1024 ** 3,
    price: '12.00',
    billing_cycle: 'year',
    currency: '€',
    traffic_limit: null,
    net_in_speed: 2536,
    net_out_speed: 1280,
    online: false,
    last_updated: now - 360_000,
    ping: [],
    loss: [],
  };
  return [primary, secondary];
}

function fixtureHistory() {
  const seed = [12, 28, 22, 46, 31, 32, 63, 35, 42, 33, 50, 27, 40, 24];
  const now = Date.now();
  return seed.map((cpu, index) => ({
    timestamp: now - (seed.length - 1 - index) * 40_000,
    cpu,
    ram_used: 2000 + cpu * 22,
    ram_total: 8192,
    disk_used: 16980 + cpu * 12,
    disk_total: 51200,
    net_in_speed: 7200 + cpu * 3200,
    net_out_speed: 4400 + cpu * 1720,
    processes: 107 + Math.floor(cpu / 2),
    tcp_conn: 12 + Math.floor(cpu / 2),
    udp_conn: 3 + Math.floor(cpu / 6),
    ping_ct: index === 3 ? null : 15 + Math.floor(cpu / 5),
    ping_cu: 12 + Math.floor(cpu / 8),
    ping_cm: false,
    loss_ct: index === 3 ? null : index % 5 === 0 ? 3 : 0,
    loss_cu: 0,
    loss_cm: false,
  }));
}

export async function startProbeFixture({ isPublic = true, turnstile = false, crossOrigin = false, language = 'en', showMetadata = true } = {}) {
  const originalHtml = await readFile(resolve(distribution, 'index.html'), 'utf8');
  const requests = [];
  const connections = [];
  const strayRequests = [];
  const servers = fixtureServers(language);
  const history = fixtureHistory();
  const sockets = new WebSocketServer({ noServer: true });
  let verification = 1;
  let nextFailure = null;
  let apiOrigin;
  let themeOrigin;

  const verifiedValue = () => `fixture-verified-${verification}`;

  function respondToApi(request, response, url) {
    if (request.headers.origin === themeOrigin) {
      response.setHeader('Access-Control-Allow-Origin', themeOrigin);
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, X-Turnstile-Token, X-Turnstile-Verified, Content-Type');
      response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }

    const authorized = request.headers.authorization === `Bearer ${fixtureJwt}`;
    const fresh = request.headers['x-turnstile-token'] === fixtureTurnstileToken;
    const verified = request.headers['x-turnstile-verified'] === verifiedValue();
    const path = url.pathname;
    const id = url.searchParams.get('id');
    requests.push({ path, method: request.method, id, hours: url.searchParams.get('hours'), authorized, fresh, verified });

    if (request.method !== 'GET') {
      sendJson(response, 405, { success: false, error: 'Unexpected method' });
      return;
    }
    if (nextFailure?.path === path) {
      const { status } = nextFailure;
      nextFailure = null;
      sendJson(response, status, { success: false, error: status === 401 ? 'Unauthorized' : 'Turnstile verification failed' });
      return;
    }
    if (path === '/api/config') {
      if (turnstile && request.headers['x-turnstile-verified'] && !verified && !fresh) {
        sendJson(response, 403, { success: false, error: 'Turnstile verification failed' });
        return;
      }
      sendData(response, {
        site_title: 'TealCloud Monitor',
        version: '2.8.8',
        is_public: isPublic,
        authorization: authorized,
        turnstile_enabled: turnstile,
        turnstile_login_enabled: !isPublic && turnstile,
        turnstile_site_key: turnstile ? 'fixture-site-key' : '',
        turnstile_verified: turnstile && fresh ? verifiedValue() : null,
        verified: turnstile && (fresh || verified),
        frontend_ws_timeout_minutes: 0,
        default_language: language,
        preferred_theme: 'light',
        show_three_net_details: true,
        theme_options: {},
      });
      return;
    }

    if (!isPublic && !authorized) {
      sendJson(response, 401, { success: false, error: 'Unauthorized' });
      return;
    }
    if (turnstile && !verified && !fresh) {
      sendJson(response, 403, { success: false, error: 'Turnstile verification failed' });
      return;
    }

    if (path === '/api/servers') {
      sendData(response, {
        servers,
        stats: { total: 2, online: 1, offline: 1 },
        sysConfig: {
          show_price: showMetadata, show_expire: showMetadata, show_tf: showMetadata,
          show_three_net_details: true,
        },
      });
    } else if (path === '/api/server' && servers.some((server) => server.id === id)) {
      sendData(response, servers.find((server) => server.id === id));
    } else if (path === '/api/history/all' && servers.some((server) => server.id === id)) {
      sendData(response, history);
    } else {
      sendJson(response, 404, { success: false, error: 'Fixture route not found' });
    }
  }

  async function respond(request, response, serveTheme, serveApi) {
    const url = new URL(request.url, 'http://fixture.local');
    if (serveApi && url.pathname.startsWith('/api/')) {
      respondToApi(request, response, url);
      return;
    }
    if (serveApi && url.pathname === '/admin') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<main>Native admin fixture</main>');
      return;
    }
    if (url.pathname === '/__fixture_bootstrap') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Test browser storage</title>');
      return;
    }
    if (serveTheme && url.pathname === mount) {
      // The local fixture selects its own origin and never loads a configured deployment.
      const html = originalHtml
        .replace(/<meta\b(?=[^>]*\bname\s*=\s*["']apiBase["'])[^>]*>/gi, '')
        .replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*["']content-security-policy["'])[^>]*>/gi, '')
        .replace('</head>', `${crossOrigin ? `<meta name="apiBase" content="${apiOrigin}">` : ''}</head>`);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      return;
    }
    if (serveTheme && url.pathname.startsWith(`${mount}assets/`)) {
      const file = resolve(distribution, decodeURIComponent(url.pathname.slice(mount.length)));
      if (file.startsWith(resolve(distribution, 'assets') + sep)) {
        try {
          const asset = await readFile(file);
          response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] || 'application/octet-stream' });
          response.end(asset);
          return;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    }
    if (flags[url.pathname]) {
      response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(flags[url.pathname]);
      return;
    }
    if (/^\/(flags\/|os-icons\/|favicon\.)/.test(url.pathname)) {
      response.writeHead(204).end();
      return;
    }
    strayRequests.push(url.pathname);
    response.writeHead(404).end();
  }

  function serverFor(serveTheme, serveApi) {
    return createServer((request, response) => {
      respond(request, response, serveTheme, serveApi).catch((error) => response.destroy(error));
    });
  }

  const backend = serverFor(!crossOrigin, true);
  const frontend = crossOrigin ? serverFor(true, false) : backend;
  apiOrigin = await listen(backend);
  themeOrigin = crossOrigin ? await listen(frontend) : apiOrigin;

  backend.on('upgrade', (request, tcpSocket, head) => {
    const url = new URL(request.url, apiOrigin);
    const scope = url.searchParams.get('subscribe');
    const sameOriginCookie = /(?:^|;\s*)cfsm_auth=fixture-jwt(?:;|$)/.test(request.headers.cookie || '');
    const crossOriginToken = url.searchParams.get('token') === fixtureJwt;
    const entry = { scope, sameOriginCookie, crossOriginToken, messages: [], closed: false };
    connections.push(entry);
    if (url.pathname !== '/api/ws' || (!isPublic && !sameOriginCookie && !crossOriginToken)) {
      tcpSocket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, tcpSocket, head, (socket) => {
      entry.socket = socket;
      socket.on('error', () => {});
      socket.on('close', () => { entry.closed = true; });
      socket.on('message', (raw) => {
        const message = JSON.parse(raw.toString());
        entry.messages.push(message);
        if (message.type === 'subscribe') {
          socket.send(JSON.stringify({ type: 'subscribed', ts: Date.now(), subscribed: message.scope, count: message.ids?.length }));
        } else if (message.type === 'ping') {
          socket.send('{"type":"pong"}');
        }
      });
      socket.send(JSON.stringify({ type: 'hello', ts: Date.now(), subscribed: scope }));
    });
  });

  return {
    apiOrigin,
    themeOrigin,
    themeURL: `${themeOrigin}${mount}#/`,
    requests,
    connections,
    strayRequests,
    invalidateVerification() { verification += 1; },
    failNext(path, status) { nextFailure = { path, status }; },
    sendMetric(entry, cpu, network = {}) {
      const now = Date.now();
      entry.socket.send(JSON.stringify({
        type: 'batchUpdate', ts: now,
        updates: [{ serverId: primaryServerId, samples: [{ ts: now, data: { ...network, cpu, last_updated: now } }] }],
      }));
    },
    async close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await Promise.all(frontend === backend ? [close(backend)] : [close(backend), close(frontend)]);
    },
  };
}
