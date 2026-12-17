import {
  ACCOUNT_SWITCH_AVATAR_PATTERN,
  ACCOUNT_SWITCH_EMAIL_PATTERN,
  OVERLAY_ID,
  SHARED_PLAN_PILL_CSS,
  SWITCH_ANIMATION_THEMES,
  SWITCH_OVERLAY_CSS,
  accountSwitchOverlayMarkup,
} from '../../runtime/src/ui/account-switch-overlay.ts';

export function buildAccountSwitchOverlaySnippet(): string {
  const themes = Object.fromEntries(SWITCH_ANIMATION_THEMES.map((theme) => [
    theme, accountSwitchOverlayMarkup(theme, {
      name: '__SWITCH_NAME__', plan: '__SWITCH_PLAN__', initial: '__SWITCH_INITIAL__',
      avatarUrl: 'https://lh3.googleusercontent.com/__SWITCH_AVATAR__',
    }),
  ]));
  const css = SWITCH_OVERLAY_CSS + SHARED_PLAN_PILL_CSS + `
    #${OVERLAY_ID} { background-color: #fff; }
    html[data-ha-color-scheme="dark"] #${OVERLAY_ID} { background-color: #090b0e; }
  `;

  return String.raw`
    const switchOverlayMarkup = ${JSON.stringify(themes)};
    const switchOverlayCss = ${JSON.stringify(css)};
    const switchOverlayId = ${JSON.stringify(OVERLAY_ID)};
    const switchEmailPattern = new RegExp(${JSON.stringify(ACCOUNT_SWITCH_EMAIL_PATTERN.source)});
    const switchAvatarPattern = new RegExp(${JSON.stringify(ACCOUNT_SWITCH_AVATAR_PATTERN.source)}, 'i');
    let activeSwitchOverlay = null;

    function switchWindows() {
      return [...new Set([
        ...(electronMod.BaseWindow?.getAllWindows?.() || []),
        ...(electronMod.BrowserWindow?.getAllWindows?.() || []),
      ])].filter((window) => !window.isDestroyed() && window.contentView);
    }

    function windowContents(window) {
      const contents = new Set(window.webContents ? [window.webContents] : []);
      const stack = [window.contentView];
      while (stack.length) {
        const view = stack.pop();
        if (view.webContents) contents.add(view.webContents);
        stack.push(...(view.children || []));
      }
      return [...contents].filter((wc) => !wc.isDestroyed());
    }

    function switchOwner(sender, windows = switchWindows()) {
      return windows.find((window) => windowContents(window).includes(sender));
    }

    function closeSwitchOverlayEntry(state, window, fade) {
      const entry = state.windows.get(window);
      if (!entry || entry.closing) return;
      entry.closing = true;
      const dispose = () => {
        state.windows.delete(window);
        window.removeListener('closed', onClosed);
        window.removeListener('resize', entry.resize);
        clearInterval(entry.layerTimer);
        if (!window.isDestroyed()) window.contentView.removeChildView(entry.view);
        if (!entry.contents.isDestroyed()) entry.contents.close();
        if (state.windows.size === 0 && activeSwitchOverlay === state) {
          clearTimeout(state.timeout);
          activeSwitchOverlay = null;
        }
      };
      const onClosed = entry.onClosed;
      if (!fade || !entry.attached || entry.contents.isDestroyed()) {
        dispose();
        return;
      }
      void entry.contents.executeJavaScript(
        'document.getElementById(' + JSON.stringify(switchOverlayId) + ').dataset.leaving = "true"',
      ).catch(() => {});
      setTimeout(dispose, 380);
    }

    function finishSwitchOverlay(state, succeeded) {
      if (!state || activeSwitchOverlay !== state) return;
      if (!succeeded) {
        for (const window of state.windows.keys()) closeSwitchOverlayEntry(state, window, false);
        return;
      }
      state.applied = true;
      for (const [window, entry] of state.windows) {
        if (entry.ready) closeSwitchOverlayEntry(state, window, true);
      }
    }

    async function beginSwitchOverlay(event, account, options) {
      if (options?.nativeOverlay !== true || typeof electronMod.WebContentsView !== 'function') return null;
      const windows = switchWindows();
      const owner = switchOwner(event.sender, windows);
      if (!owner) return null;
      const origin = new URL(event.senderFrame.url).origin;
      const relatedWindows = windows.filter((window) => window === owner || windowContents(window).some((wc) => {
        try { return new URL(wc.getURL()).origin === origin; } catch (_) { return false; }
      }));
      const state = {
        id: crypto.randomUUID(), email: account.email.trim().toLowerCase(),
        applied: false, windows: new Map(), timeout: null,
      };
      activeSwitchOverlay = state;

      const dark = options.scheme === 'dark';
      const theme = Object.hasOwn(switchOverlayMarkup, options.theme) ? options.theme : 'prism';
      const tint = theme === 'image' && typeof options.tint === 'string' && /^#[0-9a-f]{6}$/i.test(options.tint)
        ? ' style="--ha-switch-tint:' + options.tint + '"' : '';
      const escape = (value) => String(value || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
      const rawPlan = shortenPlan(account.plan);
      const plan = rawPlan === 'Pro' || rawPlan === 'Ultra' ? rawPlan : '';
      const name = [account.alias, account.name].find((value) =>
        typeof value === 'string' && value.trim() && !switchEmailPattern.test(value),
      )?.trim() || '';
      const photo = typeof account.avatarUrl === 'string' && account.avatarUrl.length <= 262144 && switchAvatarPattern.test(account.avatarUrl)
        ? account.avatarUrl : 'data:,';
      const values = {
        __SWITCH_NAME__: name,
        __SWITCH_INITIAL__: (Array.from(name)[0] || '').toUpperCase(),
        __SWITCH_PLAN__: plan,
        __switch_plan__: plan.toLowerCase(),
        'https://lh3.googleusercontent.com/__SWITCH_AVATAR__': photo,
      };
      const markup = switchOverlayMarkup[theme]
        .replace(/__SWITCH_NAME__|__SWITCH_INITIAL__|__SWITCH_PLAN__|__switch_plan__|https:\/\/lh3\.googleusercontent\.com\/__SWITCH_AVATAR__/g,
          (token) => escape(values[token]))
        .replace('data-ha-ignore="true"', 'data-ha-ignore="true" data-visible="true"');
      const html = '<!doctype html><html data-ha-color-scheme="' + (dark ? 'dark' : 'light') + '"' + tint + '><head>' +
        '<meta charset="utf-8"><meta name="referrer" content="no-referrer">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: https://googleusercontent.com https://*.googleusercontent.com">' +
        '<style>' + switchOverlayCss + '</style></head><body>' + markup + '</body></html>';

      let loadTimer;
      const loads = relatedWindows.map(async (window) => {
        try {
          const view = new electronMod.WebContentsView({
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
          });
          const contents = view.webContents;
          const resize = () => {
            if (window.isDestroyed()) return;
            const { width, height } = window.getContentBounds();
            view.setBounds({ x: 0, y: 0, width, height });
          };
          const entry = {
            view, contents, resize, attached: false, ready: false, closing: false, layerTimer: null,
            onClosed: () => closeSwitchOverlayEntry(state, window, false),
          };
          state.windows.set(window, entry);
          window.once('closed', entry.onClosed);
          view.setBackgroundColor('#00000000');
          await contents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
          if (activeSwitchOverlay !== state || entry.closing || window.isDestroyed()) return;
          resize();
          window.contentView.addChildView(view);
          window.on('resize', resize);
          entry.attached = true;
          entry.layerTimer = setInterval(() => {
            if (!window.isDestroyed() && window.contentView.children?.at(-1) !== view) {
              window.contentView.addChildView(view);
            }
          }, 100);
        } catch (_) {
          closeSwitchOverlayEntry(state, window, false);
        }
      });

      await Promise.race([Promise.all(loads), new Promise((resolve) => { loadTimer = setTimeout(resolve, 1200); })]);
      clearTimeout(loadTimer);
      for (const [window, entry] of state.windows) {
        if (!entry.attached) closeSwitchOverlayEntry(state, window, false);
      }
      if (state.windows.size === 0) {
        if (activeSwitchOverlay === state) activeSwitchOverlay = null;
        return null;
      }
      state.timeout = setTimeout(() => {
        const ownerEntry = state.windows.get(owner);
        for (const window of state.windows.keys()) closeSwitchOverlayEntry(state, window, false);
        if (ownerEntry && !ownerEntry.ready && !owner.isDestroyed()) {
          if (typeof legacy112 !== 'undefined' && legacy112) switchLog('legacy-identity-unconfirmed');
          const message = typeof options.failureMessage === 'string' ? options.failureMessage.slice(0, 200) : 'Could not confirm the account switch.';
          if (owner.webContents && typeof owner.webContents.send === 'function' && !owner.webContents.isDestroyed?.()) {
            try { owner.webContents.send('gravmate:accounts-switch-error', { message }); } catch (_) {}
          } else {
            void electronMod.dialog?.showMessageBox?.(owner, { type: 'warning', message }).catch(() => {});
          }
        }
      }, 30000);
      return state;
    }

    ipcMain.handle('gravmate:accounts-switch-overlay-status', (event) => {
      if (!trusted(event)) return null;
      const owner = switchOwner(event.sender);
      const state = activeSwitchOverlay;
      return {
        supported: Boolean(owner && typeof electronMod.WebContentsView === 'function'),
        pending: state?.windows.has(owner) ? { id: state.id, email: state.email } : null,
      };
    });

    ipcMain.handle('gravmate:accounts-switch-overlay-ready', (event, data) => {
      if (!trusted(event)) return false;
      const state = activeSwitchOverlay;
      const owner = switchOwner(event.sender);
      const entry = state?.windows.get(owner);
      if (!entry || data?.id !== state.id || data.email !== state.email) return false;
      if (typeof legacy112 !== 'undefined' && legacy112) switchLog('legacy-identity-confirmed');
      entry.ready = true;
      if (state.applied) closeSwitchOverlayEntry(state, owner, true);
      return true;
    });
  `;
}
