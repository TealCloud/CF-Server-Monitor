import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { readUiFontCodePoints, requiredUiCodePoints } from '../scripts/build-ui-font.mjs';
import { detailUiGlyphs, uiFontGlyphs } from '../src/fonts/ui-font-glyphs.js';
import { nodeNameFont } from '../src/fonts/node-name-font.js';
import {
  fixtureJwt, fixtureTurnstileToken, primaryServerId, primaryServerName, secondaryServerId,
  startProbeFixture,
} from './fixture.mjs';

const allowedApiRoutes = new Set(['/api/config', '/api/servers', '/api/server', '/api/history/all']);
const challengeButton = 'Verify fixture challenge';
const utcHour = new Date().getUTCHours();
const daytimeZone = utcHour >= 8 && utcHour < 20 ? 'UTC' : 'Etc/GMT-12';

function chromeExecutable() {
  const browserPaths = {
    win32: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ],
    linux: ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge'],
  };
  return process.env.CFSM_BROWSER || browserPaths[process.platform]?.find(existsSync);
}

const challengeScript = `
  (() => {
    const widgets = new Map();
    let nextWidget = 0;
    window.turnstile = {
      render(target, options) {
        const container = typeof target === 'string' ? document.querySelector(target) : target;
        const button = document.createElement('button');
        const id = String(++nextWidget);
        button.type = 'button';
        button.textContent = ${JSON.stringify(challengeButton)};
        button.onclick = () => options.callback(${JSON.stringify(fixtureTurnstileToken)});
        container.append(button);
        widgets.set(id, button);
        return id;
      },
      reset() {},
      remove(id) { widgets.get(id)?.remove(); widgets.delete(id); },
    };
    const onload = new URL(document.currentScript.src).searchParams.get('onload');
    if (onload) queueMicrotask(() => window[onload]?.());
  })();
`;

let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: chromeExecutable(), headless: true });
});

after(async () => {
  await browser?.close();
});

async function until(check, message) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = check();
    if (result) return result;
    await wait(20);
  }
  assert.fail(message);
}

async function runScenario(options, check) {
  const fixture = await startProbeFixture(options);
  let context;
  try {
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: daytimeZone });
    context.setDefaultTimeout(8_000);
    const page = await context.newPage();
    const errors = [];
    const blockedSockets = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://challenges.cloudflare.com' && url.pathname.endsWith('/api.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: challengeScript });
      }
      if (url.origin === fixture.themeOrigin || url.origin === fixture.apiOrigin) return route.continue();
      return route.abort();
    });
    await context.routeWebSocket('**/*', (route) => {
      const url = new URL(route.url());
      if (url.origin.replace(/^ws/, 'http') === fixture.apiOrigin) {
        route.connectToServer();
        return;
      }
      blockedSockets.push(url.origin);
      return route.close({ code: 1008, reason: 'Fixture sockets use loopback' });
    });
    await check({ context, fixture, page });
    assert.deepEqual(errors, []);
    assert.deepEqual(blockedSockets, []);
    assert.deepEqual(fixture.strayRequests, []);
    assert.ok(fixture.requests.every(({ path, method }) => allowedApiRoutes.has(path) && method === 'GET'));
  } finally {
    await context?.close();
    await fixture.close();
  }
}

function calls(fixture, path) {
  return fixture.requests.filter((request) => request.path === path);
}

function serverLink(page) {
  return page.getByRole('link', { name: new RegExp(primaryServerName) }).first();
}

async function dashboardReady(page, fixture) {
  await serverLink(page).waitFor();
  const connection = await until(
    () => fixture.connections.find((entry) => entry.scope === 'all' && !entry.closed && entry.messages.some((message) => message.type === 'subscribe')),
    'Dashboard did not subscribe to its server IDs',
  );
  const message = connection.messages.find(({ type }) => type === 'subscribe');
  assert.deepEqual(message, { type: 'subscribe', scope: 'all', ids: [primaryServerId, secondaryServerId] });
  return connection;
}

async function detailReady(page, fixture) {
  await serverLink(page).click();
  await page.waitForURL((url) => url.hash.startsWith(`#/server/${primaryServerId}`));
  await page.locator('button[data-hours="0.167"]').waitFor();
  await until(
    () => fixture.connections.find((entry) => entry.scope === primaryServerId && entry.socket),
    'Detail did not open a single-server WebSocket',
  );
  await until(() => calls(fixture, '/api/history/all').length, 'Detail did not request history');
  assert.deepEqual(calls(fixture, '/api/server').map(({ id }) => id), [primaryServerId]);
  assert.deepEqual(calls(fixture, '/api/history/all').map(({ id, hours }) => [id, hours]), [[primaryServerId, '0.167']]);
}

async function authenticate(page, context, fixture, cookie) {
  await page.goto(`${fixture.themeOrigin}/__fixture_bootstrap`);
  await page.evaluate((token) => localStorage.setItem('jwt_token', token), fixtureJwt);
  if (cookie) {
    await context.addCookies([{ name: 'cfsm_auth', value: fixtureJwt, url: fixture.apiOrigin }]);
  }
  await page.goto(fixture.themeURL);
}

function waitForAdmin(page, fixture) {
  return page.waitForURL((url) => url.origin === fixture.apiOrigin && url.pathname === '/admin' && url.hash === '#/admin');
}

async function checkPalettes(page) {
  const button = page.getByTestId('theme-toggle');

  const palette = () => page.evaluate(() => {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const token = (name) => style.getPropertyValue(name).trim().toLowerCase().replace(/\s(\.\d)/g, ' 0$1');
    return {
      page: token('--page'),
      accent: token('--accent'),
    };
  });

  await page.locator('html[data-theme="light"]').waitFor();
  const light = await palette();
  assert.deepEqual(light, { page: '#faf9f5', accent: '#8c3f27' });
  assert.equal(await button.getAttribute('aria-label'), 'Switch to dark theme');

  await button.click();
  await page.locator('html[data-theme="dark"]').waitFor();
  const dark = await palette();
  assert.deepEqual(dark, { page: 'oklch(28.822% 0.022 277.508)', accent: 'oklch(75.461% 0.183 346.812)' });
  assert.equal(await button.getAttribute('aria-label'), 'Switch to light theme');

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Dashboard overflows the mobile viewport');
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function capturePreview(page, mode, options = {}) {
  const directory = process.env.CFSM_PREVIEW_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(directory, `tealcloud-monitor-${mode}.png`), animations: 'disabled', ...options });
}

