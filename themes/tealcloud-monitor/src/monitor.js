import { reactive } from 'vue';
import { clearJwt, getJson, getProof, getSources, isRecord, normalizeConfig, readJwt, saveProof } from './monitor-api.js';
import { createRealtime } from './realtime.js';

const DEFAULT_HOURS = 0.167;
const HISTORY_HOURS = [DEFAULT_HOURS, 0.5, 1, 6, 12, 24, 48, 96, 168];
const SERVER_ID = /^[\w.:-]{1,64}$/;
const LIVE_FIELDS = new Set([
  'cpu', 'ram_total', 'ram_used', 'swap_total', 'swap_used', 'disk_total', 'disk_used', 'disk',
  'gpu_info', 'load_avg', 'net_in_speed', 'net_out_speed', 'net_rx', 'net_tx',
  'net_rx_monthly', 'net_tx_monthly', 'processes', 'tcp_conn', 'udp_conn',
  'os', 'arch', 'kernel_version', 'cpu_cores', 'cpu_info', 'boot_time', 'region',
  'ip_v4', 'ip_v6', 'agent_version',
]);
const PROBE_FIELD = /^(ping|loss)_(ct|cu|cm|bd|node_[1-4])$/;

function timestamp(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return number < 1e12 ? number * 1000 : number;
}

function consolidateSample(update, messageTimestamp, previous, server) {
  const patch = previous || {};
  let current = timestamp(patch.last_updated ?? server.last_updated);
  const samples = Array.isArray(update.samples) ? update.samples : [update];
  for (const sample of samples) {
    const metrics = sample?.data || sample?.payload || sample?.metrics;
    if (!isRecord(metrics)) continue;
    const time = timestamp(metrics.last_updated) || timestamp(sample.ts ?? update.ts ?? messageTimestamp) || Date.now();
    if (time < current) continue;
    for (const [key, value] of Object.entries(metrics)) {
      if (LIVE_FIELDS.has(key) || PROBE_FIELD.test(key)) patch[key] = value;
    }
    current = time;
    patch.last_updated = time;
  }
  return patch.last_updated ? patch : null;
}

