import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

export const fixtureJwt = 'fixture-jwt';
export const fixtureTurnstileToken = 'fixture-turnstile-token';
export const primaryServerId = '11111111-1111-4111-8111-111111111111';
export const secondaryServerId = '22222222-2222-4222-8222-222222222222';
export const primaryServerName = 'Tokyo Relay';

const defaultDistribution = fileURLToPath(new URL('../dist', import.meta.url));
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

const gibibyte = 1024 ** 3;

function fixtureServers(language, now) {
  const primary = {
    id: primaryServerId,
    name: primaryServerName,
    server_group: language === 'zh' ? '亚太' : 'Asia Pacific',
    region: 'JP',
    os: 'Debian GNU/Linux 12 (bookworm)',
    kernel_version: '6.1.0-42-amd64',
    arch: 'amd64',
    virtualization: 'kvm',
    cpu: 6.8,
    cpu_cores: 1,
    cpu_info: 'Intel Xeon Gold 6138 @ 2.00 GHz',
    load_avg: '0.11 0.09 0.05',
    processes: 84,
    tcp_conn: 19,
    udp_conn: 4,
    ip_v4: '1',
    ip_v6: '1',
    boot_time: now - 7 * 86_400_000,
    expire_date: '2027-08-25',
    price: '117.00',
    billing_cycle: 'quarter',
    currency: '¥',
    ram_used: 388,
    ram_total: 961,
    swap_used: 32,
    swap_total: 512,
    disk_used: 2242,
    disk_total: 10138,
    net_in_speed: Math.round(231.6 * 1024),
    net_out_speed: 230 * 1024,
    net_rx: Math.round(15.9 * gibibyte),
    net_tx: Math.round(17.6 * gibibyte),
    net_rx_monthly: Math.round(14.2 * gibibyte),
    net_tx_monthly: Math.round(16.9 * gibibyte),
    traffic_limit: 1000,
    traffic_calc_type: 'max',
    online: true,
    last_updated: now,
    ping: [
      { ts: now - 180_000, ct: 127, cu: 162, cm: false },
      { ts: now - 120_000, ct: 138, cu: 158, cm: false },
      { ts: now - 60_000, ct: 131, cu: 172, cm: false },
      { ts: now, ct: null, cu: 164, cm: false },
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
    kernel_version: '6.1.0-33-amd64',
    cpu: 3.2,
    cpu_cores: 2,
    cpu_info: 'AMD EPYC 7282 @ 2.80 GHz',
    load_avg: '0.06 0.05 0.02',
    processes: 69,
    tcp_conn: 11,
    udp_conn: 2,
    ram_used: 582,
    ram_total: 1984,
    swap_used: 0,
    swap_total: 0,
    disk_used: 9184,
    disk_total: 20480,
    net_rx: 5.25 * gibibyte,
    net_tx: 3.75 * gibibyte,
    net_rx_monthly: Math.round(3.8 * gibibyte),
    net_tx_monthly: Math.round(2.2 * gibibyte),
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

function fixtureHistory(server, hours, now) {
  const samples = [0.47, 0.46, 0.65, 0.82, 0.59, 0.5, 0.56, 0.75, 0.94, 0.7, 0.56, 0.53, 0.61, 1];
  const upload = [0.56, 0.61, 0.53, 0.74, 0.87, 0.63, 0.52, 0.56, 0.72, 0.9, 0.78, 0.69, 0.64, 1];
  const reads = [0, 4, 0, 104, 288, 56, 0, 0, 720, 2240, 696, 48, 4, 96];
  const writes = [48, 36, 136, 0, 56, 832, 1216, 256, 100, 248, 40, 320, 192, 480];
  const start = now - hours * 3_600_000;
  const span = server.last_updated - start;
  if (span <= 0) return [];
  const latencyOffset = server.id === secondaryServerId ? 107 : 0;

  return samples.map((fraction, index) => ({
    timestamp: Math.round(start + span * index / (samples.length - 1)),
    cpu: Number((server.cpu * fraction).toFixed(1)),
    ram_used: server.ram_used - Math.round((1 - fraction) * 41),
    ram_total: server.ram_total,
    swap_used: Math.round(server.swap_used * fraction),
    swap_total: server.swap_total,
    disk_used: server.disk_used,
    disk_total: server.disk_total,
    ...(server.id === primaryServerId ? { disk: { read_bps: reads[index] * 1024, write_bps: writes[index] * 1024 } } : {}),
    net_in_speed: Math.round(server.net_in_speed * fraction),
    net_out_speed: Math.round(server.net_out_speed * upload[index]),
    processes: server.processes - Math.round((1 - fraction) * 8),
    tcp_conn: Math.round(server.tcp_conn * fraction),
    udp_conn: Math.round(server.udp_conn * fraction),
    ping_ct: index === 3 ? null : 114 + Math.round(32 * fraction) + latencyOffset,
    ping_cu: 141 + Math.round(24 * fraction) + latencyOffset,
    ping_cm: false,
    loss_ct: index === 3 ? null : index % 5 === 0 ? 3 : 0,
    loss_cu: index === 8 ? 1 : 0,
    loss_cm: false,
  }));
}

export async function startProbeFixture({
  isPublic = true, turnstile = false, crossOrigin = false,
  language = 'en', showMetadata = true, detailDelay = 0, historyDelay = 0,
  distribution = process.env.CFSM_THEME_DIST || defaultDistribution,
} = {}) {
  const originalHtml = await readFile(resolve(distribution, 'index.html'), 'utf8');
  const requests = [];
  const connections = [];
  const strayRequests = [];
  const sockets = new WebSocketServer({ noServer: true });
  let verification = 1;
  let nextFailure = null;
  let apiOrigin;
  let themeOrigin;

  const verifiedValue = () => `fixture-verified-${verification}`;

  async function respondToApi(request, response, url) {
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

    const now = Date.now();
    const servers = fixtureServers(language, now);
    const server = servers.find((item) => item.id === id);
    if (path === '/api/servers') {
      sendData(response, {
        servers,
        stats: { total: 2, online: 1, offline: 1 },
        sysConfig: {
          show_price: showMetadata, show_expire: showMetadata, show_tf: showMetadata,
          show_three_net_details: true,
        },
      });
    } else if (path === '/api/server' && server) {
      if (detailDelay) await wait(detailDelay);
      if (response.destroyed) return;
      sendData(response, { ...server, sysConfig: { show_tf: showMetadata, long_history_points: 200 } });
    } else if (path === '/api/history/all' && server) {
      if (historyDelay) await wait(historyDelay);
      if (response.destroyed) return;
      sendData(response, fixtureHistory(server, Number(url.searchParams.get('hours') || 0.167), now));
    } else {
      sendJson(response, 404, { success: false, error: 'Fixture route not found' });
    }
  }

  async function respond(request, response, serveTheme, serveApi) {
    const url = new URL(request.url, 'http://fixture.local');
    if (serveApi && url.pathname.startsWith('/api/')) {
      await respondToApi(request, response, url);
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
          const headers = { 'Content-Type': contentTypes[extname(file)] || 'application/octet-stream' };
          if (/-[\w-]{8}\.[\w]+$/.test(file)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
          response.writeHead(200, headers);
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
    if (url.pathname === '/os-icons/os-debian.svg') {
      const icon = await readFile(new URL('../../../public/os-icons/os-debian.svg', import.meta.url));
      response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(icon);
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
