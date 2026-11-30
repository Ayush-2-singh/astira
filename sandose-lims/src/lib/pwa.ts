/**
 * Service-worker registration.
 *
 * Only runs in production builds — a service worker in dev would cache the
 * Vite module graph and fight hot reload.
 */
export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  // Same cast used in lib/api.ts — this project has no vite/client types loaded.
  const env = (import.meta as unknown as { env: Record<string, unknown> }).env;
  if (!env.PROD) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", type: "classic" })
      .then((reg) => {
        // If a new build is waiting, activate it on the next navigation.
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          installing?.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              installing.postMessage("SKIP_WAITING");
            }
          });
        });
      })
      .catch(() => {
        /* registration is best-effort; the app works without it */
      });
  });
}

/** Ask the browser to keep our offline queue around. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
