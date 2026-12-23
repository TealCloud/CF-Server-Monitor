import assert from 'node:assert/strict';
import test from 'node:test';
import { serveFrontend } from '../src/handlers/frontend.js';

test('the bundled dashboard and native administration keep independent entry points', async () => {
  const native = '<!doctype html><html><head><title>Native</title></head><body><script src="/static/admin.js"></script></body></html>';
  const theme = '<!doctype html><html><head><title>Theme</title></head><body><script src="/tealcloud-monitor-assets/index.js"></script></body></html>';
  const assets = new Map([['/dashboard.html', native], ['/tealcloud-monitor.html', theme]]);
  const env = { ASSETS: { fetch: async request => new Response(assets.get(new URL(request.url).pathname), { status: 200 }) } };
  const settings = { site_title: 'Configured monitor' };

  const root = await serveFrontend(new Request('https://monitor.example.test/'), env, settings);
  const rootHtml = await root.text();
  assert.equal(root.status, 200);
  assert.match(rootHtml, /<title>Configured monitor<[/]title>/);
  assert.match(rootHtml, /src="[/]tealcloud-monitor-assets[/]index[.]js"/);
  assert.doesNotMatch(rootHtml, /admin[.]js/);
  assert.match(root.headers.get('Content-Security-Policy'), /script-src/);

  for (const path of ['/admin', '/admin/']) {
    const admin = await serveFrontend(new Request(`https://monitor.example.test${path}`), env, {
      ...settings,
      theme_url: 'https://github.com/example/theme/tree/dist',
    });
    const adminHtml = await admin.text();
    assert.equal(admin.status, 200);
    assert.match(adminHtml, /src="[/]static[/]admin[.]js"/);
    assert.doesNotMatch(adminHtml, /tealcloud-monitor-assets/);
  }
});