export function createMonitor() {
  const sources = getSources();
  const lifetime = new AbortController();
  const state = reactive({
    config: null,
    servers: [],
    dashboardConfigs: {},
    server: null,
    history: [],
    historyHours: null,
    hours: DEFAULT_HOURS,
    loading: true,
    historyLoading: false,
    error: '',
    historyError: '',
    status: 'idle',
    challenge: null,
    authRequired: false,
    adminUrl: new URL('/admin#/admin', sources[0].origin).href,
  });

  let view;
  let ready = false;
  let startup;
  let configJob;
  let pageJob;
  let historyJob;
  let lastHistoryHours;
  let challengeJob;
  let challengeId = 0;
  let redirecting = false;
  let flushTimer;
  const pending = new Map();
  const realtime = createRealtime({ onBatch, onStatus: status => { state.status = status; } });

  function syncConfig() {
    const primary = sources.find(source => source.config);
    if (!primary) return;
    const selected = view?.kind === 'server' ? sources[view.index] : primary;
    const options = selected?.config ?? primary.config;
    state.config = {
      ...options,
      ...selected?.list?.sysConfig,
      ...state.server?.sysConfig,
      site_title: primary.config.site_title || primary.list?.sysConfig?.site_title,
      preferred_theme: primary.config.preferred_theme,
      default_language: primary.config.default_language,
      authorization: options.authorization,
      theme_options: primary.config.theme_options ?? {},
    };
    state.adminUrl = new URL('/admin#/admin', (selected ?? primary).origin).href;
  }

  function stopLive(status) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    pending.clear();
    realtime.stop(status);
  }

  function redirectToAdmin(source) {
    if (redirecting || lifetime.signal.aborted) return;
    redirecting = true;
    state.authRequired = true;
    clearJwt();
    stopLive();
    state.adminUrl = new URL('/admin#/admin', source.origin).href;
    window.location.assign(state.adminUrl);
  }

  function canViewSource(source) {
    return source.config?.is_public || source.config?.authorization;
  }

  function targetSources() {
    if (!view) return [];
    const candidates = view.kind === 'dashboard' ? sources : [sources[view.index]].filter(Boolean);
    return candidates.filter(canViewSource);
  }

  function openChallenge(source, error = '') {
    const siteKey = source.config.turnstile_site_key;
    stopLive();
    if (!siteKey) {
      state.error = 'Turnstile is enabled without a site key.';
      return;
    }
    const current = state.challenge?.sourceIndex === source.index ? state.challenge : null;
    if (current && !error) return;
    state.challenge = {
      siteKey,
      sourceIndex: source.index,
      id: current?.id ?? ++challengeId,
      verifying: false,
      retryRequired: Boolean(error),
      error,
      blocking: true,
    };
  }

  function waitingForProof(targets) {
    const source = targets.find(item => item.config.turnstile_enabled && !getProof(item));
    if (!source) return false;
    openChallenge(source);
    return true;
  }

  function handleAccessError(error, source) {
    if (error.status === 401) {
      redirectToAdmin(source);
      return true;
    }
    if (error.status === 403 && source.config.turnstile_enabled) {
      if (getProof(source) === error.proof) {
        const refusedReplay = Boolean(error.proof) && source.pendingProof === error.proof;
        saveProof(source, null);
        openChallenge(source, refusedReplay ? error.message : '');
      }
      return true;
    }
    return false;
  }

  async function loadConfigs() {
    await Promise.all(sources.filter(source => !source.config).map(async source => {
      try {
        const config = await getJson(source, '/api/config', { signal: lifetime.signal });
        if (!isRecord(config)) throw new Error('The Worker returned an invalid configuration.');
        source.config = normalizeConfig(config);
        source.configError = '';
      } catch (error) {
        source.configError = error.message;
      }
    }));
    if (lifetime.signal.aborted) return;
    ready = true;
    state.loading = false;
    syncConfig();
    await refreshPage();
  }

  function ensureConfigs() {
    if (!configJob) {
      configJob = loadConfigs().finally(() => { configJob = undefined; });
    }
    return configJob;
  }

  function start() {
    if (!startup) {
      document.addEventListener('visibilitychange', onVisibility, { signal: lifetime.signal });
      startup = ensureConfigs();
    }
    return startup;
  }

  function navigate(next) {
    if (!view && !next) return;
    if (next && view?.kind === next.kind && view.id === next.id && view.index === next.index) return;
    pageJob?.controller.abort();
    historyJob?.controller.abort();
    challengeJob?.abort();
    pageJob = undefined;
    historyJob = undefined;
    lastHistoryHours = undefined;
    stopLive();
    view = next;
    Object.assign(state, {
      server: null,
      history: [],
      historyHours: null,
      hours: DEFAULT_HOURS,
      historyLoading: false,
      error: '',
      historyError: '',
      challenge: null,
    });
    syncConfig();
    if (!next) {
      state.loading = false;
      return;
    }
    return refreshPage();
  }

  function enterDashboard() {
    return navigate({ kind: 'dashboard' });
  }

  function enterServer(id, apiIndex = 0) {
    return navigate({ kind: 'server', id: String(id ?? ''), index: Number(apiIndex) });
  }

  function leavePage() {
    return navigate(null);
  }

  function setList(source, result) {
    if (!Array.isArray(result?.servers)) throw new Error('The Worker returned an invalid server list.');
    const servers = result.servers.filter(server => isRecord(server) && typeof server.id === 'string' && SERVER_ID.test(server.id))
      .map(server => ({ ...server, id: String(server.id), apiIndex: source.index }));
    source.list = {
      servers,
      byId: new Map(servers.map(server => [server.id, server])),
      sysConfig: result.sysConfig ?? {},
    };
    source.listError = null;
  }

  function loadList(source, force) {
    if (source.listPromise) return source.listPromise;
    if (source.listAttempted && !force) return;
    source.listAttempted = true;
    source.listPromise = getJson(source, '/api/servers', { signal: lifetime.signal, protectedData: true })
      .then(result => setList(source, result))
      .catch(error => { source.listError = error; })
      .finally(() => { source.listPromise = null; });
    return source.listPromise;
  }

  function syncList(targets) {
    state.servers = targets.flatMap(source => source.list?.servers ?? []);
  }

  function serverChoiceSources() {
    return sources.filter(source => canViewSource(source) &&
      (!source.config.turnstile_enabled || getProof(source)));
  }

  function loadServerChoices() {
    const targets = serverChoiceSources();
    syncList(targets);
    for (const source of targets) {
      if (source.list) continue;
      void loadList(source, Boolean(source.listError))?.then(() => {
        if (source.listError) source.listAttempted = false;
        if (view?.kind === 'server' && !lifetime.signal.aborted && !state.challenge && !redirecting) {
          syncList(serverChoiceSources());
        }
      });
    }
  }

  async function loadPage(job, targets, { force, chart }) {
    const { current, controller } = job;
    const signal = controller.signal;
    state.error = '';

    if (current.kind === 'dashboard') {
      state.loading = !targets.some(source => source.list);
      await Promise.all(targets.map(source => loadList(source, force)));
      if (signal.aborted) return;
      syncList(targets);
      state.dashboardConfigs = Object.fromEntries(targets.map(source => [source.index, {
        ...source.config,
        ...source.list?.sysConfig,
      }]));
      for (const source of targets) {
        if (source.listError && !handleAccessError(source.listError, source)) {
          state.error ||= source.listError.message;
        }
      }
    } else if (!state.server || force) {
      const [source] = targets;
      state.loading = !state.server;
      try {
        const server = await getJson(source, `/api/server?${new URLSearchParams({ id: current.id })}`, { signal, protectedData: true });
        if (signal.aborted) return;
        if (!isRecord(server) || server.id !== current.id) throw new Error('The Worker returned an invalid server.');
        state.server = { ...server, apiIndex: source.index };
      } catch (error) {
        if (!signal.aborted && !handleAccessError(error, source)) state.error = error.message;
      }
    }

    if (signal.aborted) return;
    state.loading = false;
    syncConfig();
    connectView();
    if (chart) void loadHistory();
    if (current.kind === 'server' && state.server && !state.error && !state.challenge && !redirecting) {
      loadServerChoices();
    }
  }

  function refreshPage({ force = false, chart = true } = {}) {
    if (!ready || !view || redirecting || lifetime.signal.aborted) return;
    if (pageJob) return pageJob.promise;
    const targets = targetSources();
    if (view.kind === 'server' && (!SERVER_ID.test(view.id) || !sources[view.index])) {
      state.error = 'Invalid server link.';
      state.loading = false;
      return;
    }
    if (!targets.length) {
      const source = view.kind === 'server' ? sources[view.index] : sources.find(item => item.config);
      if (source?.config) redirectToAdmin(source);
      else state.error = source?.configError || sources[0].configError || 'The Worker is unavailable.';
      return;
    }
    if (waitingForProof(targets)) {
      state.loading = false;
      return;
    }
    const job = { controller: new AbortController(), current: view };
    pageJob = job;
    job.promise = loadPage(job, targets, { force, chart }).finally(() => {
      if (pageJob === job) pageJob = undefined;
    });
    return job.promise;
  }

  async function loadHistory() {
    if (!state.server || state.challenge || redirecting || state.error || view?.kind !== 'server') return;
    const source = sources[view.index];
    const hours = state.hours;
    if (lastHistoryHours === hours || historyJob?.hours === hours) return;
    historyJob?.controller.abort();
    const job = { controller: new AbortController(), hours };
    const signal = job.controller.signal;
    historyJob = job;
    state.historyLoading = true;
    state.historyError = '';
    const params = new URLSearchParams({ id: view.id, hours: String(hours) });
    try {
      const result = await getJson(source, `/api/history/all?${params}`, { signal, protectedData: true });
      if (signal.aborted) return;
      const rows = Array.isArray(result) ? result : result?.rows;
      if (!Array.isArray(rows)) throw new Error('The Worker returned invalid history.');
      state.history = rows;
      state.historyHours = hours;
      lastHistoryHours = hours;
    } catch (error) {
      if (!signal.aborted && !handleAccessError(error, source)) state.historyError = error.message;
    } finally {
      if (historyJob === job) {
        historyJob = undefined;
        state.historyLoading = false;
      }
    }
  }

  function refreshHistory() {
    if (view?.kind !== 'server' || historyJob) return;
    lastHistoryHours = undefined;
    return loadHistory();
  }

  function setHours(value) {
    const hours = Number(value);
    if (view?.kind !== 'server' || !HISTORY_HOURS.includes(hours) || hours === state.hours) return;
    if (hours > 24 && !sources[view.index]?.config?.authorization) return;
    historyJob?.controller.abort();
    state.hours = hours;
    lastHistoryHours = undefined;
    return loadHistory();
  }

  async function verifyTurnstile(token) {
    const challenge = state.challenge;
    if (!token || !challenge || challenge.verifying || challenge.retryRequired) return;
    const source = sources[challenge.sourceIndex];
    const controller = new AbortController();
    challengeJob = controller;
    const { signal } = controller;
    challenge.verifying = true;
    try {
      // The Worker returns a reusable proof only when /api/config receives the one-time token.
      const config = await getJson(source, '/api/config', { signal, token });
      if (signal.aborted) return;
      if (!config?.turnstile_verified) throw new Error('No verification proof was returned.');
      saveProof(source, config.turnstile_verified);
      source.config = normalizeConfig({ ...source.config, ...config });
      if (source.listError?.status === 403) {
        source.listError = null;
        source.listAttempted = false;
      }
      await pageJob?.promise;
      if (signal.aborted) return;
      state.challenge = null;
      return refreshPage();
    } catch (error) {
      if (!signal.aborted && error.status === 401) redirectToAdmin(source);
      else if (!signal.aborted) openChallenge(source, error.message);
    }
  }

  function connectView() {
    if (state.challenge || redirecting || realtime.timedOut || document.hidden) return;
    const selected = targetSources().flatMap(source => {
      if (source.config.turnstile_enabled && !getProof(source)) return [];
      const dashboard = view.kind === 'dashboard';
      const ids = dashboard ? source.list?.servers.slice(0, 500).map(server => server.id) : [];
      if (dashboard ? !ids?.length : !state.server) return [];
      return [{
        index: source.index,
        origin: source.origin,
        scope: dashboard ? 'all' : view.id,
        ids,
        token: source.sameOrigin || !source.config.authorization ? null : readJwt(),
        timeoutMinutes: Number(source.config.frontend_ws_timeout_minutes) || 0,
      }];
    });
    realtime.start(selected);
  }

  function onBatch(index, message) {
    const source = sources[index];
    const dashboard = view?.kind === 'dashboard';
    if (!dashboard && (view?.kind !== 'server' || view.index !== index)) return;
    const changes = pending.get(index) ?? new Map();
    for (const update of message.updates) {
      if (!update) continue;
      const id = String(update.serverId ?? '');
      const server = dashboard ? source.list?.byId.get(id) : state.server?.id === id ? state.server : null;
      if (!server) continue;
      const patch = consolidateSample(update, message.ts, changes.get(id), server);
      if (patch) changes.set(id, patch);
    }
    if (!changes.size) return;
    pending.set(index, changes);
    if (flushTimer === undefined) flushTimer = setTimeout(flushSamples, 1000);
  }

  function flushSamples() {
    flushTimer = undefined;
    for (const [index, patches] of pending) {
      const source = sources[index];
      if (source.list) {
        source.list.servers = source.list.servers.map(server => {
          const patch = patches.get(server.id);
          if (!patch || patch.last_updated < timestamp(server.last_updated)) return server;
          const merged = { ...server, ...patch };
          source.list.byId.set(server.id, merged);
          return merged;
        });
      }
      if (view?.kind === 'server' && view.index === index && state.server) {
        const patch = patches.get(state.server.id);
        if (patch) state.server = { ...state.server, ...patch };
      }
    }
    pending.clear();
    if (view?.kind === 'dashboard') syncList(targetSources());
  }

  function onVisibility() {
    if (document.hidden) stopLive('paused');
    else if (!realtime.timedOut) void refreshPage({ force: true, chart: false });
  }

  function retry() {
    if (state.challenge?.retryRequired) {
      const source = sources[state.challenge.sourceIndex];
      state.challenge = null;
      openChallenge(source);
      return;
    }
    if (!ready) return start();
    const targets = targetSources();
    if (!targets.length && sources.some(source => !source.config)) return ensureConfigs();
    if (view?.kind === 'dashboard' && targets.some(source => source.listError)) {
      for (const source of targets) {
        if (source.listError) source.listAttempted = false;
      }
    }
    return refreshPage();
  }

  function resume() {
    realtime.resume();
    connectView();
  }

  function dispose() {
    lifetime.abort();
    pageJob?.controller.abort();
    historyJob?.controller.abort();
    challengeJob?.abort();
    stopLive();
  }

  return { state, start, enterDashboard, enterServer, leavePage, setHours, refreshHistory, retry, resume, verifyTurnstile, dispose };
}
