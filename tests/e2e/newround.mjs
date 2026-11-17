// New round, end to end, in two real browsers against a local server (see round.mjs for how to run; `npm run e2e`
// runs both). Checks: the dialog makes a round flow; the resolution shows on the flow and in Round info; the partner
// gets an invitation and can open the flow after accepting; a new cell has no link line until Link is used, and the
// partner sees the line and a highlight.
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://127.0.0.1:8793';
const fails = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) fails.push(name);
};
const until = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
};

const browser = await chromium.launch();
try {
  const n = Date.now() % 100000;
  const open = async (name) => {
    const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 } })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => fails.push(`${name} page error: ${e.message}`));
    await page.addInitScript(() => localStorage.setItem('pp-tour-seen', '1'));
    await page.goto(`${BASE}/api/auth/dev?name=${name}${n}`);
    await page.waitForLoadState('networkidle');
    return page;
  };
  const ann = await open('Ann');
  const bea = await open('Bea');
  const api = (p, path, method = 'GET', body) =>
    p.evaluate(
      async ([path, method, body]) => (await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json(),
      [path, method, body],
    );
  const team = (await api(ann, '/api/teams', 'POST', { name: 'Round team' })).id;
  await api(bea, '/api/join', 'POST', { code: (await api(ann, `/api/teams/${team}`)).invites.student });
  for (const p of [ann, bea]) {
    await p.evaluate((t) => localStorage.setItem('pp-space-v1', t), team);
    await p.reload();
    await p.waitForLoadState('networkidle');
  }

  // Ann starts a round: a flow only, with a resolution and Bea as partner.
  const RES = 'This House would ban police facial recognition';
  await ann.getByRole('button', { name: /New round/ }).first().click();
  const dialog = ann.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'Flow only' }).click();
  await dialog.locator('textarea').first().fill(RES);
  await dialog.locator('select').first().selectOption({ label: `Bea${n}` });
  await dialog.getByRole('button', { name: /Start round/ }).click();
  const A = ann.locator('.pane', { has: ann.locator('.f2-workspace') }).first();
  await A.locator('.f2-workspace').waitFor();
  check('New round opens a flow', true);
  check('the resolution shows above the sheet list', await until(async () => (await A.locator('.f2-side-res').innerText().catch(() => '')) === RES));
  check('the window is a round doc', await until(async () => (await ann.locator('.pane.is-round').count()) > 0));
  await ann.getByRole('button', { name: /Round info/ }).first().click();
  check('Round info shows the resolution', await until(async () => (await ann.locator('.round-info').innerText().catch(() => '')).includes(RES)));

  // Bea is invited, accepts, and lands in the same flow.
  await bea.reload();
  await bea.waitForLoadState('networkidle');
  check('Bea gets an invitation', await until(async () => (await bea.locator('.invite-bar').count()) > 0, 10000));
  await bea.locator('.invite-bar').getByRole('button', { name: 'Accept' }).first().click();
  const B = bea.locator('.pane', { has: bea.locator('.f2-workspace') }).first();
  check('accepting opens the flow for Bea', await until(async () => (await B.locator('.f2-workspace').count()) > 0, 10000));
  check('Bea sees the resolution too', await until(async () => (await B.locator('.f2-side-res').innerText().catch(() => '')) === RES));

  // Links are made on purpose; highlights are shared.
  const lines = (pane) => pane.locator('.f2-threads path.link-line').count();
  await A.locator('.f2-canvas').first().click({ position: { x: 60, y: 5 } });
  await ann.keyboard.type('Wrongful arrests');
  await ann.keyboard.press('Tab');
  await ann.keyboard.type('Accuracy is improving');
  check('Bea sees both cells', await until(async () => (await B.locator('.f2-cell textarea').evaluateAll((e) => e.map((x) => x.value))).join('|') === 'Wrongful arrests|Accuracy is improving'));
  check('a new cell has no link line', (await lines(A)) === 0 && (await lines(B)) === 0);
  await A.getByRole('button', { name: 'Link', exact: true }).click();
  await A.locator('.f2-cell').first().click();
  check('Link draws the line, for both', await until(async () => (await lines(A)) === 1 && (await lines(B)) === 1));
  await A.locator('.f2-cell textarea').first().click();
  await A.getByRole('button', { name: 'Highlight', exact: true }).click();
  await A.getByRole('button', { name: 'Green' }).click();
  check('Bea sees the highlight', await until(async () => (await B.locator('.f2-cell.hl-green').count()) === 1));
  await A.getByRole('button', { name: 'Key argument' }).hover();
  check('hovering a tool shows its keys', await until(async () => /Shift/.test(await A.locator('.f2-dock-tip:visible').innerText().catch(() => ''))));
} catch (e) {
  fails.push(String(e?.message ?? e).split('\n')[0]);
  console.log('FAIL', fails.at(-1));
} finally {
  await browser.close();
}
if (fails.length) {
  console.log(`\n${fails.length} failed:\n- ${fails.join('\n- ')}`);
  process.exit(1);
}
console.log('\nall passed');
