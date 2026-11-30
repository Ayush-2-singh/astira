/**
 * Headless Chrome smoke test for live mode: sign-in screen → JWT → Integrations
 * bridge card → "Scan now" → real counters from the API.
 *
 * Expects: vite dev on :5199 with VITE_API_URL pointing at the API, API on :3999
 * with BRIDGE_ENABLED=true, and one bridge result line waiting in the watched dir.
 */
const fs = require('node:fs');
const path = require('node:path');

const APP = process.env.APP_URL ?? 'http://127.0.0.1:5199';
const API = process.env.API_URL ?? 'http://127.0.0.1:3999/api/v1';
const CDP = process.env.CDP_URL ?? 'http://127.0.0.1:9222';
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@lapetos.in';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin@123';
const EXPECT_DIR = process.env.EXPECT_DIR ?? 'bridge-smoke/Result';
/** Optional: write one fresh result file so repeated runs always have something to import. */
const RESULT_DIR = process.env.RESULT_DIR;

let fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const target = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('CDP socket failed'));
  });

  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];
  const pageErrors = [];

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    }
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
      throw new Error(`page eval failed: ${detail}`);
    }
    return result.result.value;
  };

  const bodyText = () => evalJs('document.body.innerText');

  const waitFor = async (label, fn, timeoutMs = 20000) => {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      try {
        last = await fn();
        if (last) return last;
      } catch (e) {
        last = String(e.message);
      }
      await sleep(250);
    }
    const page = await bodyText().catch(() => '');
    throw new Error(
      `timed out waiting for ${label} (last: ${String(last).slice(0, 200)}) page: ${String(page).replace(/\s+/g, ' ').slice(0, 300)}`,
    );
  };

  await send('Page.enable');
  await send('Runtime.enable');

  // The profile is reused across runs; start from a signed-out browser.
  await send('Page.navigate', { url: `${APP}/` });
  await waitFor('page boot', () => evalJs('document.readyState === "complete"'), 20000);
  await evalJs('localStorage.clear(); true');

  if (RESULT_DIR) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const lines = [
      `LabNo:SMOKE-${Date.now()},Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_GLU,Suffix:,Reading:92,Result:,EntryDate:20261126194500,CompanyId:467,Units:mg/dL,RefRange:70-100,Flag:N`,
      `LabNo:SMOKE-${Date.now()},Machine_ID:ASTIRA_CMS-467,Machine_ParamID:ASTIRA_CMS-467_ZZZ UNKNOWN,Suffix:,Reading:1,Result:,EntryDate:20261126194500,CompanyId:467,Units:mg/dL,RefRange:0-1,Flag:N`,
    ];
    fs.writeFileSync(path.join(RESULT_DIR, `${stamp}_smoke_${Date.now()}.txt`), lines.join('\r\n') + '\r\n', 'utf8');
  }

  await send('Page.navigate', { url: `${APP}/` });

  // 1. live mode must ask for credentials, not fall into a broken workspace
  const signInText = await waitFor('sign-in screen', async () => {
    const text = await bodyText();
    return text.includes('Sign in') ? text : null;
  }, 30000);
  ok('sign-in screen shown (live mode)', signInText.includes('Sign in'));
  ok('workspace gated before login', !signInText.includes('ASTM bridge'));

  // 2. password login against the real API
  await evalJs(`
    (() => {
      const set = (el, v) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const [email, password] = document.querySelectorAll('input');
      set(email, ${JSON.stringify(EMAIL)});
      set(password, ${JSON.stringify(PASSWORD)});
      document.querySelector('form button[type="submit"]').click();
      return true;
    })()
  `);

  const token = await waitFor('token in localStorage', () => evalJs('localStorage.getItem("sandose_token")'), 20000);
  ok('JWT stored after sign-in', typeof token === 'string' && token.split('.').length === 3, `${String(token).slice(0, 12)}…`);
  ok('user stored', String(await evalJs('localStorage.getItem("sandose_user")')).includes('SUPER_ADMIN'));

  const shell = await waitFor('workspace shell', async () => {
    const text = await bodyText();
    return text.includes('Dashboard') ? text : null;
  });
  ok('workspace rendered after sign-in', shell.includes('Dashboard'));
  ok('sign-in screen gone', !shell.includes('Signing in'));

  // 3. the bridge card on the real Integrations page
  await send('Page.navigate', { url: `${APP}/administrator/integrations` });
  const card = await waitFor('bridge card', async () => {
    const text = await bodyText();
    return /astm bridge/i.test(text) ? text : null;
  }, 30000);
  // CSS uppercases the labels, so every text assertion is case-insensitive.
  ok('bridge card rendered', /astm bridge/i.test(card));
  ok('card shows the watched folder', card.includes(EXPECT_DIR), EXPECT_DIR);
  ok('card shows bridge as active', /\bactive\b/i.test(card));
  ok('no session-expired state', !/session expired/i.test(card));

  // 4. "Scan now" drives a real import through the api client (auth header included)
  await evalJs(`
    (() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Scan now'));
      if (!btn) throw new Error('Scan now button missing');
      btn.click();
      return true;
    })()
  `);

  // The watched folder may hold lines from earlier runs; any non-zero real count is the point.
  const count = (text, label) => {
    const m = text.match(new RegExp(`${label}\\s+(\\d+)`, 'i'));
    return m ? Number(m[1]) : -1;
  };

  // Catch the toast while it is on screen (it auto-dismisses in a few seconds).
  const toast = await waitFor(
    'scan toast',
    async () => (await bodyText()).match(/Bridge scan:[^\n]*/i)?.[0] ?? null,
    15000,
  );

  const scanned = await waitFor('scan result in the card', async () => {
    const text = await bodyText();
    return count(text, 'imported') > 0 && text.includes('ZZZ UNKNOWN') ? text : null;
  }, 25000);
  ok('scan imported results', count(scanned, 'imported') > 0, String(count(scanned, 'imported')));
  ok('skipped lines counted', count(scanned, 'skipped') > 0, String(count(scanned, 'skipped')));
  ok('unmapped parameter shown', count(scanned, 'unmapped') > 0 && scanned.includes('ZZZ UNKNOWN'));
  ok('last scan timestamp shown', !/last scan\s+never/i.test(scanned));
  ok('toast confirms the scan', /bridge scan:\s*\d+\s+imported/i.test(toast), toast);

  // 5. mapping editor: point the unmapped parameter at a test, then undo it
  const options = await evalJs(`
    [...(document.querySelector('[aria-label="Map ZZZ UNKNOWN to a test"]')?.options ?? [])].map((o) => o.value).filter(Boolean).slice(0, 30)
  `);
  ok('mapping picker lists tests', Array.isArray(options) && options.includes('GLU'), `${options.length} option(s)`);

  await evalJs(`
    (() => {
      const select = document.querySelector('[aria-label="Map ZZZ UNKNOWN to a test"]');
      if (!select) throw new Error('mapping select missing');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(select, 'GLU');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()
  `);
  await sleep(200);
  await evalJs(`
    (() => {
      const select = document.querySelector('[aria-label="Map ZZZ UNKNOWN to a test"]');
      const row = select.closest('div');
      const map = [...row.querySelectorAll('button')].find((b) => b.textContent.includes('Map'));
      if (!map) throw new Error('Map button missing');
      map.click();
      return true;
    })()
  `);

  const mapped = await waitFor(
    'mapping saved',
    async () => {
      const text = await bodyText();
      if (/could not save the mapping/i.test(text)) return text;
      return /ZZZ UNKNOWN\s*→\s*GLU/i.test(text) ? text : null;
    },
    20000,
  );
  ok('mapping saved and shown on the card', /ZZZ UNKNOWN\s*→\s*GLU/i.test(mapped));

  const serverMapping = await evalJs(`
    fetch(${JSON.stringify(`${API}/integrations/bridge/mapping`)}, {
      headers: { Authorization: 'Bearer ' + localStorage.getItem('sandose_token') },
    }).then((r) => r.json()).then((m) => m.entries)
  `);
  ok('mapping persisted server-side', serverMapping?.['ZZZ UNKNOWN'] === 'GLU', JSON.stringify(serverMapping));

  await evalJs(`
    (() => {
      const btn = document.querySelector('[aria-label="Remove mapping for ZZZ UNKNOWN"]');
      if (!btn) throw new Error('remove button missing');
      btn.click();
      return true;
    })()
  `);
  const unmappedAgain = await waitFor(
    'mapping removed',
    async () => {
      const text = await bodyText();
      return /removed the mapping/i.test(text) ? text : null;
    },
    20000,
  );
  ok('mapping removed again', /removed the mapping/i.test(unmappedAgain));

  // 6. workflow: registration + order creation go through the authenticated api client
  const patientName = `Smoke Patient ${Date.now().toString().slice(-6)}`;
  const phone = '9' + String(Date.now()).slice(-9);

  await send('Page.navigate', { url: `${APP}/laboratory/patient-registration` });
  await waitFor(
    'registration form',
    async () => /new patient/i.test(await bodyText()),
    25000,
  );
  await evalJs(`
    (() => {
      const set = (el, v) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set(document.querySelector('input[placeholder="e.g. Pooja Reddy"]'), ${JSON.stringify(patientName)});
      set(document.querySelector('input[type="number"]'), '41');
      set(document.querySelector('input[placeholder="98490 12345"]'), ${JSON.stringify(phone)});
      [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Register patient')).click();
      return true;
    })()
  `);

  const registered = await waitFor(
    'patient registered',
    async () => {
      const text = await bodyText();
      return /registered as PAT-/i.test(text) && text.includes(patientName) ? text : null;
    },
    25000,
  );
  const patientNo = registered.match(/registered as (PAT-[A-Za-z0-9-]+)/i)?.[1];
  ok('patient registered through the API', Boolean(patientNo), patientNo);

  await send('Page.navigate', { url: `${APP}/laboratory/lab-orders` });
  const orderPage = await waitFor(
    'order form with live tests',
    async () => {
      const text = await bodyText();
      return /new lab order/i.test(text) && /CREAT\(ENZ\)/i.test(text) ? text : null;
    },
    25000,
  );
  ok('order form lists the real test master', /CREAT\(ENZ\)/i.test(orderPage));
  ok('order form offers the new patient', orderPage.includes(patientName), patientName);

  // Pick the test first, let React commit the selection, then submit.
  await evalJs(`
    (() => {
      const btn = [...document.querySelectorAll('form button')].find((b) => b.textContent.trim().startsWith('CREAT'));
      if (!btn) throw new Error('test chip missing');
      btn.click();
      return true;
    })()
  `);
  await sleep(300);
  await evalJs(`
    (() => {
      const submit = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Create order'));
      if (!submit) throw new Error('Create order button missing');
      submit.click();
      return true;
    })()
  `);

  const ordered = await waitFor(
    'order created',
    async () => {
      const text = await bodyText();
      // Surface a failure toast instead of silently timing out.
      if (/order failed|select a patient|select at least one test|pick at least one test/i.test(text)) return text;
      return /order LAB-\d+ created/i.test(text) ? text : null;
    },
    25000,
  );
  ok('order has no error toast', !/order failed|select a patient|select at least one test|pick at least one test/i.test(ordered));
  const labNo = ordered.match(/order (LAB-\d+) created/i)?.[1];
  ok('order created through the API', Boolean(labNo), labNo);

  // The row must exist server-side, not just in the browser state.
  const serverOrders = await evalJs(`
    fetch(${JSON.stringify(`${API}/workflow/orders`)}, {
      headers: { Authorization: 'Bearer ' + localStorage.getItem('sandose_token') },
    }).then((r) => r.json()).then((rows) => rows.map((o) => o.labNo))
  `);
  ok('server has the order', Array.isArray(serverOrders) && serverOrders.includes(labNo), `${serverOrders.length} order(s)`);

  // 7. unlinked results (wrong sample ID on the analyser) must be visible, not silent
  await send('Page.navigate', { url: `${APP}/administrator/integrations` });
  const unlinkedCard = await waitFor(
    'bridge card unlinked warning',
    async () => {
      const text = await bodyText();
      return /not linked to any sample/i.test(text) ? text : null;
    },
    25000,
  );
  ok('unlinked results warning shown', /not linked to any sample/i.test(unlinkedCard));

  await evalJs(`
    (() => {
      const toggle = document.querySelector('[aria-label="Toggle unlinked results"]');
      if (!toggle) throw new Error('unlinked toggle missing');
      toggle.click();
      return true;
    })()
  `);
  const unlinkedDetail = await waitFor(
    'unlinked detail list',
    async () => {
      const text = await bodyText();
      return /SMOKE-\d+/.test(text) ? text : null;
    },
    20000,
  );
  ok('unlinked detail names the machine lab number', /SMOKE-\d+/.test(unlinkedDetail));

  // 8. review → validate → dispatch a real result through the API-backed screens
  await send('Page.navigate', { url: `${APP}/laboratory/result-entry` });
  await waitFor(
    'live result entry form',
    async () => {
      const text = await bodyText();
      return /manual result entry|entered results/i.test(text) ? text : null;
    },
    25000,
  );
  const filled = await evalJs(`
    (() => {
      const setInput = (el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const select = [...document.querySelectorAll('select')].find((s) =>
        [...s.options].some((o) => o.textContent.trim().startsWith('CREAT')),
      );
      if (!select) throw new Error('live test select missing');
      const option = [...select.options].find((o) => o.textContent.trim().startsWith('CREAT'));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, option.value);
      select.dispatchEvent(new Event('change', { bubbles: true }));

      const labInput = [...document.querySelectorAll('input')].find((i) => /LAB-861230/.test(i.placeholder));
      const valueInput = [...document.querySelectorAll('input')].find((i) => /6\.8/.test(i.placeholder));
      if (!labInput || !valueInput) throw new Error('lab/value inputs missing');
      setInput(labInput, ${JSON.stringify(labNo)});
      setInput(valueInput, '6.4');
      return true;
    })()
  `);
  ok('manual result form filled from the live master', filled === true);
  await sleep(200);
  await evalJs(`
    (() => {
      const save = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Save result'));
      if (!save) throw new Error('Save result missing');
      save.click();
      return true;
    })()
  `);

  const entered = await waitFor(
    'manual result saved',
    async () => {
      const text = await bodyText();
      if (/could not save the result/i.test(text)) return text;
      return /=\s*6\.4\s*mg\/dL/i.test(text) ? text : null;
    },
    25000,
  );
  ok('manual result saved through the API', /=\s*6\.4\s*mg\/dL/i.test(entered));

  await send('Page.navigate', { url: `${APP}/laboratory/validation` });
  const pendingReview = await waitFor(
    'pending validation list',
    async () => {
      const text = await bodyText();
      return /pending validation/i.test(text) && /6\.4/.test(text) ? text : null;
    },
    25000,
  );
  ok('new result is waiting for validation', /6\.4/.test(pendingReview));

  await evalJs(`
    (() => {
      const row = [...document.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('6.4'));
      if (!row) throw new Error('result row missing');
      const button = [...row.querySelectorAll('button')].find((b) => b.textContent.includes('Validate'));
      if (!button) throw new Error('validate button missing');
      button.click();
      return true;
    })()
  `);
  const validated = await waitFor(
    'validation toast',
    async () => {
      const text = await bodyText();
      if (/could not validate/i.test(text)) return text;
      return /validated with e-signature/i.test(text) ? text : null;
    },
    25000,
  );
  ok('result validated with e-signature', /validated with e-signature/i.test(validated));

  await send('Page.navigate', { url: `${APP}/laboratory/dispatch` });
  const readyDispatch = await waitFor(
    'ready to dispatch list',
    async () => {
      const text = await bodyText();
      return /ready to dispatch/i.test(text) && /6\.4/.test(text) ? text : null;
    },
    25000,
  );
  ok('validated result is ready to dispatch', /6\.4/.test(readyDispatch));

  await evalJs(`
    (() => {
      const row = [...document.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('6.4'));
      if (!row) throw new Error('dispatch row missing');
      const print = [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Print');
      if (!print) throw new Error('Print button missing');
      print.click();
      return true;
    })()
  `);
  const dispatched = await waitFor(
    'dispatch toast',
    async () => {
      const text = await bodyText();
      if (/could not dispatch/i.test(text)) return text;
      return /report sent via print/i.test(text) ? text : null;
    },
    25000,
  );
  ok('result dispatched through the API', /report sent via print/i.test(dispatched));

  // 9. the remaining workflow screens must render signed-in without errors
  for (const [route, heading] of [
    ['/laboratory/sample-collection', 'Sample collected list'],
    ['/laboratory/result-entry', 'Entered results'],
    ['/laboratory/validation', 'Pending validation'],
    ['/laboratory/dispatch', 'Ready to dispatch'],
  ]) {
    await send('Page.navigate', { url: `${APP}${route}` });
    const text = await waitFor(
      route,
      async () => {
        const body = await bodyText();
        return body.toLowerCase().includes(heading.toLowerCase()) ? body : null;
      },
      25000,
    );
    ok(`${route} renders`, text.toLowerCase().includes(heading.toLowerCase()));
    ok(`${route} has no 401 banner`, !/session expired/i.test(text));
  }

  // 10. an invalid token must drop back to sign-in instead of a broken workspace
  await evalJs(`localStorage.setItem('sandose_token', 'invalid.token.value'); true`);
  await send('Page.navigate', { url: `${APP}/administrator/integrations` });
  const expired = await waitFor('sign-in after 401', async () => {
    const text = await bodyText();
    return /sign in/i.test(text) && !/astm bridge/i.test(text) ? text : null;
  }, 25000);
  ok('401 returns to the sign-in screen', /sign in/i.test(expired));
  ok('bad token cleared', (await evalJs('localStorage.getItem("sandose_token")')) === null);

  // 11. nothing broke silently
  ok('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));
  ok('no page exceptions', pageErrors.length === 0, pageErrors.slice(0, 1).join(' | '));

  await send('Page.navigate', { url: 'about:blank' });
  ws.close();

  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('❌ crashed:', e.message);
  process.exit(1);
});