async function holdRequest(page, match) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(match, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

async function checkSpinner(container) {
  const ring = container.locator('.loading-spinner');
  await ring.waitFor();
  assert.equal((await container.innerText()).trim(), '');
  assert.equal(await ring.evaluate(el => getComputedStyle(el).animationName), 'monitor-spin');
}

async function overviewRows(overview) {
  return overview.locator('.detail-summary').evaluateAll(cards => cards.map(card =>
    [...card.querySelectorAll('dt')].map(label => label.textContent.trim())));
}

const chineseOverviewRows = [
  ['CPU', '操作系统', '内核版本', 'IP'],
  ['内存', '磁盘', '负载', '运行时长'],
  ['实时带宽', '最近上报', '累计流量', '本月流量'],
];
const detailFontPath = /\/assets\/tealcloud-monitor-detail-[^/]+\.woff2$/;

test('the overview and detail fonts cover the static repertoire without duplicate glyphs', async () => {
  const encoded = await readUiFontCodePoints();
  const overview = await readUiFontCodePoints('overview');
  const detail = await readUiFontCodePoints('detail');
  const detected = new Set([...uiFontGlyphs].map(char => char.codePointAt(0)));
  for (const point of requiredUiCodePoints()) {
    assert.ok(encoded.has(point), 'Missing glyph in split fonts: ' + String.fromCodePoint(point));
    assert.ok(detected.has(point), 'Missing glyph in UI coverage table: ' + String.fromCodePoint(point));
  }
  for (const point of requiredUiCodePoints('overview')) {
    assert.ok(overview.has(point), 'Missing glyph in overview: ' + String.fromCodePoint(point));
  }
  assert.ok([...detail].every(point => !overview.has(point)));
  assert.deepEqual(detail, new Set([...detailUiGlyphs].map(char => char.codePointAt(0))));
  assert.ok([...detected].every(point => encoded.has(point)), 'The node name table claims an unavailable glyph');
  assert.equal(nodeNameFont('Tokyo Relay'), '');
  assert.equal(nodeNameFont('节点负载 A1'), 'node-name--ui');
  assert.equal(nodeNameFont('节点𰻞 A1'), 'node-name--system');
});

test('the dashboard waits for its fonts while the list loads independently', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    let detailFontRequests = 0;
    page.on('request', request => {
      if (detailFontPath.test(new URL(request.url()).pathname)) detailFontRequests++;
    });
    const deliverBundle = await holdRequest(page, /\/assets\/index-[^/]+\.js$/);
    const deliverList = await holdRequest(page, url => url.pathname === '/api/servers');
    const deliverFont = await holdRequest(page, /\/assets\/tealcloud-monitor-ui-[^/]+\.woff2$/);
    try {
      await page.goto(fixture.themeURL, { waitUntil: 'commit' });
      await checkSpinner(page.locator('.initial-status'));
      const preloads = await page.locator('link[rel="preload"][as="font"]').evaluateAll(links =>
        links.map(link => ({ url: link.href, crossOrigin: link.crossOrigin })));
      assert.ok(preloads.every(link => link.crossOrigin === 'anonymous'));
      for (const name of ['fugaz-one-latin-', 'noto-serif-latin-', 'tealcloud-monitor-ui-']) {
        assert.ok(preloads.some(link => new URL(link.url).pathname.includes('/assets/' + name)));
      }
      const fontResponse = await fetch(preloads[0].url);
      assert.equal(fontResponse.status, 200);
      assert.match(fontResponse.headers.get('cache-control'), /immutable/);
      await fontResponse.arrayBuffer();

      const listRequested = page.waitForRequest(request => new URL(request.url()).pathname === '/api/servers');
      deliverBundle();
      await listRequested;
      await page.locator('.site-nav').waitFor({ state: 'attached' });
      assert.equal(await page.locator('.site-nav').isVisible(), false);
      await checkSpinner(page.locator('.initial-status'));
      deliverFont();
      await page.getByText('在线节点', { exact: true }).waitFor();
      await page.locator('html[data-page-fonts="ready"]').waitFor();
      await checkSpinner(page.locator('.dashboard .loading-state'));
      assert.equal(detailFontRequests, 0, 'The detail font should wait for the overview cards');
      const values = page.locator('.dashboard-summary .summary-value strong');
      assert.deepEqual(await values.allTextContents(), ['—', '—', '—', '—']);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const offsets = await values.evaluateAll(items => items.map(item =>
          item.getBoundingClientRect().top - item.closest('.summary-panel').getBoundingClientRect().top));
        assert.ok(Math.max(...offsets) - Math.min(...offsets) < .5, 'Dash offsets at ' + width + 'px: ' + offsets);
      }
      const faces = await page.evaluate(() => [...document.fonts]
        .filter(face => face.status === 'loaded').map(face => face.family.replaceAll('"', '')));
      for (const family of ['Fugaz One', 'Noto Serif Variable', 'TealCloud Monitor UI']) {
        assert.ok(faces.includes(family), 'Font unavailable at first display: ' + family);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await capturePreview(page, 'dashboard-loading');
    } finally {
      deliverBundle();
      deliverList();
      deliverFont();
    }
    await dashboardReady(page, fixture);
  });
});

test('overview preloads the detail font and navigation reuses the request', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    let attempts = 0;
    let requested;
    const firstRequest = new Promise(resolve => { requested = resolve; });
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(detailFontPath, async route => {
      if (++attempts === 1) {
        requested();
        await held;
        return route.fulfill({ status: 404 });
      }
      return route.continue();
    });
    try {
      await page.goto(fixture.themeURL);
      await dashboardReady(page, fixture);
      await firstRequest;
      const status = page.locator('[data-detail-font-status]');
      assert.equal(await status.count(), 0);
      const detailApi = page.waitForRequest(request => new URL(request.url()).pathname === '/api/server');
      await serverLink(page).click();
      await detailApi;
      await checkSpinner(status);
      assert.equal(attempts, 1);
      assert.equal(await page.locator('.detail-header').isVisible(), false);
      release();
      const retry = status.getByRole('button', { name: '重试' });
      await retry.waitFor();
      assert.equal(await page.locator('.detail-header').isVisible(), false);
      await retry.click();
      await page.locator('.detail-header').waitFor();
      assert.equal(attempts, 2);

      await page.locator('.return-link').click();
      await dashboardReady(page, fixture);
      assert.equal(await status.count(), 0);
      await serverLink(page).click();
      await page.locator('.detail-header').waitFor();
      assert.equal(await status.count(), 0);
      assert.equal(attempts, 2);
    } finally {
      release();
    }
  });
});

test('a failed dashboard font keeps content hidden and retry reloads it', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    let fail = true;
    await page.route(/\/assets\/tealcloud-monitor-ui-[^/]+\.woff2$/, route =>
      fail ? route.fulfill({ status: 404 }) : route.continue());
    await page.goto(fixture.themeURL, { waitUntil: 'domcontentloaded' });
    const retry = page.locator('#font-loading').getByRole('button', { name: '重试' });
    await retry.waitFor();
    assert.equal(await page.locator('.site-nav').isVisible(), false);
    fail = false;
    await retry.click();
    await page.locator('html[data-page-fonts="ready"]').waitFor();
    await dashboardReady(page, fixture);
  });
});

test('the overview reveals node labels, protocol metadata, and flags together', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    const isDebianIcon = url => url.pathname === '/os-icons/os-debian.svg';
    const isJapanFlag = url => url.pathname === '/flags/jp.svg';
    const deliverIcon = await holdRequest(page, isDebianIcon);
    const deliverFlag = await holdRequest(page, isJapanFlag);
    const iconRequested = page.waitForRequest(request => isDebianIcon(new URL(request.url())));
    const flagRequested = page.waitForRequest(request => isJapanFlag(new URL(request.url())));
    const card = page.locator('.server-card').first();
    const filters = page.locator('.region-filter');
    const cardFlag = card.locator('img.flag');
    const filterFlag = filters.locator('img[src$="/flags/jp.svg"]');
    const meta = card.locator('.server-meta');
    const icon = meta.locator('.os img');
    async function assertLayout(width) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await meta.evaluate(element => {
        const badges = element.querySelectorAll('.protocol');
        const ipv6 = badges[1].getBoundingClientRect();
        const os = element.querySelector('.os').getBoundingClientRect();
        const text = element.querySelector('.os span');
        return {
          rowOffset: Math.abs((ipv6.y + ipv6.height / 2) - (os.y + os.height / 2)),
          gap: os.left - ipv6.right,
          overflow: os.right - element.getBoundingClientRect().right,
          textWidth: text.clientWidth,
          textOverflow: getComputedStyle(text).textOverflow,
        };
      });
      assert.ok(layout.rowOffset < 1 && layout.gap >= 0 && layout.overflow < 1 && layout.textWidth > 0,
        'Operating system layout at ' + width + 'px: ' + JSON.stringify(layout));
      if (width === 320) assert.equal(layout.textOverflow, 'ellipsis');
    }

    try {
      await page.goto(fixture.themeURL, { waitUntil: 'domcontentloaded' });
      await Promise.all([iconRequested, flagRequested]);
      await page.getByText('在线节点', { exact: true }).waitFor();
      assert.equal(await card.isVisible(), false);
      assert.equal(await filters.isVisible(), false);
      assert.equal(await meta.locator('.os span').textContent(), 'Debian 12 (bookworm)');
      assert.equal(await meta.locator('.os').getAttribute('title'), 'Debian GNU/Linux 12 (bookworm)');
      assert.equal(await icon.evaluate(image => image.complete), false);
      for (const width of [1440, 1400, 320]) await assertLayout(width);

      deliverFlag();
      await Promise.all([cardFlag.evaluate(image => image.decode()), filterFlag.evaluate(image => image.decode())]);
      assert.equal(await card.isVisible(), false);
      assert.equal(await filters.isVisible(), false);
    } finally {
      deliverFlag();
      deliverIcon();
    }
    await dashboardReady(page, fixture);
    for (const image of [cardFlag, filterFlag, icon]) {
      assert.equal(await image.isVisible(), true);
      assert.equal(await image.evaluate(node => node.complete && node.naturalWidth > 0), true);
    }
    for (const width of [1440, 1400, 320]) await assertLayout(width);
    await serverLink(page).click();
    await page.locator('.detail-overview').getByText('Debian GNU/Linux 12 (bookworm)', { exact: true }).waitFor();
  });
});

