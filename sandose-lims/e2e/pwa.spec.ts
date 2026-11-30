import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * PWA / offline coverage.
 *
 * These tests run against the **production build**, not the dev server: the
 * service worker is only emitted by `vite build` (Workbox `generateSW`). The
 * spec therefore boots its own `vite preview` on a dedicated port so it can
 * kill that server mid-test to produce a *real* offline state.
 *
 * `context.setOffline(true)` must not be used here — in Chromium it also blocks
 * requests handled by the service worker, which makes cache hits look like
 * failures. Killing the origin server is the only faithful simulation.
 */

const PORT = 4199;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

let server: ChildProcess | null = null;
const HAS_DIST = fs.existsSync(path.join(DIST, "index.html"));
const NEEDS_BUILD = "run `npm run build` before the PWA suite";

async function startServer() {
  server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--host", "127.0.0.1", "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(ORIGIN + "/");
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("vite preview did not start on " + ORIGIN);
}

function stopServer() {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
  }
  server = null;
}

/** Wait until a service worker is active and controlling the page. */
async function waitForControl(page: Page) {
  await page.waitForFunction(
    async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return Boolean(reg?.active && navigator.serviceWorker.controller);
    },
    null,
    { timeout: 30_000 },
  );
}

test.beforeAll(async () => {
  if (!HAS_DIST) return;
  await startServer();
});

test.afterAll(() => {
  stopServer();
});

test("manifest is served with installable metadata", async ({ request }) => {
  test.skip(!HAS_DIST, NEEDS_BUILD);

  const res = await request.get(ORIGIN + "/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const manifest = await res.json();

  expect(manifest.name).toContain("SanDose");
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes.includes("512"))).toBe(true);
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  expect(manifest.shortcuts.length).toBeGreaterThan(0);

  const html = await (await request.get(ORIGIN + "/")).text();
  expect(html).toContain('rel="manifest"');
  expect(html).toContain('name="theme-color"');
});

test("service worker registers, activates and precaches the built bundle", async ({ page }) => {
  test.skip(!HAS_DIST, NEEDS_BUILD);

  await page.goto(ORIGIN + "/");
  await waitForControl(page);

  /**
   * `getRegistration()` can briefly return a registration whose `active` worker
   * is being swapped (registerType: autoUpdate), so the state is polled rather
   * than sampled once. Same reason the precache is polled: Workbox writes entries
   * during install and the last ones can land a tick after activation.
   */
  const readState = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const names = await caches.keys();
      const urls: string[] = [];
      for (const name of names) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) urls.push(new URL(req.url).pathname);
      }
      return {
        scope: reg?.scope ?? "",
        activeState: reg?.active?.state ?? null,
        waiting: Boolean(reg?.waiting),
        controlled: Boolean(navigator.serviceWorker.controller),
        cacheNames: names,
        urls,
      };
    });

  await expect.poll(async () => (await readState()).activeState, { timeout: 15_000 }).toBe("activated");
  await expect.poll(async () => (await readState()).controlled, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await readState()).waiting).toBe(false);

  const built = fs.readdirSync(path.join(DIST, "assets")).map((f) => "/assets/" + f);
  expect(built.length).toBeGreaterThan(0);

  await expect
    .poll(async () => {
      const { urls } = await readState();
      return built.filter((asset) => !urls.includes(asset));
    }, { timeout: 20_000, message: "every build asset must be precached" })
    .toEqual([]);

  const state = await readState();
  expect(state.scope).toBe(ORIGIN + "/");
  expect(state.urls).toContain("/index.html");
  expect(state.urls).toContain("/manifest.webmanifest");

  // API traffic is deliberately never cached.
  expect(state.urls.filter((u) => u.startsWith("/api"))).toHaveLength(0);
  const swSource = fs.readFileSync(path.join(DIST, "sw.js"), "utf8");
  expect(swSource).toContain("NetworkOnly");
});

test("offline deep-link navigation still renders the mobile phlebotomy page", async ({ page, context }) => {
  test.skip(!HAS_DIST, NEEDS_BUILD);

  // Warm the cache while the origin is reachable.
  await page.goto(ORIGIN + "/", { waitUntil: "networkidle" });
  await waitForControl(page);
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator("h1").first()).toHaveText(/Dashboard/i);

  // Hard offline: the origin server disappears, exactly like a phlebotomist
  // walking into a basement with no signal.
  stopServer();
  await new Promise((r) => setTimeout(r, 1_000));

  const offline = await context.newPage();
  const response = await offline.goto(ORIGIN + "/phlebotomy", { waitUntil: "load", timeout: 20_000 });
  expect(response?.status()).toBe(200);

  await expect(offline.locator("h1").first()).toHaveText(/phlebotomy/i, { timeout: 15_000 });
  await expect(offline.locator("body")).toContainText(/SanDose/i);

  const rootChildren = await offline.evaluate(() => document.getElementById("root")?.children.length ?? 0);
  expect(rootChildren).toBeGreaterThan(0);

  // Bring the origin back for any later spec that reuses this worker.
  await startServer();
});
