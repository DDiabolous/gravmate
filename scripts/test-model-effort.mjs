import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Run with node scripts/test-model-effort.mjs after installing Playwright Chromium.
const bundle = await build({
  stdin: { contents: `
    import { ModelSelectorEnhancer } from './packages/runtime/src/ui/model-selector.ts';
    import { setEffortEnabled } from './packages/runtime/src/ui/model-effort.ts';
    window.setEffortEnabled = setEffortEnabled;
    new ModelSelectorEnhancer({enabled:true, locale:'zh-CN'}).start();
  `, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://fixture.test/', route => route.fulfill({ contentType:'text/html;charset=utf-8', body:`
    <button data-testid="model-selector-trigger">Neon</button>
    <div role="menu" style="width:max-content;min-width:256px;max-width:320px">
      <div data-testid="model-selector-panel" style="flex-direction:column;overflow:hidden">
        <div style="display:flex;flex-direction:column;flex-grow:1;min-height:0">
        <div data-testid="model-selector-scroll-container" style="display:flex;flex-direction:column;overflow-y:auto;min-height:0">
        <div>
        <div role="menuitem" id="other" data-testid="model-selector-orchestrator">协调智能体 Neon</div>
        <div role="menuitem" id="neon"><span>Neon</span><span>中</span><svg class="lucide-chevron-right"></svg></div>
        <div role="menuitem" id="opus" data-testid="model-selector-effort-group-row"><span><span data-testid="model-selector-effort-group" style="font:450 12px/16px Arial;letter-spacing:.2px">Opus</span><span>低</span><button data-testid="info">i</button></span><span class="shrink-0" id="arrow">›</span></div>
        </div><div><div role="menuitem" id="solo">Solo</div></div></div></div>
      </div>
    </div>` }));
  await page.goto('https://fixture.test/');
  await page.evaluate(() => {
    window.calls = [];
    const gate = new Promise(resolve => { window.releaseModels = resolve; });
    window.__GRAVMATE_EXEC_MAIN_WORLD__ = async code => {
      if (code.includes('.getSnapshot(')) await gate;
      return (0,eval)(code);
    };
    const configs = ['Neon','Opus','Solo'].flatMap((name,i) =>
      ['Low','Medium','High','XHigh'].slice(0,[4,3,1][i]).map(level =>
        ({label:name+' ('+level+')', modelId:name+'-'+level})));
    const cascadeContext = {state:{selectedModel:configs[1]}};
    const store = {getState:()=>({userStatus:{cascadeModelConfigData:{clientModelConfigs:configs}}})};
    document.querySelector('button').__reactFiber$fixture = {tag:10,memoizedProps:{value:{cascadeContext,store}}};
    const panel = document.querySelector('[data-testid=model-selector-panel]');
    const menu = panel.parentElement;
    window.originalPanel = panel;
    window.closes = 0;
    const owner = {
      modelOptions: configs,
      setIsOpen(open) {
        if (!open) window.closes++;
        panel.hidden = !open;
      },
      setSelectedModel(option) {
        window.calls.push(option.modelId);
        cascadeContext.state.selectedModel = option;
      },
    };
    window.setupPlanners = () => {
      const model = {modelId:'orchestrator', label:'Orchestrator'};
      const planners = configs.slice(0,7).map((m,i)=>({...m,value:i+1}));
      owner.modelOptions.push(model);
      owner.orchestratorPick = {select(value){ window.calls.push('planner:'+value); this.model = value; }};
      panel.querySelector('#other').__reactFiber$fixture = {
        memoizedProps:{model}, return:{tag:10,memoizedProps:{value:{
          orchestratorPlanners:planners, orchestratorDefaultPlanner:planners[2],
        }}},
      };
    };
    document.querySelector('button').onclick = () => owner.setIsOpen(panel.hidden);
    panel.__reactFiber$fixture = {
      memoizedProps: { ...owner, setSelectedModel(option) {
        owner.setSelectedModel(option);
        owner.setIsOpen(false);
      }},
      return: { memoizedProps: owner },
    };
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') owner.setIsOpen(false);
    });
    document.addEventListener('pointerdown', e => {
      if (!menu.contains(e.target) && e.target !== document.querySelector('button')) owner.setIsOpen(false);
    });
    // Host capture handlers run before a listener on the panel.
    document.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-ha-family]') && !e.target.closest('[data-testid=info]')) {
        panel.hidden = true;
      }
    }, true);
    panel.onclick = e => window.calls.push('native:'+e.target.closest('[role=menuitem]').id);
    panel.onpointermove = e => { if(e.target.closest('[data-ha-family]')) window.calls.push('submenu'); };
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const range = page.getByRole('slider');
  const firstHeight = await page.evaluate(() => {
    const slider = document.querySelector('.ha-effort');
    if (!slider?.querySelector('input:disabled')) throw Error('missing initial track');
    window.firstSlider = slider;
    const height = slider.offsetHeight;
    window.releaseModels();
    return height;
  });
  await page.waitForSelector('.ha-effort input:enabled',{timeout:3000});
  assert.ok(await range.evaluate((input, height) => input.closest('.ha-effort') === window.firstSlider
    && window.firstSlider.offsetHeight === height, firstHeight));
  assert.equal(await range.inputValue(),'1');
  const positions = await page.evaluate(() => ['#solo','#other','.ha-effort'].map(sel => document.querySelector(sel).getBoundingClientRect().top));
  assert.ok(positions[0] < positions[1] && positions[1] < positions[2]);
  assert.equal(await page.locator('#neon svg').isVisible(),false);
  await page.hover('#opus');
  assert.equal(await page.locator('#arrow').isVisible(),false);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div role="menu" id="submenu"><span data-testid="model-selector-effort-header">思考强度</span></div>'));
  assert.equal(await page.locator('#submenu').isVisible(),false);
  await page.hover('#other');
  assert.equal(await page.locator('#submenu').isVisible(),true);
  await page.locator('#submenu').evaluate(el => el.remove());
  await page.click('#opus');
  assert.ok(await range.isVisible(), 'model selection must keep the menu visible');
  assert.equal(await page.locator('.ha-effort header, .ha-effort footer').count(), 0);
  const trackLayout = await page.evaluate(() => {
    const t = document.querySelector('.ha-effort-track').getBoundingClientRect();
    const out = document.querySelector('.ha-effort output');
    const o = out.getBoundingClientRect();
    return { t, o, text: out.textContent, tier: out.dataset.tier, hasIcon: Boolean(out.querySelector('svg')) };
  });
  assert.equal(trackLayout.text, '低');
  assert.equal(trackLayout.tier, '0');
  assert.equal(trackLayout.hasIcon, false);
  assert.ok(trackLayout.o.left >= trackLayout.t.right);
  assert.equal(await range.getAttribute('max'),'2');
  assert.equal(await range.inputValue(),'0');
  const activeSparks = () => page.locator('.ha-effort-sparks').evaluate(el => Number(el.dataset.live));
  const burstSparks = () => page.locator('.ha-effort-sparks').evaluate(el => Number(el.dataset.burst));
  await page.waitForTimeout(80);
  const lowAmbient = await activeSparks();
  assert.ok(lowAmbient > 0);
  const rect = await range.boundingBox();
  await page.mouse.move(rect.x+10,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width-10,rect.y+rect.height/2,{steps:10});
  assert.deepEqual(await page.evaluate(()=>window.calls),['Opus-Low']);
  assert.ok(await burstSparks() > 0);
  await page.mouse.up();
  assert.ok(await burstSparks() >= 10);
  await page.waitForTimeout(1100);
  assert.equal(await burstSparks(),0);
  const highAmbient = await activeSparks();
  assert.ok(highAmbient > lowAmbient);
  await range.press('ArrowLeft');
  await page.click('#neon');
  await page.waitForTimeout(80);
  await page.emulateMedia({reducedMotion:'reduce'});
  await range.press('End');
  assert.equal(await activeSparks(),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const enabledHeight = await page.locator('.ha-effort').evaluate(el => el.getBoundingClientRect().height);
  await page.click('#solo');
  // Models without effort levels keep the (greyed) slider so the menu height never jumps.
  assert.equal(await range.isDisabled(),true);
  assert.equal(await activeSparks(),0);
  assert.equal(await page.locator('.ha-effort').evaluate(el => el.getBoundingClientRect().height), enabledHeight);
  await page.click('#other');
  const detachPanel = async () => {
    await page.evaluate(() => window.originalPanel.remove());
    await page.waitForFunction(() => !window.originalPanel.querySelector('[data-ha-family]'));
  };
  await detachPanel();
  assert.equal(await page.evaluate(() => window.originalPanel.querySelectorAll('[data-ha-effort-hide]').length), 0);
  assert.deepEqual(await page.evaluate(()=>window.calls),[
    'Opus-Low','Opus-High','Opus-Medium','Neon-Medium','Neon-XHigh','Solo-Low','native:other',
  ]);
  // Close before the sizing frame and deliver failed snapshots from old opens
  // after the final mount. Only the live menu should handle the next click.
  await page.evaluate(async () => {
    const exec = window.__GRAVMATE_EXEC_MAIN_WORLD__;
    const pending = [];
    window.__GRAVMATE_EXEC_MAIN_WORLD__ = code => code.includes('.getSnapshot(')
      ? new Promise(resolve => pending.push(resolve)) : exec(code);
    const menu = document.querySelector('[role=menu]');
    for (let i = 0; i < 10; i++) {
      menu.append(window.originalPanel);
      await new Promise(resolve => setTimeout(resolve, 0));
      window.originalPanel.remove();
      await Promise.resolve();
    }
    window.__GRAVMATE_EXEC_MAIN_WORLD__ = exec;
    menu.append(window.originalPanel);
    await Promise.resolve();
    if (pending.length !== 10) throw Error('missing bridge requests');
    pending.reverse().forEach(resolve => resolve(null));
  });
  await page.waitForSelector('[data-ha-menu-sized] .ha-effort', {timeout:2000});
  assert.equal(await range.count(), 1);
  const beforeRapidSelection = await page.evaluate(() => window.calls.length);
  await page.click('#opus');
  assert.deepEqual(await page.evaluate(n => window.calls.slice(n), beforeRapidSelection), ['Opus-Low']);
  await page.click('#solo');
  await detachPanel();
  // Reopen without a native effort hint. The previous choice should survive.
  await page.evaluate(async () => {
    window.originalPanel.querySelector('#neon span:nth-child(2)').remove();
    document.querySelector('[role=menu]').append(window.originalPanel);
    await Promise.resolve();
    const slider = window.originalPanel.querySelector('.ha-effort');
    if (!slider || slider.hasAttribute('aria-busy') || slider.dataset.selected !== 'Solo-Low') {
      throw Error('cached slider missing before first paint');
    }
  });
  await page.locator('#neon[data-ha-family]').waitFor({timeout:2000});
  await page.click('#neon');
  assert.equal(await range.inputValue(),'3');
  assert.equal(await page.evaluate(()=>window.calls.at(-1)), 'Neon-XHigh');
  await page.click('#opus');
  await range.press('ArrowRight');
  assert.equal(await page.evaluate(()=>window.calls.at(-1)), 'Opus-Medium');
  assert.equal(await page.evaluate(()=>window.closes),0);
  assert.ok(await range.evaluate(el => el.closest('[data-testid=model-selector-panel]') === window.originalPanel));
  for (const action of ['escape','outside']) {
    if (action === 'escape') await page.keyboard.press('Escape');
    else await page.mouse.click(600,500);
    assert.equal(await range.isVisible(),false);
    await page.click('[data-testid=model-selector-trigger]');
    assert.ok(await range.isVisible());
  }
  await detachPanel();
  await range.waitFor({state:'detached',timeout:2000});
  await page.evaluate(() => {
    window.setupPlanners();
    window.originalPanel.querySelector('#other').innerHTML =
      '<span style="opacity:0"><svg class="placeholder" width="16" height="16"><path d="M0 0"/></svg></span>协调智能体 <span data-testid="model-selector-orchestrator-model">Neon 超高</span>';
    window.originalPanel.querySelector('#neon').insertAdjacentHTML('beforeend',
      '<span id="neon-check-wrap"><svg class="lucide-check" width="16" height="16"><path d="M20 6 9 17l-5-5"/></svg></span>');
    document.querySelector('[role=menu]').append(window.originalPanel);
  });
  await page.waitForSelector('[data-ha-orchestrator]',{timeout:2000});
  assert.equal(await page.locator('.ha-planners').count(),0);
  assert.equal(await page.getByTestId('model-selector-orchestrator-model').isVisible(),true);
  assert.deepEqual(await page.getByTestId('model-selector-orchestrator-model').evaluate(el => ({
    label: el.getAttribute('data-ha-orch-label'),
    fontSize: getComputedStyle(el).fontSize,
    after: getComputedStyle(el, '::after').content,
  })), { label: 'Neon', fontSize: '0px', after: '"Neon"' });
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="model-selector-orchestrator-model"]');
    el.textContent = 'Neon 低';
  });
  assert.deepEqual(await page.getByTestId('model-selector-orchestrator-model').evaluate(el => ({
    label: el.getAttribute('data-ha-orch-label'),
    fontSize: getComputedStyle(el).fontSize,
    after: getComputedStyle(el, '::after').content,
  })), { label: 'Neon', fontSize: '0px', after: '"Neon"' });
  assert.equal(await page.locator('#other .ha-orchestrator-icon').count(),1);
  assert.ok(await page.evaluate(() => {
    const m = document.querySelector('[role="menu"]').getBoundingClientRect();
    const p = document.querySelector('[data-testid="model-selector-panel"]').getBoundingClientRect();
    return p.right <= m.right + 1;
  }));
  assert.equal(await page.locator('#neon .lucide-check').isVisible(),true);
  assert.equal(await page.locator('#neon-check-wrap').isVisible(),true);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div role="menu" id="orch-submenu"><span data-testid="orchestrator-picker-row">Gemini 4 Neon</span></div>'));
  assert.equal(await page.locator('#orch-submenu').isVisible(),false);
  await page.locator('#orch-submenu').evaluate(el => el.remove());
  await page.click('#neon');
  assert.equal(await page.locator('[data-ha-selected]').count(),1);
  assert.ok(await page.locator('#neon[data-ha-selected]').count() === 1);
  const menuSize = () => page.getByRole('menu').evaluate(el => [el.offsetWidth,el.offsetHeight]);
  const before = await menuSize();
  assert.ok(before[0] >= 236 && before[0] < 280);
  await page.click('#other');
  assert.equal(await page.locator('.ha-planners').count(),0);
  assert.equal(await page.locator('[data-ha-selected]').count(),1);
  assert.ok(await page.locator('#other[data-ha-selected]').count() === 1);
  assert.deepEqual(await menuSize(),before);
  assert.equal(await range.isDisabled(),false);
  assert.equal(await range.inputValue(),'2');
  assert.equal(await page.locator('.ha-effort output').getAttribute('data-tier'),'2');
  assert.equal(await page.evaluate(()=>window.calls.at(-1)), 'orchestrator');
  assert.ok(await page.evaluate(()=>!window.calls.some(c => String(c).startsWith('planner:'))));
  await page.locator('.ha-effort output').click();
  assert.equal(await page.locator('.ha-effort output').getAttribute('data-tier'),'3');
  assert.deepEqual(await page.evaluate(()=>window.calls.slice(-2)), ['planner:4','orchestrator']);
  await page.click('#opus');
  assert.equal(await page.locator('[data-ha-selected]').count(),1);
  assert.ok(await page.locator('#opus[data-ha-selected]').count() === 1);
  assert.equal(await range.isDisabled(),false);
  assert.equal(await page.evaluate(()=>window.calls.at(-1)), 'Opus-Low');
  await page.evaluate(() => {
    window.badgeEvents = 0;
    const neon = document.querySelector('#neon');
    const badge = document.createElement('span');
    badge.id = 'neon-badge';
    badge.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
    badge.innerHTML = '<span>最新</span><svg width="14" height="14" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 14v-4m0-4h.01"/></svg>';
    badge.addEventListener('pointerenter', () => window.badgeEvents++);
    badge.addEventListener('pointermove', () => window.badgeEvents++);
    neon.append(badge);
  });
  const callCountBeforeHover = await page.evaluate(() => window.calls.length);
  await page.locator('#neon span').first().hover();
  assert.equal(await page.evaluate(n => window.calls.slice(n).includes('submenu'), callCountBeforeHover), false);
  await page.locator('#neon-badge').hover();
  assert.ok(await page.evaluate(() => window.badgeEvents > 0));
  await page.click('#other');
  assert.equal(await range.isDisabled(),false);
  assert.equal(await range.inputValue(),'3');
  // A previous menu pick (Neon High) must not mask Carbon Medium in Settings.
  await detachPanel();
  await page.evaluate(() => {
    const panel = window.originalPanel;
    const owner = panel.__reactFiber$fixture.return.memoizedProps;
    owner.selectedModel = owner.modelOptions.find(m => m.modelId === 'orchestrator');
    owner.orchestratorPick.model = 3;
    const provider = panel.querySelector('#other').__reactFiber$fixture.return;
    const ctx = provider.memoizedProps.value;
    ctx.orchestratorPick = owner.orchestratorPick;
    ctx.orchestratorPlanners.push(...['Low','Medium','High'].map((level,i) => ({
      modelId:'carbon-'+level, label:'Gemini 4 Carbon ('+level+')', value:10+i,
    })));
    const prefs = window.prefs = {orchestratorModel:11, orchestratorExecutorModel:99};
    const listeners = new Set();
    window.prefWrites = [];
    window.changePref = value => {
      prefs.orchestratorModel = value;
      for (const notify of listeners) notify();
    };
    const settings = {
      getPrefValue(key) { return prefs[key]; },
      async setPrefValue(key, value) {
        window.prefWrites.push([key,value]);
        await new Promise(resolve => setTimeout(resolve, value === 10 ? 60 : 5));
        window.changePref(value);
      },
    };
    provider.return = {tag:10,memoizedProps:{value:{
      getState:() => settings, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    }}};
    document.querySelector('[role=menu]').append(panel);
  });
  await page.waitForSelector('.ha-effort[data-selected="carbon-Medium"]',{timeout:2000});
  assert.equal(await page.getByTestId('model-selector-orchestrator-model').getAttribute('data-ha-orch-label'), 'Gemini 4 Carbon');
  assert.equal(await range.inputValue(),'1');
  assert.equal(await page.evaluate(() => window.calls.at(-1)), 'planner:0');
  assert.deepEqual(await page.evaluate(() => window.prefWrites), []);
  await range.press('Home');
  await range.press('End');
  await page.waitForFunction(() => window.prefs.orchestratorModel === 12, null, {timeout:2000});
  assert.deepEqual(await page.evaluate(() => window.prefWrites), [['orchestratorModel',10],['orchestratorModel',12]]);
  assert.equal(await page.evaluate(() => window.prefs.orchestratorExecutorModel), 99);
  await page.evaluate(() => window.changePref(2));
  await page.waitForSelector('.ha-effort[data-selected="Neon-Medium"]',{timeout:2000});
  assert.equal(await range.inputValue(),'1');
  await detachPanel();
  await page.evaluate(async () => {
    window.changePref(10);
    document.querySelector('[role=menu]').append(window.originalPanel);
    await Promise.resolve();
    if (window.originalPanel.querySelector('.ha-effort[data-selected="Neon-Medium"]')) {
      throw Error('stale planner rendered after a settings change');
    }
  });
  await page.waitForSelector('.ha-effort[data-selected="carbon-Low"]',{timeout:2000});
  assert.equal(await range.inputValue(),'0');
  // Flat multi-Orchestrator rows ("协调智能体（Neon）") also move to bottom and keep the menu open on click.
  await page.evaluate(() => {
    const flat = { label: 'Orchestrator (Neon)', modelId: 'orch-neon' };
    const fiber = window.originalPanel.__reactFiber$fixture;
    fiber.return.memoizedProps.modelOptions.push(flat);
    document.querySelector('[data-testid=model-selector-trigger]').__reactFiber$fixture.memoizedProps.value.store
      .getState().userStatus.cascadeModelConfigData.clientModelConfigs.push(flat);
    const firstGroup = window.originalPanel.querySelector('[data-testid="model-selector-scroll-container"] > div');
    firstGroup.insertAdjacentHTML('afterbegin', '<div role="menuitem" id="orch-neon">协调智能体（Neon）</div>');
  });
  await detachPanel();
  await page.evaluate(() => document.querySelector('[role=menu]').append(window.originalPanel));
  await page.waitForSelector('#orch-neon[data-ha-orch-model="orch-neon"]',{timeout:2000});
  const flatPos = await page.evaluate(() => ['#solo','#orch-neon','.ha-effort'].map(s => document.querySelector(s).getBoundingClientRect().top));
  assert.ok(flatPos[0] < flatPos[1] && flatPos[1] < flatPos[2]);
  const closesBeforeFlat = await page.evaluate(() => window.closes);
  await page.click('#orch-neon');
  assert.equal(await page.evaluate(() => window.calls.at(-1)), 'orch-neon');
  assert.equal(await page.evaluate(() => window.closes), closesBeforeFlat);
  assert.ok(await range.isVisible());
  assert.equal(await range.isDisabled(), true);
  assert.equal(await page.locator('#orch-neon[data-ha-selected]').count(), 1);
  await page.evaluate(() => window.setEffortEnabled(false));
  await range.waitFor({state:'detached',timeout:2000});
  assert.equal(await page.locator('.ha-planners').count(),0);
  assert.equal(await page.locator('[data-ha-family],[data-ha-effort-enabled],[data-ha-orchestrator],[data-ha-selected],[data-ha-orch-label],[data-ha-orch-item],[data-ha-orch-model]').count(),0);
  assert.notEqual(await page.getByTestId('model-selector-orchestrator-model').evaluate(el => getComputedStyle(el).fontSize), '0px');
  assert.equal(await page.getByTestId('model-selector-orchestrator-model').textContent(),'Neon 低');
  assert.ok(await page.locator('#neon .lucide-check').isVisible());
  assert.ok(await page.locator('#arrow').isVisible());
  assert.equal(await page.evaluate(() => localStorage.getItem('gravmate.modelEffort.enabled')), '0');
  await page.click('#other');
  assert.equal(await page.evaluate(()=>window.calls.at(-1)), 'native:other');
  await page.evaluate(() => window.setEffortEnabled(true));
  await range.waitFor({timeout:2000});
  await detachPanel();
  await page.evaluate(() => {
    window.originalPanel.__reactFiber$fixture.return = null;
    document.querySelector('[role=menu]').append(window.originalPanel);
  });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('[data-ha-family]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Model effort browser checks passed');
} finally { await browser.close(); }