test('failed and late overview icons leave the text visible', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    const deliverFlag = await holdRequest(page, url => url.pathname === '/flags/de.svg');
    await page.route(/\/os-icons\/os-debian\.svg$/, route => route.fulfill({ status: 404 }));
    const flag = page.locator('.region-filter img[src$="/flags/de.svg"]');
    const icon = page.locator('.server-card .os img').first();
    try {
      await page.goto(fixture.themeURL, { waitUntil: 'commit' });
      await dashboardReady(page, fixture);
      assert.equal(await page.getByRole('button', { name: '德国 (DE)' }).isVisible(), true);
      assert.equal(await page.getByText('Debian 12 (bookworm)', { exact: true }).first().isVisible(), true);
      assert.equal(await flag.isVisible(), false);
      assert.equal(await icon.isVisible(), false);
    } finally {
      deliverFlag();
    }
    await flag.evaluate(image => image.decode());
    assert.equal(await flag.isVisible(), false);
  });
});

test('the detail CPU model and core count stay on one line', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    const reportedModel = 'Intel(R) Xeon(R) Platinum 8259CL CPU @ 2.50GHz';
    const compactModel = 'Intel Xeon Platinum 8259CL @ 2.50GHz';
    await page.route(url => url.pathname === '/api/server', async route => {
      const response = await route.fetch();
      const server = await response.json();
      await route.fulfill({ response, json: { ...server, cpu_info: reportedModel, cpu_cores: 2 } });
    });
    await page.goto(fixture.themeURL + 'server/' + primaryServerId, { waitUntil: 'commit' });
    const spec = page.locator('.cpu-spec');
    await spec.getByText(compactModel, { exact: true }).waitFor();
    assert.equal(await spec.getAttribute('title'), reportedModel + ' · 2 核');
    assert.equal(await spec.locator('.cpu-core-count').innerText(), '· 2 核');

    for (const width of [1440, 960, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await spec.evaluate(element => {
        const model = element.querySelector('.cpu-model');
        const count = element.querySelector('.cpu-core-count');
        const modelRect = model.getBoundingClientRect();
        const countRect = count.getBoundingClientRect();
        const specRect = element.getBoundingClientRect();
        return {
          sameRow: Math.abs(modelRect.top - countRect.top) < 1,
          lineHeight: specRect.height <= parseFloat(getComputedStyle(element).lineHeight) + 1,
          countFits: countRect.left >= modelRect.right && countRect.right <= specRect.right + 1,
          truncateModel: model.scrollWidth > model.clientWidth,
          coreWrap: getComputedStyle(count).whiteSpace,
        };
      });
      assert.ok(layout.sameRow && layout.lineHeight && layout.countFits, JSON.stringify({ width, ...layout }));
      assert.equal(layout.coreWrap, 'nowrap');
      if (width === 1440) assert.equal(layout.truncateModel, false);
      if (width === 320) assert.equal(layout.truncateModel, true);
    }
  });
});

test('detail reserves space during loading and restores the quota and node picker on reload', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    await page.goto(fixture.themeURL);
    await dashboardReady(page, fixture);
    const deliverDetail = await holdRequest(page, url => url.pathname === '/api/server');
    const deliverHistory = await holdRequest(page, url => url.pathname === '/api/history/all');
    const overview = page.locator('.detail-overview');
    const quota = overview.locator('.quota-value');
    const widths = [1440, 960, 390, 320];
    const heightsAtEachWidth = async (locator) => {
      const heights = [];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const height = await locator.evaluate(element => new Promise(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(element.getBoundingClientRect().height)));
        }));
        heights.push(height);
      }
      await page.setViewportSize({ width: widths[0], height: 900 });
      return heights;
    };
    const assertStableHeights = (area, loading, ready) => {
      for (const [index, height] of ready.entries()) {
        assert.ok(Math.abs(loading[index] - height) < 1,
          area + ' height at ' + widths[index] + 'px changed from ' + loading[index] + 'px to ' + height + 'px');
      }
    };
    let loadingHeights;
    try {
      await serverLink(page).click();
      await overview.getByRole('heading', { name: primaryServerName, exact: true }).waitFor();
      assert.deepEqual(await overviewRows(overview), chineseOverviewRows);
      assert.match(await quota.innerText(), /16\.9 GiB\s*\/\s*1,000 GiB/);
      await checkSpinner(page.locator('.history-initial'));
      assert.equal(await page.locator('.metric-chart').count(), 0);
      assert.equal(calls(fixture, '/api/server').length, 0);

      const historyRequested = page.waitForRequest(request => new URL(request.url()).pathname === '/api/history/all');
      deliverDetail();
      await historyRequested;
      await checkSpinner(page.locator('.history-initial'));
      assert.equal(await page.locator('.metric-chart').count(), 0);
      assert.equal(await overview.getByText('本月流量', { exact: true }).count(), 1);
      loadingHeights = await heightsAtEachWidth(page.locator('.history-initial'));
      await capturePreview(page, 'detail-loading');
    } finally {
      deliverDetail();
      deliverHistory();
    }
    const diskIO = page.locator('[data-chart="disk-io"] .chart-plot');
    await diskIO.waitFor();
    const chartHeights = await heightsAtEachWidth(page.locator('.chart-grid').filter({ has: page.locator('.metric-chart') }));
    assertStableHeights('History', loadingHeights, chartHeights);
    const deliverReloadDetail = await holdRequest(page, url => url.pathname === '/api/server');
    const deliverReloadHistory = await holdRequest(page, url => url.pathname === '/api/history/all');
    const deliverNodeChoices = await holdRequest(page, url => url.pathname === '/api/servers');
    const nodePicker = overview.getByRole('combobox', { name: '切换节点', exact: true });
    try {
      await page.reload();
      await checkSpinner(overview.locator('.overview-pending'));
      assert.equal(await overview.locator('h1').innerText(), '');
      assert.equal(await overview.locator('.detail-summary').count(), 3);
      const reservedHeights = await heightsAtEachWidth(overview);
      await capturePreview(page, 'overview-loading', { fullPage: true });
      deliverReloadDetail();
      await overview.getByRole('heading', { name: primaryServerName, exact: true }).waitFor();
      assert.match(await quota.innerText(), /16\.9 GiB\s*\/\s*1,000 GiB/);
      assert.ok(await quota.locator('.quota-track').isVisible());
      assert.deepEqual(await overviewRows(overview), chineseOverviewRows);
      await checkSpinner(page.locator('.history-initial'));
      deliverReloadHistory();
      await diskIO.waitFor();
      assert.equal(await nodePicker.count(), 0);
      deliverNodeChoices();
      await nodePicker.waitFor();
      assertStableHeights('Overview', reservedHeights, await heightsAtEachWidth(overview));
    } finally {
      deliverReloadDetail();
      deliverReloadHistory();
      deliverNodeChoices();
    }
    await nodePicker.selectOption('0:' + secondaryServerId);
    await overview.getByRole('heading', { name: 'Frankfurt Archive', exact: true }).waitFor();
    await until(() => calls(fixture, '/api/server').some(({ id }) => id === secondaryServerId), 'Switching nodes after a reload did not request the selected node');
    assert.equal(calls(fixture, '/api/servers').length, 2);
    assert.deepEqual(calls(fixture, '/api/server').map(({ id }) => id), [primaryServerId, primaryServerId, secondaryServerId]);
  });
});

