import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import {
  fixtureJwt, fixtureTurnstileToken, primaryServerId, primaryServerName, secondaryServerId,
  startProbeFixture,
} from './fixture.mjs';

const allowedApiRoutes = new Set(['/api/config', '/api/servers', '/api/server', '/api/history/all']);
const challengeButton = 'Verify fixture challenge';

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
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

test('Chinese appearance and responsive history view', { timeout: 30_000 }, async () => {
  await runScenario({ language: 'zh' }, async ({ page, fixture }) => {
    await page.goto(fixture.themeURL);
    await dashboardReady(page, fixture);
    await page.getByRole('heading', { name: '服务器概览' }).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    const overview = page.locator('.dashboard-summary');
    assert.deepEqual(await overview.locator('.summary-label').allTextContents(), ['实时带宽', '累计流量', '资产概览']);
    assert.deepEqual(await overview.locator('.node-counts dd').allTextContents(), ['2', '1', '1']);
    assert.match(await overview.locator('.traffic .summary-value').innerText(), /27\.8\s+GiB/);
    assert.match(await overview.locator('.assets .summary-value').innerText(), /CNY\s*39\.00\s*EUR\s*1\.00/);
    const card = page.getByRole('article', { name: primaryServerName });
    assert.match(await card.locator('.quota').innerText(), /997\.5 GiB[\s\S]*2\.5 GiB \/ 1,000 GiB/);
    assert.equal(await card.getByText('IPv6', { exact: true }).count(), 1);
    assert.equal(await card.getByText('到期', { exact: true }).count(), 1);
    await page.getByRole('button', { name: '亚太' }).click();
    assert.equal(await page.locator('.server-card').count(), 1);
    await page.getByRole('button', { name: '全部节点' }).click();
    assert.equal(await page.locator('.server-card').count(), 2);
    const nav = page.getByRole('navigation');
    assert.equal(Math.round((await nav.boundingBox()).height), 64);
    const toggle = page.getByRole('button', { name: '切换到夜间主题' });
    const baseline = await toggle.evaluate(button => getComputedStyle(button).backgroundColor);
    await toggle.hover();
    await page.waitForFunction(background => getComputedStyle(document.querySelector('.theme-toggle')).backgroundColor !== background, baseline);
    await page.mouse.move(1, 1);
    await capturePreview(page, 'cards-light', { fullPage: true });
    await page.getByRole('button', { name: '切换到夜间主题' }).click();
    await page.locator('html[data-theme="dark"]').waitFor();
    await page.mouse.move(1, 1);
    await capturePreview(page, 'cards-dark', { fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Cards overflow the mobile viewport');
    assert.ok(await page.locator('.wordmark').evaluate(title => title.scrollWidth <= title.clientWidth), 'Mobile title is clipped');
    await capturePreview(page, 'cards-mobile', { fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    await detailReady(page, fixture);
    await page.locator('.metric-chart svg').first().waitFor();
    await page.setViewportSize({ width: 1440, height: 1200 });
    await capturePreview(page, 'detail');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Detail overflows the mobile viewport');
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
    await page.getByRole('link', { name: 'Powered by CF Server Monitor' }).waitFor();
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
