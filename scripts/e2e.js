// End-to-end check in a second VS Code window, with the real Claude Code extension.
// Opens two Claude Code tabs, sends each a one-line prompt, then clicks through the panel.
// Usage: node scripts/e2e.js (set CODE_EXE to the VS Code executable outside Windows).
const { _electron: electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const CODE = process.env.CODE_EXE || path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'session-status-e2e-'));
const TABS = ['e2e-one', 'e2e-two'];
const PROMPT = 'Reply with only: ok';
const CLAUDE_INPUT = '[role="textbox"][aria-label="Message input"]';

let page;
let failures = 0;

async function main() {
  const workspace = path.join(OUT, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath: CODE,
    env,
    args: [
      workspace,
      `--user-data-dir=${path.join(OUT, 'profile')}`,
      `--extensions-dir=${path.join(os.homedir(), '.vscode', 'extensions')}`,
      `--extensionDevelopmentPath=${REPO}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--new-window',
    ],
  });
  try {
    page = await app.firstWindow();
    await page.waitForSelector('.monaco-workbench', { timeout: 60_000 });
    await run();
  } catch (error) {
    await snap('error').catch(() => {});
    throw error;
  } finally {
    await app.close();
  }
  console.log(failures ? `${failures} check(s) failed` : 'all checks passed', `(screenshots in ${OUT})`);
  process.exitCode = failures ? 1 : 0;
}

async function run() {
  for (const name of TABS) await openClaudeTab(name);
  await command('Open Claude Sessions');
  await command('View: Move Editor into Right Group');
  await waitForRows((rows) => TABS.every((name) => rows.some((r) => r.title === name && r.label !== 'Not started')));
  await snap('01-running');

  for (const name of TABS) {
    const before = (await tabs()).length;
    check(`${name} is not the active tab before the click`, !(await activeTabs()).includes(name), await activeTabs());
    await clickRow(name);
    await page.waitForTimeout(3000);
    check(`click on running ${name} shows its tab`, (await activeTabs()).includes(name), await activeTabs());
    check(`click on running ${name} opens no new tab`, (await tabs()).length === before, await tabs());
  }
  await snap('02-clicked');

  // a group the user shrank to its minimum keeps its size
  await shrinkGroup(0);
  const sizes = await groupWidths();
  await clickRow('e2e-one');
  await page.waitForTimeout(3000);
  check('click on a session in a shrunk group shows its tab', (await activeTabs()).includes('e2e-one'), await activeTabs());
  const after = await groupWidths();
  check('click keeps the group sizes', after.every((w, i) => Math.abs(w - sizes[i]) <= 2), { before: sizes, after });
  await snap('02b-shrunk');

  await focusPanel();
  await command('View: Move Editor Group Left');
  await page.waitForTimeout(3000);
  check('rows stay after swapping the groups', (await rows()).length > 0);
  await dragTab('Claude Sessions', 1, 'right');
  await page.waitForTimeout(3000);
  check('rows stay after dragging the tab', (await rows()).length > 0);
  await snap('03-moved');

  // the visible Claude Code tab starts again after a reload, the hidden one waits
  await clickRow('e2e-two');
  await page.waitForTimeout(2000);
  await focusPanel();
  await command('Developer: Reload Window');
  await page.waitForSelector('.monaco-workbench', { timeout: 60_000 });
  await waitForRows((rows) => rows.some((r) => r.title === 'e2e-one' && r.label === 'Not started'));
  await snap('04-reloaded');
  await clickRow('e2e-one');
  await page.waitForTimeout(3000);
  check('click on Not started e2e-one shows its tab', (await activeTabs()).includes('e2e-one'), await activeTabs());
  const started = await waitForRows((rows) => rows.some((r) => r.title === 'e2e-one' && r.label !== 'Not started')).then(
    () => true,
    () => false,
  );
  check('e2e-one starts once its tab is shown', started);
  await snap('05-started');
}

async function openClaudeTab(name) {
  const known = new Set(page.frames());
  await command('Claude Code: Open in New Tab');
  await waitForTab('Claude Code');
  await page.waitForTimeout(3000);
  const chat = await claudeFrame(known);
  await chat.locator(CLAUDE_INPUT).first().focus();
  await page.keyboard.type(PROMPT);
  await page.keyboard.press('Enter');
  // a session can be renamed once it has a transcript
  await chat.getByText(PROMPT).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(10_000);
  await command('Rename Session Tab');
  await page.locator('.quick-input-widget input').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await waitForTab(name);
}

async function command(title) {
  const input = page.locator('.quick-input-widget input');
  for (let attempt = 0; !(await input.isVisible()); attempt++) {
    if (attempt === 5) throw new Error(`command palette did not open for ${title}`);
    // a click on the side bar title takes the keyboard back from a webview
    if (attempt > 0) await page.locator('.part.sidebar .composite.title').first().click();
    await page.keyboard.press('Control+Shift+P');
    await page.waitForTimeout(500);
  }
  await input.fill(`>${title}`);
  await page.locator('.quick-input-list .monaco-list-row.focused', { hasText: title }).first().waitFor({ timeout: 10_000 });
  await page.keyboard.press('Enter');
  // done once the palette closes, or turns into the input box the command opened
  await page.waitForFunction(() => {
    const box = document.querySelector('.quick-input-widget input');
    return !box || box.offsetParent === null || !box.value.startsWith('>');
  });
}

async function focusPanel() {
  await page.locator('.tabs-container .tab[aria-label^="Claude Sessions"]').first().click();
}

async function waitForTab(label) {
  await page.locator(`.tabs-container .tab[aria-label^="${label}"]`).first().waitFor({ timeout: 30_000 });
}

async function tabs() {
  return page.$$eval('.tabs-container .tab', (all) => all.map((t) => t.getAttribute('aria-label') ?? ''));
}

async function activeTabs() {
  const labels = await page.$$eval('.tabs-container .tab.active', (all) => all.map((t) => t.getAttribute('aria-label') ?? ''));
  return labels.map((l) => l.split(',')[0]);
}

async function claudeFrame(known) {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    for (const frame of page.frames().filter((f) => !known.has(f))) {
      if (await frame.locator(CLAUDE_INPUT).count().catch(() => 0)) return frame;
    }
    await page.waitForTimeout(500);
  }
  throw new Error('no Claude Code input found');
}

async function panelFrame() {
  for (const frame of page.frames()) {
    if (await frame.$('#sessions').catch(() => null)) return frame;
  }
  return undefined;
}

async function rows() {
  const frame = await panelFrame();
  if (!frame) return [];
  return frame.$$eval('#sessions li', (all) =>
    all.map((li) => ({ title: li.querySelector('.title').textContent, label: li.querySelector('.label').textContent })),
  );
}

async function waitForRows(test, ms = 60_000) {
  const end = Date.now() + ms;
  while (!test(await rows())) {
    if (Date.now() > end) throw new Error(`rows did not match: ${JSON.stringify(await rows())}`);
    await page.waitForTimeout(500);
  }
}

async function clickRow(title) {
  const frame = await panelFrame();
  await frame.locator('#sessions li', { has: frame.locator('.title', { hasText: new RegExp(`^${title}$`) }) }).click();
}

async function groupWidths() {
  return page.$$eval('.editor-group-container', (all) => all.map((g) => Math.round(g.getBoundingClientRect().width)));
}

async function shrinkGroup(index) {
  const box = await page.locator('.editor-group-container').nth(index).boundingBox();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 5, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

// HTML5 drag events, as Playwright's mouse does not start VS Code's tab drag
async function dragTab(label, groupIndex, side) {
  await page.evaluate(
    async ([label, groupIndex, side]) => {
      const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const tab = document.querySelector(`.tabs-container .tab[aria-label^="${label}"]`);
      const box = document.querySelectorAll('.editor-group-container')[groupIndex].getBoundingClientRect();
      const x = side === 'left' ? box.left + 10 : box.right - 10;
      const y = box.top + box.height / 2;
      const dataTransfer = new DataTransfer();
      const fire = (target, type) =>
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer, clientX: x, clientY: y }));
      fire(tab, 'dragstart');
      await pause(100);
      fire(document.elementFromPoint(x, y), 'dragenter');
      await pause(100);
      const overlay = document.elementFromPoint(x, y);
      fire(overlay, 'dragover');
      await pause(300);
      fire(overlay, 'dragover');
      fire(overlay, 'drop');
      fire(tab, 'dragend');
    },
    [label, groupIndex, side],
  );
}

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}

async function snap(name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