test('Chinese appearance and responsive history view', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    await page.addInitScript(() => {
      localStorage.setItem('cfsm_finance_exchange_rates_cny_v1', JSON.stringify({
        base: 'CNY', date: '2026-01-01', rates: { EUR: 0.125 },
      }));
    });
    await page.goto(fixture.themeURL);
    await dashboardReady(page, fixture);
    await page.getByRole('heading', { name: '服务器概览' }).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    const overview = page.locator('.dashboard-summary');
    assert.deepEqual((await overview.locator('.summary-label').allTextContents()).map(text => text.trim()),
      ['在线节点', '实时带宽', '累计流量', '资产概览']);
    const status = overview.locator('.nodes');
    assert.match(await status.locator('.summary-value').innerText(), /1\s*\/\s*2/);
    assert.equal(await status.getByText('离线 1', { exact: true }).count(), 0);
    const bars = await status.locator('.node-track > span').evaluateAll(segments =>
      segments.map(segment => segment.style.getPropertyValue('--online-fill')));
    assert.deepEqual(bars, ['100%', '0%']);
    const barHeights = await status.locator('.node-track > span').evaluateAll(segments =>
      segments.map(segment => segment.getBoundingClientRect().height));
    assert.deepEqual(barHeights, [6, 6]);
    const barColors = await status.locator('.node-track > span').evaluateAll(segments =>
      segments.map(segment => getComputedStyle(segment).backgroundImage));
    assert.match(barColors[0], /rgb\(58, 143, 103\) 100%/);
    assert.match(barColors[1], /rgb\(200, 67, 60\) 0%/);
    const traffic = overview.locator('.traffic');
    assert.match(await traffic.locator('.summary-value').innerText(), /42\.5\s+GiB/);
    const colorOf = element => getComputedStyle(element).color;
    assert.equal(await traffic.locator('.summary-value strong').evaluate(colorOf),
      await traffic.locator('.summary-label svg').evaluate(colorOf));
    const assets = overview.locator('.assets');
    assert.equal(await assets.locator('.summary-value strong').innerText(), '￥47.00');
    const assetCaption = assets.getByText('实时汇率计算', { exact: true });
    assert.equal(await assetCaption.count(), 1);
    assert.equal(await assetCaption.getAttribute('title'), '月均费用 · 参考汇率');
    assert.ok((await assetCaption.boundingBox()).y >= (await assets.locator('.summary-value').boundingBox()).y);
    const mainSizes = await overview.locator('.summary-value strong').evaluateAll(values =>
      values.map(value => getComputedStyle(value).fontSize));
    assert.equal(new Set(mainSizes).size, 1);
    const accents = await overview.locator('.summary-label svg').evaluateAll(icons =>
      icons.map(icon => getComputedStyle(icon).color));
    assert.equal(new Set(accents).size, 4);
    const spacing = await overview.locator('.summary-panel').evaluateAll(panels => panels.map(panel => {
      const card = panel.getBoundingClientRect();
      const [heading, value, detail] = [...panel.children].map(row => row.getBoundingClientRect());
      return {
        top: heading.top - card.top, bottom: card.bottom - detail.bottom,
        before: value.top - heading.bottom, after: detail.top - value.bottom, valueTop: value.top,
      };
    }));
    for (const { top, bottom, before, after, valueTop } of spacing) {
      assert.ok(Math.abs(top - bottom) < 0.25, 'Card padding is asymmetric');
      assert.ok(Math.abs(before - after) < 0.25, 'Main value is not centered between rows');
      assert.ok(Math.abs(valueTop - spacing[0].valueTop) < 0.25, 'Main values are misaligned across cards');
    }
    const bandwidth = overview.locator('.bandwidth');
    const textStyle = element => {
      const { color, fontSize, fontWeight } = getComputedStyle(element);
      return { color, fontSize, fontWeight };
    };
    const captionTextStyle = await assetCaption.evaluate(textStyle);
    assert.equal(captionTextStyle.fontWeight, '700');
    assert.deepEqual(captionTextStyle, await bandwidth.locator('.summary-directions').evaluate(textStyle));
    for (const [metric, outIcon, inIcon] of [
      [bandwidth, '.lucide-arrow-up', '.lucide-arrow-down'],
      [traffic, '.traffic-direction-icon.outbound', '.traffic-direction-icon:not(.outbound)'],
    ]) {
      const valueBox = await metric.locator('.summary-value').boundingBox();
      const directions = metric.locator('.summary-directions');
      const directionsBox = await directions.boundingBox();
      assert.equal(directionsBox.x, valueBox.x);
      assert.ok(directionsBox.y >= valueBox.y + valueBox.height);
      assert.equal(await directions.locator(outIcon).count(), 1);
      assert.equal(await directions.locator(inIcon).count(), 1);
    }
    const labelBox = await bandwidth.locator('.summary-label span').boundingBox();
    const iconBox = await bandwidth.locator('.summary-label svg').boundingBox();
    assert.ok(iconBox.x > labelBox.x + labelBox.width);
    const card = page.getByRole('article', { name: primaryServerName });
    assert.match(await card.locator('.quota').innerText(), /983\.1 GiB[\s\S]*16\.9 GiB \/ 1,000 GiB/);
    assert.equal(await card.getByText('IPv6', { exact: true }).count(), 1);
    assert.equal(await card.getByText('到期', { exact: true }).count(), 1);
    const cards = page.locator('.server-card');
    assert.equal(await cards.getByText(/^(亚太|欧洲)$/).count(), 0);
    const unlimitedQuota = page.getByRole('article', { name: 'Frankfurt Archive' }).locator('.quota');
    assert.match(await unlimitedQuota.innerText(), /本月流量\s+3\.8 GiB\s+不限流量/);
    const quotaMeters = await cards.locator('.quota .meter').evaluateAll(meters => meters.map(meter => {
      const { y, height } = meter.getBoundingClientRect();
      const color = getComputedStyle(meter.firstElementChild || meter).backgroundColor;
      return { y, height, color };
    }));
    assert.equal(quotaMeters.length, 2);
    assert.equal(quotaMeters[0].y, quotaMeters[1].y);
    assert.equal(quotaMeters[0].height, quotaMeters[1].height);
    assert.notEqual(quotaMeters[0].color, quotaMeters[1].color);
    assert.equal(quotaMeters[1].color, 'rgb(119, 37, 207)');
    const trackPositions = elements => elements.map(element => {
      const { x, width } = element.getBoundingClientRect();
      return { x, width };
    });
    const overviewTracks = await overview.locator('.summary-panel').evaluateAll(trackPositions);
    assert.deepEqual(await cards.evaluateAll(trackPositions), overviewTracks.slice(0, 2));
    const columnWidths = element => getComputedStyle(element).gridTemplateColumns.split(' ').map(parseFloat);
    const gridWidths = await page.locator('.server-grid').evaluate(columnWidths);
    const summaryWidths = await overview.evaluate(columnWidths);
    assert.equal(gridWidths.length, 4);
    assert.ok(gridWidths.every((width, index) => Math.abs(width - summaryWidths[index]) < 0.25));
    const bandwidthColor = await bandwidth.locator('.summary-directions svg').first().evaluate(colorOf);
    assert.deepEqual(await card.locator('.transfer-rate svg').evaluateAll(icons =>
      icons.map(icon => getComputedStyle(icon).color)), [bandwidthColor, bandwidthColor]);
    const transferColors = icons => icons.map(icon => getComputedStyle(icon).color);
    const trafficColors = await traffic.locator('.traffic-direction-icon').evaluateAll(transferColors);
    assert.deepEqual(await card.locator('.transfer-total .traffic-direction-icon').evaluateAll(transferColors), trafficColors);
    const trafficColor = await traffic.locator('.summary-label svg').evaluate(colorOf);
    assert.deepEqual(trafficColors, [trafficColor, trafficColor]);
    const footerColor = await card.locator('.uptime svg').evaluate(colorOf);
    assert.equal(await card.locator('.price svg.lucide-circle-dollar-sign').evaluate(colorOf), footerColor);
    const alignment = await cards.evaluateAll(cards => {
      const marker = document.createElement('span');
      marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      const baseline = element => {
        element.prepend(marker);
        const y = marker.getBoundingClientRect().y;
        marker.remove();
        return y;
      };
      return cards.map(card => {
        const metrics = [...card.querySelectorAll('.resource dt, .quota dt, .transfer dt')].map(label => ({
          label: label.textContent.trim(), offset: baseline(label) - baseline(label.nextElementSibling),
        }));
        const footer = card.querySelector('.card-footer');
        return {
          metrics,
          labels: [...footer.querySelectorAll('dt')].map(baseline),
          values: [...footer.querySelectorAll('dd')].map(baseline),
          bottom: footer.getBoundingClientRect().bottom,
        };
      });
    });
    for (const { metrics, labels, values, bottom } of alignment) {
      for (const { label, offset } of metrics) {
        assert.ok(Math.abs(offset) < 1, label + ' baseline offset ' + offset);
      }
      assert.equal(bottom, alignment[0].bottom);
      assert.ok(labels.every(y => Math.abs(y - alignment[0].labels[0]) < 1), 'Footer labels do not align');
      assert.ok(values.every(y => Math.abs(y - alignment[0].values[0]) < 1), 'Footer values do not align');
    }
    for (const width of [1440, 1280, 1170, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const readings = await card.locator('.transfer-rate').evaluateAll(rows => {
        const marker = document.createElement('span');
        marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        const baseline = element => {
          element.prepend(marker);
          const { y } = marker.getBoundingClientRect();
          marker.remove();
          return y;
        };
        return rows.map(row => {
          const [label, amount, unit] = ['dt', 'strong', 'small'].map(selector => row.querySelector(selector));
          return {
            labelSize: getComputedStyle(label).fontSize,
            unitSize: getComputedStyle(unit).fontSize,
            labelOffset: baseline(label) - baseline(unit),
            amountOffset: baseline(amount) - baseline(unit),
            overflow: unit.getBoundingClientRect().right - row.getBoundingClientRect().right,
          };
        });
      });
      assert.equal(readings.length, 2);
      for (const reading of readings) {
        assert.equal(reading.unitSize, reading.labelSize);
        assert.ok(Math.abs(reading.labelOffset) < 1 && Math.abs(reading.amountOffset) < 1,
          'Rate reading wraps at ' + width + 'px: ' + JSON.stringify(reading));
        assert.ok(reading.overflow < 1, 'Rate unit overflows the row at ' + width + 'px');
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const filters = page.getByRole('group', { name: '按地区筛选' });
    const highlight = filters.locator('.region-filter-highlight');
    const filterBox = await filters.boundingBox();
    const summaryBox = await overview.boundingBox();
    assert.equal(filterBox.x, summaryBox.x);
    assert.equal(filterBox.width, summaryBox.width);
    const gridBox = await page.locator('.server-grid').boundingBox();
    assert.equal(filterBox.y - (summaryBox.y + summaryBox.height), 16);
    assert.equal(gridBox.y - (filterBox.y + filterBox.height), 16);
    assert.equal(await filters.getByRole('button').count(), 3);
    const japan = filters.getByRole('button', { name: '日本 (JP)', exact: true });
    const germany = filters.getByRole('button', { name: '德国 (DE)', exact: true });
    const fontSize = element => getComputedStyle(element).fontSize;
    assert.equal(await japan.evaluate(fontSize), await status.locator('.summary-label').evaluate(fontSize));
    assert.equal(await japan.innerText(), 'JP');
    assert.equal(await germany.innerText(), 'DE');
    assert.match(await japan.locator('img').getAttribute('src'), /\/flags\/jp\.svg$/);
    assert.match(await germany.locator('img').getAttribute('src'), /\/flags\/de\.svg$/);
    await page.waitForFunction(() => [...document.querySelectorAll('.region-filter img')]
      .every(flag => flag.complete && flag.naturalWidth > 0));
    const highlightIsAligned = () => {
      const pill = document.querySelector('.region-filter-highlight');
      const selected = pill?.parentElement.querySelector('button[aria-pressed="true"]');
      if (!selected) return false;
      const current = pill.getBoundingClientRect();
      const expected = selected.getBoundingClientRect();
      return ['x', 'y', 'width', 'height'].every(key => Math.abs(current[key] - expected[key]) < 0.5);
    };
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(highlightIsAligned);
    const startingPill = await highlight.boundingBox();
    const corners = await highlight.evaluate(inner => {
      const outer = inner.parentElement;
      const bounds = outer.getBoundingClientRect();
      const pill = inner.getBoundingClientRect();
      const innerRadius = parseFloat(getComputedStyle(inner).borderTopLeftRadius);
      const outerRadius = parseFloat(getComputedStyle(outer).borderTopLeftRadius);
      return { innerRadius, inset: outerRadius - innerRadius, x: pill.left - bounds.left, y: pill.top - bounds.top };
    });
    assert.ok(corners.innerRadius > 0 && corners.innerRadius < startingPill.height / 2);
    assert.ok(Math.abs(corners.x - corners.y - 1.6) < 0.25 && Math.abs(corners.y - corners.inset) < 0.25);
    assert.ok(await highlight.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) > 0));
    await japan.click();
    assert.equal(await page.locator('.server-card').count(), 1);
    assert.equal(await page.getByRole('article', { name: primaryServerName }).count(), 1);
    await page.waitForFunction(highlightIsAligned);
    const selectedPill = await highlight.boundingBox();
    assert.ok(selectedPill.x > startingPill.x);
    await germany.click();
    assert.equal(await page.locator('.server-card').count(), 1);
    assert.equal(await page.getByRole('article', { name: 'Frankfurt Archive' }).count(), 1);
    await page.waitForFunction(highlightIsAligned);
    await filters.getByRole('button', { name: '全部节点' }).click();
    assert.equal(await page.locator('.server-card').count(), 2);
    await page.waitForFunction(highlightIsAligned);
    const nav = page.getByRole('navigation');
    const overviewLink = nav.getByRole('link', { name: '概览' });
    const brandLink = nav.getByRole('link', { name: 'Server Monitor', exact: true });
    async function checkCapsuleSize() {
      const { y, height } = await nav.boundingBox();
      assert.equal(Math.round(y), 24);
      assert.equal(Math.round(height), 64);
      assert.equal(await brandLink.evaluate(el => getComputedStyle(el).fontSize), '20px');
      assert.equal(await overviewLink.evaluate(el => getComputedStyle(el).fontSize), '18px');
    }
    await checkCapsuleSize();
    const toggle = nav.getByRole('button', { name: '切换到夜间主题' });
    const exit = nav.getByRole('link', { name: '返回主站' });
    assert.equal(await page.title(), 'TealCloud | 探针');
    const faviconUrl = await page.locator('link[rel="icon"]').evaluate(link => link.href);
    const favicon = await page.request.get(faviconUrl);
    assert.equal(favicon.status(), 200);
    assert.deepEqual(await favicon.body(), await readFile(new URL('../src/favicon.ico', import.meta.url)));
    const overviewBox = await overviewLink.boundingBox();
    assert.equal(Math.round(overviewBox.width), 70);
    assert.equal(Math.round(overviewBox.height), 40);
    assert.equal(await overviewLink.locator('svg').count(), 0);
    assert.equal(await overviewLink.getAttribute('title'), null);
    assert.equal(await brandLink.getAttribute('title'), null);
    assert.equal(await toggle.getAttribute('title'), '切换主题');
    assert.equal(await exit.getAttribute('href'), 'https://tealcloud.cc/');
    assert.ok((await exit.boundingBox()).x > (await toggle.boundingBox()).x);
    for (const link of [overviewLink, brandLink]) {
      assert.equal(await link.evaluate(el => getComputedStyle(el).color), 'rgb(137, 65, 41)');
    }
    for (const control of [overviewLink, brandLink, nav.getByRole('link', { name: '管理后台' }), toggle, exit]) {
      await control.hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.site-nav :is(.wordmark, .overview-link, .icon-button):hover')).boxShadow !== 'none');
    }
    await page.mouse.move(1, 1);
    await page.setViewportSize({ width: 1440, height: 680 });
    await page.evaluate(() => window.scrollTo(0, 320));
    await page.waitForFunction(() => document.querySelector('.site-nav').getBoundingClientRect().bottom < 0);
    await page.evaluate(() => window.scrollBy(0, -80));
    await page.waitForFunction(() => window.scrollY > 20 && document.querySelector('.site-nav').getBoundingClientRect().top >= 23);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.setViewportSize({ width: 1440, height: 900 });
    await capturePreview(page, 'cards-light', { fullPage: true });
    await page.getByRole('button', { name: '切换到夜间主题' }).click();
    await page.locator('html[data-theme="dark"]').waitFor();
    await page.mouse.move(1, 1);
    await capturePreview(page, 'cards-dark', { fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkCapsuleSize();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Cards overflow the mobile viewport');
    assert.ok(await page.locator('.wordmark').evaluate(title => title.scrollWidth <= title.clientWidth), 'Mobile title is clipped');
    assert.ok(await overviewLink.isVisible());
    assert.ok(await exit.isVisible());
    await capturePreview(page, 'cards-mobile', { fullPage: true });
    await page.setViewportSize({ width: 320, height: 760 });
    await checkCapsuleSize();
    assert.ok(await brandLink.evaluate(title => {
      const capsule = title.closest('.site-nav').getBoundingClientRect();
      const link = title.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(title);
      return [...text.getClientRects()].every(rect => rect.top >= capsule.top && rect.bottom <= capsule.bottom &&
        rect.left >= link.left && rect.right <= link.right);
    }), 'Title is outside the capsule at 320px');
    await page.setViewportSize({ width: 1440, height: 900 });

    const summaryLabelSize = await page.locator('.nodes .summary-label').evaluate(element => getComputedStyle(element).fontSize);
    const headingAlignment = (heading, selectors) => {
      const atCenter = element => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      const [name, status] = selectors.map(selector => heading.querySelector(selector));
      return Math.max(Math.abs(atCenter(name) - atCenter(status)),
        Math.abs(atCenter(status.firstElementChild) - atCenter(status)));
    };
    for (const heading of await page.locator('.card-heading').all()) {
      assert.ok(Math.abs(await heading.evaluate(headingAlignment, ['h2', '.card-status'])) < 1);
    }

    const bandwidthArrows = arrows => arrows.map(arrow => ({
      direction: arrow.classList.contains('lucide-arrow-up') ? 'up' : 'down',
      width: arrow.getBoundingClientRect().width,
      color: getComputedStyle(arrow).color,
    }));
    const homeArrows = await bandwidth.locator('.summary-directions svg').evaluateAll(bandwidthArrows);
    await detailReady(page, fixture);
    const detailOverview = page.locator('.detail-overview');
    assert.equal(await page.locator('.return-link').evaluate(element => getComputedStyle(element).fontSize), summaryLabelSize);
    assert.equal(await detailOverview.getByText('内核版本', { exact: true }).count(), 1);
    assert.equal(await detailOverview.getByText('6.1.0-42-amd64', { exact: true }).count(), 1);
    assert.equal(await detailOverview.getByText('架构', { exact: true }).count(), 0);
    assert.equal(await detailOverview.getByText('amd64', { exact: true }).count(), 0);
    assert.equal(await detailOverview.getByText('磁盘', { exact: true }).count(), 1);
    assert.ok(Math.abs(await detailOverview.locator('.node-heading').evaluate(headingAlignment, ['h1', '.status'])) < 1);
    assert.equal(await detailOverview.locator('.detail-summary').count(), 3);
    assert.deepEqual(await detailOverview.getByRole('heading', { level: 2 }).allTextContents(), ['系统', '资源', '网络']);
    const networkSpeed = detailOverview.locator('.detail-row').filter({ hasText: '实时带宽' }).locator('dd');
    assert.deepEqual(await networkSpeed.locator('svg').evaluateAll(bandwidthArrows), homeArrows);
    assert.match(await networkSpeed.innerText(), /KiB\/s[\s\S]*KiB\/s/);

    const chartGroup = page.locator('.chart-grid:not([inert]) .metric-chart');
    const rateChart = chartGroup.filter({ has: page.getByRole('heading', { name: '实时网速', exact: true }) });
    assert.equal(await rateChart.locator('.chart-reading strong').innerText(), '461.6 KiB/s');
    assert.equal(await rateChart.locator('.legend-item').count(), 2);
    const loadMode = page.getByRole('button', { name: '负载', exact: true });
    const pingMode = page.getByRole('button', { name: 'Ping', exact: true });
    async function checkSelection(button) {
      const group = button.locator('..');
      await page.waitForFunction(root => {
        const marker = root.querySelector('.segmented-highlight');
        const selected = root.querySelector('button[aria-pressed="true"]');
        if (!marker || !selected) return false;
        const from = marker.getBoundingClientRect();
        const to = selected.getBoundingClientRect();
        return ['x', 'y', 'width', 'height'].every(key => Math.abs(from[key] - to[key]) < .5);
      }, await group.elementHandle());
      const marker = group.locator('.segmented-highlight');
      assert.match(await marker.evaluate(element => getComputedStyle(element).transitionProperty), /transform/);
      return marker;
    }
    await chartGroup.locator('svg').first().waitFor();
    assert.equal(await loadMode.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.history-period, .history-coverage').count(), 0);
    const chartNames = ['CPU', '内存', '磁盘 I/O', '实时网速', '连接数', '进程数'];
    assert.deepEqual(await chartGroup.getByRole('heading', { level: 3 }).allTextContents(), chartNames);
    const diskIO = page.locator('[data-chart="disk-io"]');
    await diskIO.locator('.chart-plot').waitFor();
    assert.equal(await diskIO.locator('.trace').count(), 2);
    assert.equal(await page.locator('[data-chart="memory"] .legend-item').count(), 1);
    assert.match(await diskIO.locator('.legend').innerText(), /读取\s+96 KiB\/s[\s\S]*写入\s+480 KiB\/s/);

    await page.setViewportSize({ width: 1440, height: 620 });
    await page.evaluate(() => {
      const controls = document.querySelector('.history-controls').getBoundingClientRect();
      window.scrollTo(0, controls.top + scrollY - 115);
    });
    const pingScroll = await page.evaluate(() => scrollY);
    assert.ok(pingScroll > 100);
    const loadGridHeight = (await page.locator('.chart-grid').boundingBox()).height;
    await pingMode.click();
    const pingBox = await page.locator('.ping-grid .metric-chart').boundingBox();
    assert.ok(Math.abs(pingBox.height - loadGridHeight) < 1, "Ping height differs from the load grid");
    const pingPlot = await page.locator('.ping-grid .chart-plot').boundingBox();
    assert.ok(pingPlot.y + pingPlot.height <= pingBox.y + pingBox.height, "Ping plot extends beyond its card");
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - pingScroll) <= 1, "Switching to Ping moved the viewport");
    const latency = page.getByRole('button', { name: '网络延迟', exact: true });
    const loss = page.getByRole('button', { name: '丢包率', exact: true });
    assert.equal(await pingMode.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.history-period, .history-coverage').count(), 0);
    await checkSelection(pingMode);
    assert.equal(await latency.getAttribute('aria-pressed'), 'true');
    await chartGroup.locator('.legend strong').filter({ hasText: /ms$/ }).first().waitFor();
    const initialProbeMarker = await (await checkSelection(latency)).elementHandle();
    await loss.click();
    assert.equal(await loss.getAttribute('aria-pressed'), 'true');
    const lossMarker = await checkSelection(loss);
    assert.ok(await lossMarker.evaluate((current, previous) => current === previous, initialProbeMarker));
    assert.equal(await loss.evaluate(colorOf), await chartGroup.locator('.chart-heading h3 svg').evaluate(colorOf));
    await chartGroup.locator('.legend strong').filter({ hasText: /%$/ }).first().waitFor();
    await latency.click();
    await chartGroup.locator('.legend strong').filter({ hasText: /ms$/ }).first().waitFor();
    await loadMode.click();
    await chartGroup.getByRole('heading', { name: /CPU/ }).waitFor();
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - pingScroll) <= 1, "Returning to load moved the viewport");
    assert.equal(calls(fixture, '/api/history/all').length, 1);
    assert.equal(await page.locator('.metric-chart[data-chart="connections"] .trace').count(), 2);
    assert.equal(await page.locator('.metric-chart[data-chart="processes"] .trace').count(), 1);

    await page.setViewportSize({ width: 1440, height: 620 });
    await page.evaluate(() => {
      const controls = document.querySelector('.history-controls').getBoundingClientRect();
      window.scrollTo(0, controls.top + scrollY - 115);
    });
    assert.ok(await page.evaluate(() => scrollY > 100));
    for (const control of [page.locator('button[data-hours="0.5"]'), page.getByRole('button', { name: '刷新', exact: true })]) {
      let respond;
      const hold = new Promise(resolve => { respond = resolve; });
      await page.route(url => url.pathname === '/api/history/all', async route => {
        await hold;
        await route.continue();
      }, { times: 1 });
      const y = await page.evaluate(() => scrollY);
      try {
        await control.click();
        await page.locator('.chart-grid[aria-busy="true"]').waitFor();
        assert.equal(await chartGroup.locator('.chart-plot').count(), 6);
        assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) <= 1, 'History loading moved the viewport');
      } finally {
        respond();
      }
      await page.locator('.chart-grid[aria-busy="false"]').waitFor();
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) <= 1, 'History response moved the viewport');
    }
    assert.deepEqual(calls(fixture, '/api/history/all').map(({ hours }) => hours), ['0.167', '0.5', '0.5']);
    await checkSelection(page.locator('button[data-hours="0.5"]'));
    const dots = await chartGroup.locator('.chart-point').evaluateAll(points => points.map(point => ({
      stroke: point.getAttribute('vector-effect'), cap: getComputedStyle(point).strokeLinecap,
    })));
    assert.ok(dots.length > 0);
    assert.ok(dots.every(dot => dot.stroke === 'non-scaling-stroke' && dot.cap === 'round'));

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const gapSwitch = page.getByRole('switch', { name: '断点连线' });
    let priorClip;
    for (const checked of ['true', 'false']) {
      await gapSwitch.click();
      assert.equal(await gapSwitch.getAttribute('aria-checked'), checked);
      const clip = chartGroup.locator('.trace-sweep').first();
      assert.match(await clip.evaluate(rect => getComputedStyle(rect).animationName), /reveal-trace/);
      if (priorClip) assert.ok(await clip.evaluate((rect, older) => rect !== older, priorClip));
      priorClip = await clip.elementHandle();
    }

    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.waitForFunction(() => {
      const summary = document.querySelector('.detail-summary').getBoundingClientRect().height;
      return [...document.querySelectorAll('.metric-chart')].every(chart =>
        Math.abs(chart.getBoundingClientRect().height - summary) < 1);
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.querySelector('.site-nav').getBoundingClientRect().top >= 23);
    await capturePreview(page, 'detail', { fullPage: true });
    await page.getByRole('button', { name: '切换到日间主题' }).click();
    await page.locator('html[data-theme="light"]').waitFor();
    await capturePreview(page, 'detail-light', { fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Detail overflows the mobile viewport');
    await capturePreview(page, 'detail-mobile', { fullPage: true });

    const nodeSelect = page.getByRole('combobox', { name: '切换节点', exact: true });
    const secondaryNode = nodeSelect.locator('option').filter({ hasText: 'Frankfurt Archive' });
    const primaryConnection = fixture.connections.find((entry) => entry.scope === primaryServerId && !entry.closed);
    assert.ok(primaryConnection);
    const priorOverview = await detailOverview.elementHandle();
    let deliverNode;
    let deliverHistory;
    let waitingForHistory = false;
    const holdNode = new Promise(resolve => { deliverNode = resolve; });
    const holdHistory = new Promise(resolve => { deliverHistory = resolve; });
    await page.route(url => url.pathname === '/api/server' && url.searchParams.get('id') === secondaryServerId, async route => {
      await holdNode;
      await route.continue();
    }, { times: 1 });
    await page.route(url => url.pathname === '/api/history/all' && url.searchParams.get('id') === secondaryServerId, async route => {
      waitingForHistory = true;
      await holdHistory;
      await route.continue();
    }, { times: 1 });
    try {
      await nodeSelect.selectOption(await secondaryNode.evaluate(option => option.value));
      await page.locator('.detail-header[aria-busy="true"]').waitFor();
      await detailOverview.getByRole('heading', { name: 'Frankfurt Archive', exact: true }).waitFor();
      await checkSpinner(page.locator('.history-initial'));
      assert.equal(await chartGroup.count(), 0);
      deliverNode();
      await until(() => waitingForHistory, 'Selected node metadata did not trigger history');
      assert.deepEqual(await overviewRows(detailOverview), chineseOverviewRows);
      await checkSpinner(page.locator('.history-initial'));
    } finally {
      deliverNode();
      deliverHistory();
    }
    await page.waitForURL((url) => url.hash.startsWith(`#/server/${secondaryServerId}`));
    await page.getByRole('heading', { name: 'Frankfurt Archive', exact: true }).waitFor();
    assert.equal(await detailOverview.getByText('6.1.0-33-amd64', { exact: true }).count(), 1);
    assert.equal(await networkSpeed.innerText(), '—');
    await diskIO.getByText('该时间范围内暂无样本。', { exact: true }).waitFor();
    assert.equal(await diskIO.locator('.trace').count(), 0);
    assert.ok(await detailOverview.evaluate((current, before) => current === before, priorOverview));
    assert.ok(Math.abs(await detailOverview.locator('.node-heading').evaluate(headingAlignment, ['h1', '.status'])) < 1);
    await until(() => primaryConnection.closed, 'Previous node retained its WebSocket');
    await until(
      () => fixture.connections.some((entry) => entry.scope === secondaryServerId && entry.socket && !entry.closed),
      'Switching nodes did not connect to the selected node',
    );
    await until(() => calls(fixture, '/api/history/all').some(({ id }) => id === secondaryServerId), 'Selected node history was not requested');
    assert.deepEqual(calls(fixture, '/api/server').map(({ id }) => id), [primaryServerId, secondaryServerId]);
    assert.equal(calls(fixture, '/api/servers').length, 1);
  });
});

