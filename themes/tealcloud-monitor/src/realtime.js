const MAX_RETRIES = 5;
const STABLE_CONNECTION_MS = 30_000;

function socketUrl(target) {
  const url = new URL('/api/ws', target.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('subscribe', target.scope);
  if (target.token) url.searchParams.set('token', target.token);
  return url;
}

export function createRealtime({ onBatch, onStatus }) {
  const channels = new Map();
  const startedAt = new Map();
  let deadlineTimer;
  let timedOut = false;

  function updateStatus() {
    const statuses = Array.from(channels.values(), channel => channel.status);
    if (statuses.includes('live')) onStatus('live');
    else if (statuses.includes('reconnecting')) onStatus('reconnecting');
    else if (statuses.includes('connecting')) onStatus('connecting');
    else onStatus(statuses.length ? 'offline' : 'idle');
  }

  function stop(status = 'idle') {
    clearTimeout(deadlineTimer);
    for (const channel of channels.values()) {
      clearTimeout(channel.reconnectTimer);
      clearTimeout(channel.connectTimer);
      if (channel.socket) {
        channel.socket.onopen = null;
        channel.socket.onmessage = null;
        channel.socket.onclose = null;
        channel.socket.close();
      }
    }
    channels.clear();
    onStatus(timedOut ? 'timeout' : status);
  }

  function connect(channel) {
    const { target } = channel;
    if (document.hidden || channels.get(target.index) !== channel) return;
    channel.status = channel.retries ? 'reconnecting' : 'connecting';
    channel.openedAt = 0;
    updateStatus();

    let socket;
    try {
      socket = new WebSocket(socketUrl(target));
    } catch {
      reconnect(channel);
      return;
    }
    channel.socket = socket;
    channel.connectTimer = setTimeout(() => socket.close(), 15_000);

    socket.onopen = () => {
      clearTimeout(channel.connectTimer);
      channel.openedAt = Date.now();
      channel.status = 'live';
      if (target.scope === 'all') {
        socket.send(JSON.stringify({ type: 'subscribe', scope: 'all', ids: target.ids }));
      }
      updateStatus();
    };

    socket.onmessage = ({ data }) => {
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message?.type === 'batchUpdate' && Array.isArray(message.updates)) {
        onBatch(target.index, message);
      }
    };

    socket.onclose = ({ code }) => {
      clearTimeout(channel.connectTimer);
      channel.socket = null;
      if (code === 1008) {
        channel.status = 'offline';
        updateStatus();
        return;
      }
      reconnect(channel);
    };
  }

  function reconnect(channel) {
    if (document.hidden || channels.get(channel.target.index) !== channel) return;
    if (channel.openedAt && Date.now() - channel.openedAt >= STABLE_CONNECTION_MS) {
      channel.retries = 0;
    }
    if (channel.retries >= MAX_RETRIES) {
      channel.status = 'offline';
      updateStatus();
      return;
    }
    channel.status = 'reconnecting';
    const delay = Math.min(1000 * 2 ** channel.retries, 30_000);
    channel.retries += 1;
    channel.reconnectTimer = setTimeout(() => connect(channel), delay);
    updateStatus();
  }

  function start(targets) {
    stop(document.hidden ? 'paused' : 'idle');
    if (timedOut || document.hidden || !targets.length) return;

    const deadlines = [];
    for (const target of targets) {
      if (target.timeoutMinutes > 0) {
        if (!startedAt.has(target.index)) startedAt.set(target.index, Date.now());
        deadlines.push(startedAt.get(target.index) + target.timeoutMinutes * 60_000);
      }
      channels.set(target.index, { target, retries: 0, status: 'connecting' });
    }

    const remaining = Math.min(...deadlines) - Date.now();
    const timeout = () => {
      timedOut = true;
      stop();
    };
    if (remaining <= 0) {
      timeout();
      return;
    }
    if (Number.isFinite(remaining)) deadlineTimer = setTimeout(timeout, remaining);
    for (const channel of channels.values()) connect(channel);
  }

  function resume() {
    timedOut = false;
    startedAt.clear();
  }

  return { start, stop, resume, get timedOut() { return timedOut; } };
}
