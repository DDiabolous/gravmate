import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Exercise the full runtime, including observers that are absent from the isolated menu test.
const bundle = await build({
  entryPoints: ['packages/runtime/src/main.ts'], bundle: true, write: false, format: 'iife',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fixture.test/**', route => route.fulfill({
    contentType: 'text/html;charset=utf-8',
    body: `<header><button data-testid="titlebar-more-actions">...</button></header>
      <aside><button data-testid="settings-button">Settings</button></aside>
      <main style="height:320px;overflow:auto"></main>
      <footer style="border-radius:18px;width:640px;height:98px">
        <div contenteditable="true" style="height:36px"></div>
        <div style="display:flex"><button>+</button><button data-testid="model-selector-trigger">Neon</button></div>
      </footer>`,
  }));
  await page.goto('https://fixture.test/c/long');
  await page.evaluate(() => {
    window.__GRAVMATE_SAVED_LOCALE__ = 'en';
    localStorage.setItem('gravmate:appearance:v1', JSON.stringify({activeThemeId:'amber'}));
    const reply = '<article data-testid="message"><pre><code>'
      + '<span data-testid="line"><span>const x</span><span> = 3;</span></span>\n'.repeat(40) + '</code></pre>'
      + '<div><button aria-label="Good response"></button><button></button><button></button></div></article>';
    document.querySelector('main').innerHTML = reply.repeat(500);
    const configs = [{ label: 'Neon Low', modelId: 'low' }, { label: 'Neon High', modelId: 'high' }];
    const owner = { modelOptions: configs, setSelectedModel() {}, setIsOpen() {} };
    const trigger = document.querySelector('[data-testid=model-selector-trigger]');
    trigger.__reactFiber$fixture = { tag:10, memoizedProps:{value:{
      store:{getState:() => ({userStatus:{cascadeModelConfigData:{clientModelConfigs:configs}}})},
      cascadeContext:{state:{selectedModel:configs[0]}},
    }}};
    window.__GRAVMATE_EXEC_MAIN_WORLD__ = async code => (0,eval)(code);
    window.turns = 500;
    window.__GRAVMATE_IPC_INVOKE__ = async channel => {
      if (channel === 'gravmate:splash-ready') window.ready = true;
      if (channel !== 'gravmate:get-session-usage') return null;
      return {
        conversationId:'long', fullyIdle:true, contextUsage:{usedTokens:40,maxTokens:100},
        speed:{latestTps:370}, turnSummaries:Array.from({ length:window.turns }, (_, i) => ({
          startStepIndex:i, llmCalls:1, inputTokens:100, outputTokens:i, cacheWriteTokens:0, ttftMs:50,
        })),
      };
    };
    trigger.onclick = () => {
      const menu = document.querySelector('[role=menu]');
      if (menu) menu.remove();
      else {
        document.body.insertAdjacentHTML('beforeend', `<div role="menu" style="position:fixed;top:0">
        <div data-testid="model-selector-panel"><div role="menuitem"><span>Neon</span><span>Low</span></div></div></div>`);
        document.body.lastElementChild.firstElementChild.__reactFiber$fixture = {
          memoizedProps: { ...owner, setSelectedModel() {} }, return: { memoizedProps: owner },
        };
      }
    };
    document.querySelector('[data-testid=settings-button]').onclick = () => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.style.cssText = 'position:fixed;top:0;left:0;width:600px';
      dialog.innerHTML = '<button>Models</button><button>Appearance</button><section></section>';
      const content = dialog.querySelector('section');
      dialog.firstChild.onclick = () => { content.textContent = 'Model Quota'; };
      dialog.children[1].onclick = () => {
        content.innerHTML = `<h2>Appearance</h2><div>
          <div><span>Theme</span></div><div><span>Contrast</span></div>
          <div><span>Font</span><button>Default</button></div></div>`;
      };
      document.body.append(dialog);
    };
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.locator('.ha-sb-quota-card').waitFor();
  await page.locator('#ha-header-appearance-btn').waitFor();
  await page.waitForFunction(() => window.ready && document.getElementsByClassName('ha-reply-metrics-badge').length === 500);
  // Count work rather than asserting frame rates on different machines.
  await page.evaluate(() => {
    const stream = document.createElement('span');
    document.querySelector('main').append(stream);
    let chunk = 0;
    window.streaming = setInterval(() => { stream.textContent = String(++chunk); }, 50);
    window.scans = [];
    window.dialogScans = 0;
    const query = document.querySelectorAll;
    document.querySelectorAll = function(selector) {
      if (selector.includes('dialog[open]') || selector.includes('permissions-menu')) window.dialogScans++;
      if (['div, span, p, label', 'button, [role="button"]'].includes(selector)
          || /contenteditable|Good response|aux-pane-floating-composer/.test(selector)) {
        window.scans.push(selector);
      }
      return query.call(this, selector);
    };
  });
  const trigger = page.getByTestId('model-selector-trigger');
  for (let i = 0; i < 6; i++) {
    await trigger.click();
    await page.locator('.ha-effort input:enabled').waitFor();
    await trigger.click();
    await page.locator('.ha-effort').waitFor({ state: 'detached' });
  }
  assert.equal(await page.evaluate(() => window.dialogScans), 0);
  assert.deepEqual(await page.evaluate(() => window.scans), []);
  await page.evaluate(() => {
    clearInterval(window.streaming);
    window.turns++;
    const main = document.querySelector('main');
    main.append(main.firstElementChild.cloneNode(true));
    main.lastElementChild.querySelector('.ha-reply-metrics-badge').remove();
  });
  await page.waitForFunction(() => document.getElementsByClassName('ha-reply-metrics-badge').length === 501);
  await page.evaluate(() => { window.scans = []; });
  await page.locator('.ha-sb-quota-card').click();
  await page.locator('[role=dialog] section').getByText('Model Quota').waitFor();
  await page.locator('[role=dialog]').evaluate(el => el.remove());
  await page.locator('#ha-header-appearance-btn').click();
  await page.locator('#ha-settings-appearance-section').waitFor();
  await page.locator('#ha-settings-language-row').waitFor();
  assert.deepEqual(await page.evaluate(() => window.scans), []);
  assert.deepEqual(errors, []);
  console.log('Long conversation menu and settings checks passed');
} finally {
  await browser.close();
}
