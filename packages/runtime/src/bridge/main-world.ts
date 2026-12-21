
export type EffortLevelId = 'minimal' | 'low' | 'medium' | 'high' | 'max';

export interface MainWorldQuotaLimit {
  pctLeft: number;
  resetAtMs: number | null;
}

export interface MainWorldQuotaGroup {
  id: 'gemini' | 'claude-gpt' | 'argon' | 'other';
  displayName: string;
  fiveHour: MainWorldQuotaLimit | null;
  weekly: MainWorldQuotaLimit | null;
}

export interface MainWorldUserInfo {
  email: string;
  name: string;
  avatarUrl: string;
  plan: string;
  planId: string;
}

export interface MainWorldModelVariant {
  effort: EffortLevelId;
  label: string;
  modelId: string;
}

export interface MainWorldModelFamily {
  familyKey: string;
  variants: MainWorldModelVariant[];
}

export interface MainWorldSnapshot {
  serviceReady: boolean;
  ready: boolean;
  user: MainWorldUserInfo | null;
  quotaGroups: MainWorldQuotaGroup[];
  selectedModelLabel: string;
  selectedModelId: string;
  canSelectModel?: boolean;
  planners?: { families: MainWorldModelFamily[]; selected: string; active: boolean; followsSettings?: boolean };
  modelFamilies: MainWorldModelFamily[];
  rawModels?: Array<{ label: string; modelId: string }>;
}

type ExecMainWorldFn = (code: string) => Promise<unknown>;

function getExecMainWorld(): ExecMainWorldFn | null {
  const fn = (globalThis as unknown as { __GRAVMATE_EXEC_MAIN_WORLD__?: unknown }).__GRAVMATE_EXEC_MAIN_WORLD__;
  return typeof fn === 'function' ? (fn as ExecMainWorldFn) : null;
}

const EFFORT_ORDER: readonly EffortLevelId[] = ['minimal', 'low', 'medium', 'high', 'max'];

function normalizeEffortToken(raw: string): EffortLevelId | null {
  const s = raw.trim().toLowerCase();
  if (s === 'minimal') return 'minimal';
  if (s === 'low') return 'low';
  if (s === 'medium') return 'medium';
  if (s === 'high') return 'high';
  if (s === 'xhigh' || s === 'max' || s === 'maximum') return 'max';
  return null;
}

/**
 * Parses a model label like "Gemini 4 Neon (XHigh)" or "Claude Opus 5.5 (High)"
 * into `{ familyKey, effort }`. Orchestrator models ("Orchestrator (Neon)") return `effort: null`.
 */
export function splitModelLabelEffort(
  rawLabel: string,
  rawModelId = '',
): { familyKey: string; effort: EffortLevelId | null } {
  const label = rawLabel.trim();
  if (!label) return { familyKey: '', effort: null };

  // Match trailing "(XHigh)" / "(High)" / " High"
  const m =
    /^(.*?)(?:\s*\((Minimal|Low|Medium|High|XHigh|Max|Maximum)\)|\s+(Minimal|Low|Medium|High|XHigh|Max|Maximum))$/i.exec(
      label,
    );
  if (m && m[1]?.trim()) {
    // Exclude Orchestrator labels that happen to contain "High" in submodel display text
    if (!/^orchestrator\b|协调智能体|協調智能體/i.test(m[1].trim())) {
      const effort = normalizeEffortToken(m[2] ?? m[3] ?? '');
      if (effort) {
        return { familyKey: normalizeFamilyKey(m[1]), effort };
      }
    }
  }

  const idMatch = /(?:[-_])(minimal|low|medium|high|xhigh|max)$/i.exec(rawModelId.trim());
  if (idMatch?.[1] && !/orchestrator/i.test(rawModelId)) {
    const effort = normalizeEffortToken(idMatch[1]);
    if (effort) {
      return { familyKey: normalizeFamilyKey(label), effort };
    }
  }

  return { familyKey: normalizeFamilyKey(label), effort: null };
}

