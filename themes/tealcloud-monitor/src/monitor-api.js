const JWT_KEY = 'jwt_token';
const SHARED_PROOF_KEY = 'turnstile_verified';

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // The theme can still verify within the current page when storage is blocked.
  }
}

export function readJwt() {
  return readStorage(JWT_KEY);
}

export function clearJwt() {
  writeStorage(JWT_KEY, null);
}

export function getSources() {
  const origins = new Set();
  const meta = document.querySelector('meta[name="apiBase"]');
  for (const raw of (meta?.content || '').split(',')) {
    try {
      const url = new URL(raw.trim());
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
        origins.add(url.origin);
      }
    } catch {
      // An empty apiBase is the normal same-origin deployment.
    }
  }
  if (!origins.size) origins.add(window.location.origin);
  return Array.from(origins, (origin, index) => ({
    index,
    origin,
    sameOrigin: origin === window.location.origin,
    config: null,
    configError: '',
    list: null,
    listError: '',
    proof: undefined,
    pendingProof: null,
  }));
}

export function getProof(source) {
  if (source.proof === undefined) {
    source.proof = readStorage(`cfsm-theme:verified:${source.origin}`)
      || (source.sameOrigin ? readStorage(SHARED_PROOF_KEY) : null);
  }
  return source.proof;
}

export function saveProof(source, proof) {
  source.proof = proof;
  source.pendingProof = proof;
  writeStorage(`cfsm-theme:verified:${source.origin}`, proof);
  if (source.sameOrigin) writeStorage(SHARED_PROOF_KEY, proof);
}

export function normalizeConfig(config) {
  const enabled = value => value === true || value === 'true';
  return {
    ...config,
    authorization: enabled(config.authorization),
    is_public: enabled(config.is_public),
    turnstile_enabled: enabled(config.turnstile_enabled),
  };
}

export async function getJson(source, path, { signal, token, protectedData = false } = {}) {
  const headers = { Accept: 'application/json' };
  const jwt = readJwt();
  const proof = protectedData && source.config?.turnstile_enabled ? getProof(source) : null;
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  if (token) headers['X-Turnstile-Token'] = token;
  if (proof) headers['X-Turnstile-Verified'] = proof;

  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(new URL(path, source.origin), {
    credentials: 'include',
    headers,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) {
    const message = data?.error || data?.message || `HTTP ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status, proof });
  }
  if (!data || typeof data !== 'object') throw new Error('The Worker returned an invalid response.');
  if (proof && source.pendingProof === proof) source.pendingProof = null;
  return isRecord(data) && 'data' in data && Object.keys(data).every(key => ['success', 'data', 'code'].includes(key))
    ? data.data
    : data;
}