test('dashboard honors visibility settings for price, expiration, and traffic quotas', { timeout: 30_000 }, async () => {
  await runScenario({ showMetadata: false }, async ({ page, fixture }) => {
    await page.goto(fixture.themeURL);
    await dashboardReady(page, fixture);
    await page.getByText('Prices are private', { exact: true }).waitFor();
    assert.equal(await page.locator('.quota').count(), 0);
    const card = page.getByRole('article', { name: primaryServerName });
    assert.equal(await card.getByText('Expires', { exact: true }).count(), 0);
    assert.equal(await card.getByText('Cost', { exact: true }).count(), 0);
    await page.goto(fixture.themeURL + 'server/' + primaryServerId);
    await page.reload();
    const overview = page.locator('.detail-overview');
    await overview.getByRole('heading', { name: 'Network', exact: true }).waitFor();
    const month = overview.locator('.detail-row').filter({ hasText: 'Monthly traffic' });
    assert.equal(await month.locator('dd').innerText(), '—');
    assert.deepEqual((await overviewRows(overview)).map(rows => rows.length), [4, 4, 4]);
  });
});

test('a rejected Turnstile token waits for an explicit retry', { timeout: 30_000 }, async () => {
  await runScenario({ turnstile: true }, async ({ page, fixture }) => {
    await page.goto(fixture.themeURL);
    const challenge = page.getByRole('button', { name: challengeButton });
    await challenge.waitFor();
    fixture.failNext('/api/config', 403);
    await challenge.click();
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    assert.equal(await challenge.count(), 0);
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 1);
    await retry.click();
    await challenge.click();
    await dashboardReady(page, fixture);
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 2);
  });
});

