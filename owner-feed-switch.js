(() => {
  const markets = document.body.hasAttribute('data-tradingview-chart');
  const current = markets ? 'tradingview' : 'exness';
  const terminalPath = '/tradingpro-tradingpro-staging-auth/';
  const modes = [['exness', 'TradingPRO'], ['tradingview', 'TradingView']];
  const feedCookie = '__Host-tradingpro_owner_feed';

  function saveFeed(feed) {
    document.cookie = feedCookie + '=' + feed + '; Max-Age=31536000; Path=/; Secure; SameSite=Lax';
  }

  const css = document.createElement('style');
  css.textContent = `
    .owner-mode-switch {display:inline-flex;align-items:center;gap:4px;flex:none;white-space:nowrap}
    .owner-mode-switch .owner-mode-button {
      display:inline-flex;align-items:center;min-height:28px;padding:2px 8px;border-radius:5px;
      border:1px solid #587088;background:var(--panel,#192431);color:var(--text,#edf3fa);
      font:650 12px/1.2 system-ui,sans-serif;cursor:pointer
    }
    .owner-mode-button .owner-pro-accent {color:#e9a744}
    .owner-mode-switch .owner-mode-button[aria-pressed="true"] {background:#26384c;color:#f3f7fb;border-color:#48627f}
    .owner-mode-switch .owner-mode-button:hover {border-color:#6d89a6}
    .owner-mode-switch .owner-mode-button:focus-visible {outline:2px solid #71b7fa;outline-offset:2px}
    :root[data-theme="light"] .owner-mode-switch .owner-mode-button:not([aria-pressed="true"]) {border-color:#91a7bc;background:#f8fbfe;color:#24394d}\n    #authGate .owner-mode-switch .owner-mode-button {color:#edf3fa;background:#26384c}
    body[data-tradingview-chart] :is(label[for="gold-chart-source"],#gold-chart-source) {display:none}
    @media(max-width:700px) {.owner-mode-switch .owner-mode-button {padding-inline:6px;font-size:11px}}
  `;
  document.head.append(css);

  function createSwitcher() {
    const group = document.createElement('div');
    group.className = 'owner-mode-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Chart mode');
    for (const [mode, name] of modes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'owner-mode-button';
      button.setAttribute('aria-pressed', String(mode === current));
      if (mode === 'exness') {
        const accent = document.createElement('span');
        accent.className = 'owner-pro-accent';
        accent.textContent = 'PRO';
        button.append('Trading', accent);
        button.title = 'Exness Bid/Ask';
      } else {
        button.textContent = name;
      }
      button.addEventListener('click', () => {
        saveFeed(mode);
        if (mode === current) {
          const gate = document.getElementById('authGate');
          if (mode === 'exness' && gate?.getClientRects().length) document.getElementById('navGuestBtn')?.click();
          return;
        }
        location.assign(mode === 'tradingview' ? '/markets' : terminalPath + '?guest=1');
      });
      group.append(button);
    }
    return group;
  }

  if (markets) {
    document.querySelector('.owner-header .owner-brand')?.replaceWith(createSwitcher());
  } else {
    for (const button of document.querySelectorAll('#navGuestBtn, #authGuestBtn')) {
      button.addEventListener('click', () => saveFeed('exness'));
    }
    document.querySelector('#authGate .tp-logo')?.replaceWith(createSwitcher());
    document.querySelector('.top-left')?.prepend(createSwitcher());
    document.querySelector('.mobile-header .mobile-brand')?.replaceWith(createSwitcher());
  }
})();