export function normalizeFamilyKey(text: string): string {
  return text
    .trim()
    .replace(
      /\s*(?:\((?:Minimal|Low|Medium|High|XHigh|Max|Maximum)\)|\b(?:Minimal|Low|Medium|High|XHigh|Max|Maximum)|(?:极低|極低|低|中|高|超高|极高|極高|最小|最大|최소|낮음|보통|높음|최대))$/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function groupClientModelsIntoFamilies(
  models: ReadonlyArray<{ label: string; modelId: string }>,
): MainWorldModelFamily[] {
  const byFamily = new Map<string, Map<EffortLevelId, MainWorldModelVariant>>();

  for (const m of models) {
    if (!m?.label) continue;
    const { familyKey, effort } = splitModelLabelEffort(m.label, m.modelId);
    if (!familyKey || !effort) continue;
    let map = byFamily.get(familyKey);
    if (!map) {
      map = new Map();
      byFamily.set(familyKey, map);
    }
    if (!map.has(effort)) {
      map.set(effort, { effort, label: m.label, modelId: m.modelId });
    }
  }

  const out: MainWorldModelFamily[] = [];
  for (const [familyKey, map] of byFamily) {
    const variants = EFFORT_ORDER.filter((e) => map.has(e)).map((e) => map.get(e)!);
    if (variants.length > 0) {
      out.push({ familyKey, variants });
    }
  }
  return out;
}

const MAIN_WORLD_BOOTSTRAP_SCRIPT = `
(() => {
  if (window.__haMainWorldBridge && window.__haMainWorldBridge.version === 16) {
    return true;
  }

  const QUOTA_TTL_MS = 25000;
  let cachedGroups = [];
  let lastQuotaAt = 0;
  let quotaInflight = null;
  let quotaOwner = '';
  let quotaGeneration = 0;

  function getFiber(el) {
    if (!el || typeof el !== 'object') return null;
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    const fiber = key ? el[key] : null;
    // React keeps the original host fiber on the DOM node across commits.
    if (fiber?.alternate) {
      let root = fiber;
      while (root.return) root = root.return;
      if (root.stateNode?.current === root.alternate && root.alternate) return fiber.alternate;
    }
    return fiber;
  }

  function getProviders(el) {
    const out = [];
    for (let node = getFiber(el); node; node = node.return) {
      if (node.tag === 10 && node.memoizedProps && node.memoizedProps.value !== undefined) {
        out.push(node.memoizedProps.value);
      }
    }
    return out;
  }

  // Cache only the host element. Always resolve current React state from it.
  let triggerRef;
  function modelTrigger() {
    if (!triggerRef?.isConnected || !triggerRef.matches('[data-testid="model-selector-trigger"]')) {
      triggerRef = document.querySelector('[data-testid="model-selector-trigger"]');
    }
    return triggerRef;
  }

  function getPageSource() {
    return (
      modelTrigger() ||
      document.querySelector('[aria-label="Message input"]') ||
      document.querySelector('[data-testid="settings-button"]') ||
      document.querySelector('a[href="/customizations"]') ||
      (document.querySelector('#root') && document.querySelector('#root').firstElementChild) ||
      (document.body && document.body.firstElementChild)
    );
  }

  // Only use the host's public UI services. Do not read or replace session material.
  async function nativeAccount(action, business) {
    const src = getPageSource();
    if (!src) return null;
    const providers = getProviders(src);
    const auth = providers.find(v => v?.core?.authService)?.core.authService;
    const agent = providers.find(v => typeof v?.getUserStatus === 'function');
    const store = providers.find(v => typeof v?.store?.getState === 'function')?.store;
    if (!agent || !store || !auth) return null;
    if (action === 'login') {
      // The host handles RE_SIGN_IN from an active session, including browser consent.
      if (typeof auth.loginWithRedirect !== 'function') return null;
      const unified = auth.supportsUnifiedLogin === true;
      await auth.loginWithRedirect({
        isGcpTos: !unified && business === true,
        unified,
        enableBusinessLogin: true,
      });
      // loginWithRedirect can resolve after cancellation. Only a fresh identity counts.
      if (typeof auth.checkCurrentAuthStatus === 'function') await auth.checkCurrentAuthStatus();
      const fresh = await agent.getUserStatus({ forceRefresh: true });
      return fresh?.userStatus?.email?.trim().toLowerCase() || null;
    }
    if (action === 'refresh') {
      if (typeof auth.checkCurrentAuthStatus === 'function') await auth.checkCurrentAuthStatus();
      const fresh = await agent.getUserStatus({ forceRefresh: true });
      return fresh?.userStatus?.email?.trim().toLowerCase() || null;
    }
    if (action !== 'identity') return null;
    const data = await agent.getUserStatus({ forceRefresh: true });
    const server = data?.userStatus?.email?.trim().toLowerCase();
    const ui = store.getState()?.userStatus?.email?.trim().toLowerCase();
    return server && server === ui ? server : null;
  }

  function getContextObjects() {
    const src = getPageSource();
    if (!src) {
      return { store: null, service: null, quotaService: null, quotaServiceMode: '', router: null, cascadeCtx: null };
    }
    const list = getProviders(src);
    let store = null, service = null, quotaService = null, quotaServiceMode = '', router = null, cascadeCtx = null;
    for (const val of list) {
      if (!val || typeof val !== 'object') continue;
      if (!store && val.store && typeof val.store.getState === 'function') {
        store = val.store;
      }
      const cloudCode = val.core && typeof val.core === 'object' ? val.core.cloudCodeService : null;
      if (!quotaService && cloudCode && typeof cloudCode.retrieveUserQuotaSummary === 'function') {
        quotaService = cloudCode;
        quotaServiceMode = 'cloudCode';
      } else if (!quotaService && typeof val.retrieveUserQuotaSummary === 'function') {
        quotaService = val;
        quotaServiceMode = 'legacy';
      }
      if (
        !service &&
        ((cloudCode && typeof cloudCode.retrieveUserQuotaSummary === 'function') ||
          typeof val.retrieveUserQuotaSummary === 'function' ||
          typeof val.forkConversation === 'function')
      ) {
        service = cloudCode || val;
      }
      if (!router && typeof val.navigate === 'function' && typeof val.buildRouteTree === 'function') {
        router = val;
      }
      if (!cascadeCtx && val.cascadeContext) {
        cascadeCtx = val.cascadeContext;
      }
    }
    return { store, service, quotaService, quotaServiceMode, router, cascadeCtx };
  }

  function toResetMs(ts) {
    if (!ts) return null;
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    if (ts.seconds != null) {
      return Number(ts.seconds) * 1000 + Math.floor((Number(ts.nanos) || 0) / 1e6);
    }
    return null;
  }

  function classifyGroupId(name) {
    const s = String(name || '');
    if (/argon/i.test(s)) return 'argon';
    if (/claude|gpt|\\b3p\\b/i.test(s)) return 'claude-gpt';
    if (/gemini/i.test(s)) return 'gemini';
    return 'other';
  }

  function normalizeQuotaGroups(rawGroups) {
    if (!Array.isArray(rawGroups)) return [];
    const out = [];
    for (const g of rawGroups) {
      if (!g || typeof g !== 'object') continue;
      const displayName = typeof g.displayName === 'string' ? g.displayName : '';
      const id = classifyGroupId(displayName);
      let fiveHour = null;
      let weekly = null;
      const buckets = Array.isArray(g.buckets) ? g.buckets : [];
      for (const b of buckets) {
        if (!b || b.disabled === true) continue;
        const rawFrac =
          b.remaining && b.remaining.case === 'remainingFraction'
            ? b.remaining.value
            : b.remainingFraction;
        if (typeof rawFrac !== 'number' || !Number.isFinite(rawFrac)) continue;
        const pctLeft = Math.max(0, Math.min(100, Math.round(rawFrac * 100)));
        const rawReset = toResetMs(b.resetTime != null ? b.resetTime : b.resetTimeMs);
        const resetAtMs = pctLeft >= 100 && b.description === '' ? null : rawReset;
        const isWeekly =
          b.window === 'weekly' ||
          /weekly/i.test(String(b.bucketId || '')) ||
          /weekly/i.test(String(b.displayName || ''));
        if (isWeekly) {
          weekly = { pctLeft, resetAtMs };
        } else {
          fiveHour = { pctLeft, resetAtMs };
        }
      }
      if (fiveHour || weekly) {
        out.push({ id, displayName, fiveHour, weekly });
      }
    }
    return out;
  }

  function readQuotaFromRedux(store) {
    try {
      const queries =
        store && typeof store.getState === 'function'
          ? store.getState()?.modelQuotaApi?.queries
          : null;
      if (!queries || typeof queries !== 'object') return [];
      for (const entry of Object.values(queries)) {
        const groups = entry && entry.data && Array.isArray(entry.data.groups) ? entry.data.groups : null;
        if (groups && groups.length > 0) {
          const parsed = normalizeQuotaGroups(groups);
          if (parsed.length > 0) return parsed;
        }
      }
    } catch (_) {}
    return [];
  }

  async function refreshQuota(quotaService, quotaServiceMode, force, email, store) {
    if (quotaOwner !== email) {
      quotaOwner = email;
      cachedGroups = [];
      lastQuotaAt = 0;
      quotaInflight = null;
      quotaGeneration++;
    }
    if (!quotaService || typeof quotaService.retrieveUserQuotaSummary !== 'function') {
      if (cachedGroups.length === 0) {
        const fromStore = readQuotaFromRedux(store);
        if (fromStore.length > 0) {
          cachedGroups = fromStore;
          lastQuotaAt = Date.now();
        }
      }
      return cachedGroups;
    }
    const now = Date.now();
    if (!force && cachedGroups.length > 0 && now - lastQuotaAt < QUOTA_TTL_MS) {
      return cachedGroups;
    }
    if (quotaInflight && !force) return quotaInflight;
    const generation = ++quotaGeneration;
    quotaInflight = Promise.resolve()
      .then(() =>
        quotaServiceMode === 'cloudCode'
          ? quotaService.retrieveUserQuotaSummary(Boolean(force))
          : quotaService.retrieveUserQuotaSummary(force ? { forceRefresh: true } : {}),
      )
      .then((reply) => {
        const raw = reply && reply.response ? reply.response.groups : (reply && reply.groups ? reply.groups : []);
        const parsed = normalizeQuotaGroups(raw);
        if (generation !== quotaGeneration) return [];
        if (parsed.length > 0) {
          cachedGroups = parsed;
          lastQuotaAt = Date.now();
        } else if (cachedGroups.length === 0) {
          const fromStore = readQuotaFromRedux(store);
          if (fromStore.length > 0) {
            cachedGroups = fromStore;
            lastQuotaAt = Date.now();
          }
        }
        return cachedGroups;
      })
      .catch(() => {
        if (generation !== quotaGeneration) return [];
        if (cachedGroups.length === 0) {
          const fromStore = readQuotaFromRedux(store);
          if (fromStore.length > 0) {
            cachedGroups = fromStore;
            lastQuotaAt = Date.now();
          }
        }
        return cachedGroups;
      })
      .finally(() => {
        if (generation === quotaGeneration) quotaInflight = null;
      });
    return quotaInflight;
  }

  async function getSnapshot(forceQuota, includeQuota, syncPlanner) {
    if (syncPlanner) await plannerWrites;
    const { store, service, quotaService, quotaServiceMode, cascadeCtx } = getContextObjects();
    if (!store && !service && !quotaService) {
      return { ready: false, user: null, quotaGroups: cachedGroups, selectedModelLabel: '', selectedModelId: '', rawModels: [] };
    }

    const state = store ? store.getState() : null;
    const us = state && state.userStatus ? state.userStatus : null;
    const user = us
      ? {
          email: String(us.email || ''),
          name: String(us.name || ''),
          avatarUrl: String(us.profilePictureUrl || ''),
          plan: String((us.userTier && us.userTier.name) || ''),
          planId: String((us.userTier && us.userTier.id) || ''),
        }
      : null;

    const clientConfigs =
      (us && us.cascadeModelConfigData && Array.isArray(us.cascadeModelConfigData.clientModelConfigs))
        ? us.cascadeModelConfigData.clientModelConfigs
        : [];
    const rawModels = clientConfigs
      .filter((m) => m && !m.disabled && m.label)
      .map((m) => ({
        label: String(m.label || ''),
        modelId: String(m.modelId || ''),
      }));

    const sel = cascadeCtx && cascadeCtx.state ? cascadeCtx.state.selectedModel : null;
    const selectedModelLabel = String((sel && sel.label) || '');
    const selectedModelId = String((sel && sel.modelId) || '');

    const quotaGroups =
      includeQuota && user && user.email
        ? await refreshQuota(quotaService, quotaServiceMode, Boolean(forceQuota), user.email.toLowerCase(), store)
        : [];
    // Account and quota polls never consume the planner or its React owner.
    const panel = syncPlanner ? document.querySelector('[data-testid="model-selector-panel"]') : null;
    const owner = panel && modelSetter(panel);
    return {
      ready: true,
      serviceReady: Boolean(quotaService || service),
      user,
      quotaGroups,
      selectedModelLabel,
      selectedModelId,
      canSelectModel: Boolean(owner),
      planners: owner ? plannerSnapshot(syncPlanner, panel, owner) : null,
      rawModels,
    };
  }

  function modelSetter(panel = document.querySelector('[data-testid="model-selector-panel"]')) {
    // The provider wraps the owner's setter with setIsOpen(false). Both
    // receive the same setIsOpen and modelOptions. Use only the outer owner.
    for (const fromPanel of [true, false]) {
      const startFiber = getFiber(fromPanel ? panel : modelTrigger());
      let provider;
      for (let node = startFiber, d = 0; node && d < 64; node = node.return, d++) {
        const props = node.memoizedProps;
        if (!props || typeof props.setSelectedModel !== 'function' ||
            typeof props.setIsOpen !== 'function' || !Array.isArray(props.modelOptions)) continue;
        if (props.locked) return null;
        if (!provider) {
          provider = props;
        } else if (provider.setIsOpen === props.setIsOpen &&
                   provider.modelOptions === props.modelOptions &&
                   provider.setSelectedModel !== props.setSelectedModel) {
          return props;
        }
      }
    }
    return null;
  }

  function plannerContext(panel = document.querySelector('[data-testid="model-selector-panel"]'), owner = modelSetter(panel)) {
    const row = panel?.querySelector('[data-testid="model-selector-orchestrator"]');
    if (!row || row.matches(':disabled,[aria-disabled=true],[data-disabled]')) return null;
    if (!owner || typeof owner.orchestratorPick?.select !== 'function') return null;
    const providers = getProviders(row);
    const ctx = providers.find(v => Array.isArray(v?.orchestratorPlanners));
    if (!ctx) return null;
    // Use the actual option passed to the native orchestrator row, not a planner as the chat model.
    for (let node = getFiber(row); node; node = node.return) {
      const model = node.memoizedProps?.model;
      if (!model?.modelId || model.disabled) continue;
      const option = owner.modelOptions.find(m => m.modelId === model.modelId && !m.disabled);
      if (!option) continue;
      const planners = ctx.orchestratorPlanners.filter(m => m && !m.disabled && m.modelId && m.label && m.value != null);
      return {owner, option, planners, ctx, settings: plannerSettings(providers, planners)};
    }
    return null;
  }

  // Antigravity stores the planner (including effort) as a model enum.
  // A nonzero conversation pick masks subsequent changes to that preference.
  const plannerKey = 'orchestratorModel';
  function plannerSettings(providers, planners) {
    for (const provider of providers) {
      if (typeof provider?.getState !== 'function') continue;
      try {
        const state = provider.getState();
        if (typeof state?.getPrefValue !== 'function' || typeof state.setPrefValue !== 'function') continue;
        const value = state.getPrefValue(plannerKey);
        const model = planners.find(m => m.value === value);
        if (model || value === 0) return {provider, state, model, value};
      } catch (_) {}
    }
    return null;
  }

  let watchedSettings;
  let stopWatching;
  function watchPlannerSettings(settings) {
    const provider = settings?.provider;
    if (provider === watchedSettings) return;
    if (typeof stopWatching === 'function') stopWatching();
    watchedSettings = provider;
    stopWatching = undefined;
    if (typeof provider?.subscribe !== 'function') return;
    let last = settings.value;
    stopWatching = provider.subscribe(() => {
      const next = provider.getState()?.getPrefValue?.(plannerKey);
      if (next === last) return;
      last = next;
      window.dispatchEvent(new Event('gravmate:planner-preference'));
    });
  }

  function followPlannerSettings(pick, planners, settings) {
    if (!settings || typeof pick?.select !== 'function') return;
    if (pick.model === 'default' || planners.some(m => m.value === pick.model)) pick.select(0);
  }

  function syncPlannerTrigger() {
    const trigger = modelTrigger();
    const providers = getProviders(trigger);
    const ctx = providers.find(v => v?.orchestratorPlanners?.length && v.orchestratorPick);
    if (!ctx || ctx.locked || !ctx.orchestratorPick.model) return;
    followPlannerSettings(ctx.orchestratorPick, ctx.orchestratorPlanners,
      plannerSettings(providers, ctx.orchestratorPlanners));
  }

  function plannerSnapshot(syncPlanner, panel, setter) {
    const data = plannerContext(panel, setter);
    if (!data) return null;
    const {owner, option, planners, ctx, settings} = data;
    if (syncPlanner) {
      watchPlannerSettings(settings);
      followPlannerSettings(owner.orchestratorPick, planners, settings);
    }
    const picked = owner.orchestratorPick?.model
      ?? owner.orchestratorPick?.selectedModel
      ?? owner.orchestratorPick?.value
      ?? ctx.orchestratorPlanner
      ?? ctx.selectedOrchestratorPlanner
      ?? ctx.orchestratorModel;
    const pickedId = picked && typeof picked === 'object' ? (picked.value ?? picked.modelId ?? picked.model) : picked;
    const current = planners.find(m =>
      m.value === pickedId ||
      m.modelId === pickedId ||
      (pickedId != null && (String(m.value) === String(pickedId) || String(m.modelId) === String(pickedId)))
    ) || ctx.orchestratorDefaultPlanner;
    return {
      models: planners.map(m => ({modelId:m.modelId, label:m.label})),
      selected: (settings ? settings.model ?? ctx.orchestratorDefaultPlanner : current)?.modelId || '',
      followsSettings: !!settings?.model,
      active: owner.selectedModel?.modelId === option.modelId,
    };
  }

  let plannerWrites = Promise.resolve();
  async function selectPlanner(id) {
    const data = plannerContext();
    if (!data) return {ok:false};
    if (id) {
      const planner = data.planners.find(m => m.modelId === id);
      if (!planner) return {ok:false};
      if (data.settings) {
        // Serialize rapid slider commits. Never update the executor preference or
        // reselect an old chat model when an asynchronous write finishes.
        const write = plannerWrites.then(() => data.settings.state.setPrefValue(plannerKey, planner.value));
        plannerWrites = write.catch(() => {});
        followPlannerSettings(data.owner.orchestratorPick, data.planners, data.settings);
        await write;
        return {ok:true};
      }
      data.owner.orchestratorPick.select(planner.value);
    }
    data.owner.setSelectedModel(data.option);
    return {ok:true};
  }

  function selectModelById(targetModelId) {
    if (!targetModelId && !planner) return { ok: false };
    const { store } = getContextObjects();
    const state = store ? store.getState() : null;
    const clientConfigs =
      (state && state.userStatus && state.userStatus.cascadeModelConfigData && state.userStatus.cascadeModelConfigData.clientModelConfigs) || [];

    const targetCfg = clientConfigs.find((m) => m && m.modelId === targetModelId);
    if (!targetCfg || targetCfg.disabled) return { ok: false };

    const owner = modelSetter();
    if (!owner) return { ok: false };
    const option = owner.modelOptions.find(m => m && m.modelId === targetModelId)
      || owner.modelOptions.find(m => m && m.label === targetCfg.label);
    if (!option || option.disabled) return { ok: false };
    try {
      owner.setSelectedModel(option);
      return { ok: true, selectedModelId: targetModelId, selectedModelLabel: option.label };
    } catch (_) {
      return { ok: false };
    }
  }

  function invalidateQuotaCache() {
    quotaOwner = '';
    cachedGroups = [];
    lastQuotaAt = 0;
    quotaInflight = null;
    quotaGeneration++;
    return true;
  }

  function navigateRoute(toPath) {
    if (!toPath || typeof toPath !== 'string') return false;
    const { router } = getContextObjects();
    if (router && typeof router.navigate === 'function') {
      try {
        router.navigate({ to: toPath });
        return true;
      } catch (_) {}
    }
    return false;
  }

  window.__haMainWorldBridge = {
    version: 17,
    nativeAccount,
    getSnapshot,
    selectModelById,
    selectPlanner,
    syncPlannerTrigger,
    invalidateQuotaCache,
    navigateRoute,
  };
  return true;
})();
`;

let bootstrapPromise: Promise<boolean> | null = null;

async function ensureMainWorldBridge(): Promise<ExecMainWorldFn | null> {
  const exec = getExecMainWorld();
  if (!exec) return null;
  if (!bootstrapPromise) {
    bootstrapPromise = exec(MAIN_WORLD_BOOTSTRAP_SCRIPT)
      .then((ok) => Boolean(ok))
      .catch(() => {
        bootstrapPromise = null;
        return false;
      });
  }
  const ready = await bootstrapPromise;
  return ready ? exec : null;
}

export async function nativeAccount(action: 'identity' | 'login' | 'refresh', business = false): Promise<string | null> {
  const exec = await ensureMainWorldBridge();
  if (!exec) return null;
  try {
    const value = await exec(`window.__haMainWorldBridge?.nativeAccount(${JSON.stringify(action)}, ${Boolean(business)})`);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export async function fetchMainWorldSnapshot(forceQuota = false, includeQuota = true, syncPlanner = false): Promise<MainWorldSnapshot | null> {
  const exec = await ensureMainWorldBridge();
  if (!exec) return null;
  try {
    const raw = (await exec(
      `window.__haMainWorldBridge ? window.__haMainWorldBridge.getSnapshot(${Boolean(forceQuota)}, ${Boolean(includeQuota)}, ${Boolean(syncPlanner)}) : null`,
    )) as {
      ready?: boolean;
      serviceReady?: boolean;
      user?: MainWorldUserInfo | null;
      quotaGroups?: MainWorldQuotaGroup[];
      selectedModelLabel?: string;
      selectedModelId?: string;
      canSelectModel?: boolean;
      planners?: { models: Array<{ label: string; modelId: string }>; selected: string; active: boolean; followsSettings?: boolean };
      rawModels?: Array<{ label: string; modelId: string }>;
    } | null;

    if (!raw || !raw.ready) return null;
    return {
      ready: true,
      serviceReady: Boolean(raw.serviceReady),
      user: raw.user ?? null,
      quotaGroups: Array.isArray(raw.quotaGroups) ? raw.quotaGroups : [],
      selectedModelLabel: raw.selectedModelLabel ?? '',
      selectedModelId: raw.selectedModelId ?? '',
      canSelectModel: Boolean(raw.canSelectModel),
      planners: raw.planners ? {
        families: groupClientModelsIntoFamilies(raw.planners.models),
        selected: raw.planners.selected,
        active: raw.planners.active,
        followsSettings: raw.planners.followsSettings,
      } : undefined,
      modelFamilies: groupClientModelsIntoFamilies(raw.rawModels ?? []),
      rawModels: Array.isArray(raw.rawModels) ? raw.rawModels : [],
    };
  } catch {
    return null;
  }
}

export async function syncMainWorldPlannerTrigger(): Promise<void> {
  const exec = await ensureMainWorldBridge();
  if (!exec) return;
  try {
    await exec('window.__haMainWorldBridge?.syncPlannerTrigger()');
  } catch {
    // Older hosts may not expose planner preferences.
  }
}

export async function applyMainWorldModelById(
  targetModelId: string,
  planner = false,
): Promise<{ ok: boolean; selectedModelId?: string; selectedModelLabel?: string }> {
  if (!targetModelId && !planner) return { ok: false };
  const exec = await ensureMainWorldBridge();
  if (!exec) return { ok: false };
  try {
    const res = (await exec(
      `window.__haMainWorldBridge ? window.__haMainWorldBridge.${planner ? 'selectPlanner' : 'selectModelById'}(${JSON.stringify(targetModelId)}) : null`,
    )) as { ok?: boolean; selectedModelId?: string; selectedModelLabel?: string } | null;
    return {
      ok: Boolean(res?.ok),
      selectedModelId: res?.selectedModelId,
      selectedModelLabel: res?.selectedModelLabel,
    };
  } catch {
    return { ok: false };
  }
}

export async function invalidateMainWorldQuotaCache(): Promise<void> {
  const exec = await ensureMainWorldBridge();
  if (!exec) return;
  try {
    await exec('window.__haMainWorldBridge && window.__haMainWorldBridge.invalidateQuotaCache()');
  } catch {
    // Ignore bridge errors
  }
}

export async function navigateMainWorldRoute(toPath: string): Promise<boolean> {
  if (!toPath) return false;
  const exec = await ensureMainWorldBridge();
  if (!exec) return false;
  try {
    const ok = await exec(
      `window.__haMainWorldBridge ? window.__haMainWorldBridge.navigateRoute(${JSON.stringify(toPath)}) : false`,
    );
    return Boolean(ok);
  } catch {
    return false;
  }
}
