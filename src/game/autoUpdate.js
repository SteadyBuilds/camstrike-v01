const CURRENT_BUILD = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : '';
const BUST_KEY = 'cs_bust_build';

function getAppBasePath() {
  try {
    return new URL('./', window.location.href).pathname;
  } catch {
    return '/camstrike-v01/';
  }
}

async function clearScopedSwAndCaches() {
  const basePath = getAppBasePath();
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        const scopePath = new URL(reg.scope).pathname;
        if (scopePath === basePath || scopePath.startsWith(basePath)) {
          await reg.unregister();
        }
      }
    } catch {}
  }
  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      for (const key of keys) {
        if (key.includes(basePath) || key.toLowerCase().includes('camstrike')) {
          await caches.delete(key);
        }
      }
    } catch {}
  }
}

export async function checkFreshBuild() {
  if (!CURRENT_BUILD || !navigator.onLine) return;
  try {
    const res = await fetch(`./build.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) {
      await clearScopedSwAndCaches();
      return;
    }
    const data = await res.json();
    const remoteBuild = String(data?.build || '');
    if (!remoteBuild || remoteBuild === CURRENT_BUILD) {
      try { sessionStorage.removeItem(BUST_KEY); } catch {}
      await clearScopedSwAndCaches();
      return;
    }
    let tried = '';
    try { tried = sessionStorage.getItem(BUST_KEY) || ''; } catch {}
    if (tried === remoteBuild) return;
    try { sessionStorage.setItem(BUST_KEY, remoteBuild); } catch {}

    await clearScopedSwAndCaches();
    const url = new URL(window.location.href);
    url.searchParams.set('v', remoteBuild);
    window.location.replace(url.toString());
  } catch {}
}
