/**
 * SafeMask 2.0 Cloud-OTA Core Version & Cache Manager (Zero Store-Wait Architecture).
 *
 * Thin Native Shell (App Store / Google Play) + Cloud-OTA Core:
 * Checks lightweight `/ota-manifest.json` (`BUNDLE_HASH`) in the background when online,
 * refreshes stale `CacheStorage` / Service Worker assets seamlessly, and never blocks
 * 100% offline launch or uploads any user data.
 */

export const CURRENT_BUNDLE_VERSION = '2.1.0-2027.2';
const OTA_LAST_HASH_KEY = 'safemask_ota_bundle_hash_v2';

export interface OtaManifest {
  version: string;
  bundleHash: string;
  updatedAt: string;
  minNativeShell?: string;
}

export function getStoredBundleHash(): string {
  try {
    return localStorage.getItem(OTA_LAST_HASH_KEY) || CURRENT_BUNDLE_VERSION;
  } catch {
    return CURRENT_BUNDLE_VERSION;
  }
}

export async function checkAndApplyCloudOta(
  manifestUrl = '/ota-manifest.json'
): Promise<{ updated: boolean; activeHash: string }> {
  const prevHash = getStoredBundleHash();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { updated: false, activeHash: prevHash };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch(`${manifestUrl}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      return { updated: false, activeHash: prevHash };
    }

    const manifest = (await resp.json()) as Partial<OtaManifest>;
    if (!manifest.bundleHash || typeof manifest.bundleHash !== 'string') {
      return { updated: false, activeHash: prevHash };
    }

    if (manifest.bundleHash !== prevHash) {
      localStorage.setItem(OTA_LAST_HASH_KEY, manifest.bundleHash);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
      return { updated: true, activeHash: manifest.bundleHash };
    }

    return { updated: false, activeHash: prevHash };
  } catch {
    return { updated: false, activeHash: prevHash };
  }
}

/**
 * Purges all local app state, history, saved presets, and runtime caches (Clear Local Vault).
 */
export async function purgeAllLocalVaultData(): Promise<void> {
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.includes('safemask')).map((k) => caches.delete(k)));
    }
  } catch {
    // ignore
  }
}