test('public dashboard and detail use scoped live updates, one initial list, and bounded history reads', { timeout: 30_000 }, async () => {
  const output = await readdir(new URL('../dist', import.meta.url));
  assert.deepEqual(output.sort(), ['assets', 'index.html']);

  await runScenario({}, async ({ page, fixture }) => {
    await page.addInitScript(() => {
      Object.defineProperties(document, {
        hidden: { get: () => Boolean(window.fixturePageHidden) },
        visibilityState: { get: () => window.fixturePageHidden ? 'hidden' : 'visible' },
      });
    });
    await page.goto(fixture.themeURL);
    const initial = await dashboardReady(page, fixture);
    assert.equal(await page.getByRole('link', { name: 'Powered by CF Server Monitor', exact: true }).count(), 0);
    const probes = page.locator('.server-card').filter({ has: serverLink(page) }).locator('.node-probes');
    assert.equal(await probes.locator('li').count(), 2);
    assert.equal(await probes.locator('.probe-value').filter({ hasText: /Timeout$/ }).count(), 1);
    assert.equal(await probes.locator('.probe-value').filter({ hasText: /\s0%$/ }).count(), 2);
    await checkPalettes(page);
    assert.equal(calls(fixture, '/api/config').length, 1);
    assert.equal(calls(fixture, '/api/servers').length, 1);
    assert.equal(calls(fixture, '/api/history/all').length, 0);
    assert.ok(fixture.requests.every(({ authorized, fresh, verified }) => !authorized && !fresh && !verified));

    fixture.sendMetric(initial, 74, { net_in_speed: 8192, net_out_speed: 4096 });
    await page.locator('.summary-panel.bandwidth').getByText('12', { exact: true }).waitFor();
    await page.getByText(/^74(?:\.0+)?\s*%$/).first().waitFor();
    await detailReady(page, fixture);
    await until(() => initial.closed, 'Dashboard connection remained open after route change');
    await page.locator('button[data-hours="1"]').click();
    await until(() => calls(fixture, '/api/history/all').length === 2, 'Selecting one hour did not request its history');
    assert.deepEqual(calls(fixture, '/api/history/all').map(({ hours }) => hours), ['0.167', '1']);

    await page.goBack();
    const resumed = await dashboardReady(page, fixture);
    assert.equal(calls(fixture, '/api/config').length, 1);
    assert.equal(calls(fixture, '/api/servers').length, 1);

    await page.evaluate(() => {
      window.fixturePageHidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await until(() => resumed.closed, 'Hidden page retained an open WebSocket');
    await page.evaluate(() => {
      window.fixturePageHidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await dashboardReady(page, fixture);
    assert.equal(calls(fixture, '/api/servers').length, 2);
    assert.equal(calls(fixture, '/api/config').length, 1);
  });
});

test('public Turnstile uses one validation and reuses its credential after reload', { timeout: 30_000 }, async () => {
  await runScenario({ turnstile: true }, async ({ page, fixture }) => {
    await page.goto(fixture.themeURL);
    await page.getByRole('button', { name: challengeButton }).waitFor();
    assert.equal(calls(fixture, '/api/config').length, 1);
    assert.equal(calls(fixture, '/api/servers').length, 0);
    await page.getByRole('button', { name: challengeButton }).click();
    await dashboardReady(page, fixture);
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 1);
    assert.ok(calls(fixture, '/api/servers')[0].verified);

    await page.reload();
    await dashboardReady(page, fixture);
    assert.equal(await page.getByRole('button', { name: challengeButton }).count(), 0);
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 1);
    assert.equal(calls(fixture, '/api/servers').length, 2);
    assert.ok(calls(fixture, '/api/servers')[1].verified);
    await serverLink(page).click();
    const nodePicker = page.getByRole('combobox', { name: 'Switch node', exact: true });
    await nodePicker.waitFor();
    await page.reload();
    await nodePicker.waitFor();
    assert.equal(calls(fixture, '/api/servers').length, 3);
    assert.ok(calls(fixture, '/api/servers')[2].verified);
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 1);
  });
});

test('private same-origin site redirects to native admin and uses the login cookie for WebSocket', { timeout: 30_000 }, async () => {
  await runScenario({ isPublic: false }, async ({ page, context, fixture }) => {
    await page.goto(fixture.themeURL);
    await waitForAdmin(page, fixture);
    assert.equal(calls(fixture, '/api/servers').length, 0);

    await authenticate(page, context, fixture, true);
    const connection = await dashboardReady(page, fixture);
    assert.equal(connection.sameOriginCookie, true);
    assert.equal(connection.crossOriginToken, false);
    assert.ok(calls(fixture, '/api/servers')[0].authorized);

    fixture.failNext('/api/server', 401);
    await serverLink(page).click();
    await waitForAdmin(page, fixture);
    assert.equal(await page.evaluate(() => localStorage.getItem('jwt_token')), null);
    assert.equal(calls(fixture, '/api/config').length, 2);
  });
});

test('private same-origin Worker uses the native login cookie and Turnstile in the same session', { timeout: 30_000 }, async () => {
  await runScenario({ isPublic: false, turnstile: true }, async ({ page, context, fixture }) => {
    await page.goto(fixture.themeURL);
    await waitForAdmin(page, fixture);
    assert.equal(calls(fixture, '/api/servers').length, 0);

    await authenticate(page, context, fixture, true);
    await page.getByRole('button', { name: challengeButton }).click();
    const connection = await dashboardReady(page, fixture);
    assert.equal(connection.sameOriginCookie, true);
    assert.equal(connection.crossOriginToken, false);
    await detailReady(page, fixture);
    assert.ok(calls(fixture, '/api/history/all')[0].authorized);
    assert.ok(calls(fixture, '/api/history/all')[0].verified);
  });
});

test('private cross-origin site combines JWT and Turnstile and recovers from a 403 in place', { timeout: 30_000 }, async () => {
  await runScenario({ isPublic: false, turnstile: true, crossOrigin: true }, async ({ page, context, fixture }) => {
    await authenticate(page, context, fixture, false);
    await page.getByRole('button', { name: challengeButton }).click();
    const connection = await dashboardReady(page, fixture);
    assert.equal(connection.crossOriginToken, true);
    assert.equal(connection.sameOriginCookie, false);
    assert.ok(calls(fixture, '/api/servers')[0].authorized);
    assert.ok(calls(fixture, '/api/servers')[0].verified);
    await detailReady(page, fixture);
    assert.ok(calls(fixture, '/api/history/all')[0].authorized);
    assert.ok(calls(fixture, '/api/history/all')[0].verified);

    fixture.invalidateVerification();
    await page.locator('button[data-hours="1"]').click();
    await page.getByRole('button', { name: challengeButton }).click();
    await until(
      () => calls(fixture, '/api/history/all').some(({ hours, authorized, verified }) => hours === '1' && authorized && verified),
      'History did not resume with the refreshed Turnstile credential',
    );
    assert.ok(new URL(page.url()).hash.startsWith(`#/server/${primaryServerId}`));
    assert.equal(calls(fixture, '/api/config').filter(({ fresh }) => fresh).length, 2);
  });
});
