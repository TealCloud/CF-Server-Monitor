(() => {
  const {
    themeLight = 'light',
    themeDark = 'dark',
    themeStorage = 'session',
    themeKey = 'cfsm-display-mode',
  } = document.currentScript.dataset;
  const root = document.documentElement;
  const domain = 'tealcloud.cc';
  const canShare = location.protocol === 'https:' &&
    (location.hostname === domain || location.hostname.endsWith('.' + domain));
  const nightStart = 20;
  const nightEnd = 8;
  let localOverride;
  let timer;

  function storage() {
    return themeStorage === 'local' ? window.localStorage : window.sessionStorage;
  }

  function readSavedMode() {
    try {
      const value = storage().getItem(themeKey);
      if (value === themeLight) return 'light';
      if (value === themeDark) return 'dark';
    } catch {
      // The current page can still remember a selection in memory.
    }
    return null;
  }

  function readSharedMode() {
    if (!canShare) return null;
    try {
      return document.cookie.match(/(?:^|;\s*)tealcloud-theme=(light|dark)(?:;|$)/)?.[1] ?? null;
    } catch {
      return null;
    }
  }

  function writeSharedMode(mode) {
    if (!canShare) return;
    try {
      document.cookie = 'tealcloud-theme=' + mode + '; Domain=' + domain +
        '; Path=/; Max-Age=31536000; SameSite=Lax; Secure';
    } catch {
      // Local preferences still work when cookies are disabled.
    }
  }

  function applyMode(mode, manual) {
    const theme = mode === 'dark' ? themeDark : themeLight;
    root.dataset.themePreference = manual ? 'manual' : 'auto';
    if (root.dataset.theme !== theme) {
      root.dataset.theme = theme;
      document.dispatchEvent(new Event('site-theme-change'));
    }
  }

  function syncTheme() {
    clearTimeout(timer);
    const shared = readSharedMode();
    const saved = shared ?? localOverride ?? readSavedMode();
    if (saved) {
      if (!shared) writeSharedMode(saved);
      applyMode(saved, true);
      return;
    }

    const now = new Date();
    const hour = now.getHours();
    const isNight = hour >= nightStart || hour < nightEnd;
    applyMode(isNight ? 'dark' : 'light', false);

    const next = new Date(now);
    next.setHours(isNight ? nightEnd : nightStart, 0, 0, 0);
    if (hour >= nightStart) next.setDate(next.getDate() + 1);
    timer = setTimeout(syncTheme, Math.max(50, next.getTime() - now.getTime()));
  }

  document.addEventListener('site-theme-select', ({ detail: mode }) => {
    if (mode !== 'light' && mode !== 'dark') return;
    localOverride = mode;
    clearTimeout(timer);
    try {
      storage().setItem(themeKey, mode === 'dark' ? themeDark : themeLight);
    } catch {
      // Keep the manual selection for this page.
    }
    writeSharedMode(mode);
    applyMode(mode, true);
  });

  syncTheme();
  window.addEventListener('pageshow', syncTheme);
  window.addEventListener('focus', syncTheme);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncTheme();
  });
})();
