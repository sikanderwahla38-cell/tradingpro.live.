(() => {
  const markets = document.body.hasAttribute('data-tradingview-chart');
  const terminalPath = '/tradingpro-tradingpro-staging-auth/';
  const label = 'Chart feed';
  const feedCookie = '__Host-tradingpro_owner_feed';

  function saveFeed(feed) {
    document.cookie = feedCookie + '=' + feed + '; Max-Age=31536000; Path=/; Secure; SameSite=Lax';
  }
  const css = document.createElement('style');
  css.textContent = `
    .owner-feed-choice {display:inline-flex;align-items:center;gap:5px;flex:none;font-size:11px;color:inherit}
    .owner-feed-choice select {min-height:26px;max-width:145px;padding:2px 5px;color:inherit;background:var(--panel,#192431);border:1px solid var(--line,#465b73);border-radius:5px;font:inherit}
    #authGate .owner-feed-choice select {background:#192431;color:#ebf3fa}
    .owner-feed-choice option {background:var(--panel,#192431);color:var(--text,#ebf3fa)}
    .owner-feed-choice--mobile {display:none}
    body[data-tradingview-chart] :is(label[for="gold-chart-source"],#gold-chart-source) {display:none}
    @media(max-width:700px) {
      .owner-feed-choice--desktop {display:none}
      .owner-feed-choice--mobile {display:inline-flex}
      .owner-feed-choice span {display:none}
    }
  `;
  document.head.append(css);

  function insert(container, compact = '') {
    if (!container) return;
    const field = document.createElement('label');
    field.className = 'owner-feed-choice' + compact;
    const caption = document.createElement('span');
    caption.textContent = label;
    const select = document.createElement('select');
    select.setAttribute('aria-label', label);
    select.add(new Option('Exness Bid/Ask', 'exness'));
    select.add(new Option('TradingView', 'tradingview'));
    select.value = markets ? 'tradingview' : 'exness';
    select.addEventListener('change', () => {
      saveFeed(select.value);
      location.assign(select.value === 'tradingview' ? '/markets' : terminalPath + '?guest=1');
    });
    field.append(caption, select);
    if (container.classList.contains('mobile-header')) {
      container.insertBefore(field, container.querySelector('.mobile-menu'));
    } else {
      container.prepend(field);
    }
  }

  if (markets) insert(document.querySelector('.owner-account'));
  else {
    for (const button of document.querySelectorAll('#navGuestBtn, #authGuestBtn')) {
      button.addEventListener('click', () => saveFeed('exness'));
    }
    insert(document.querySelector('#authGate .tp-nav-right'));
    insert(document.querySelector('.sub-toolbar .tf-bar'), ' owner-feed-choice--desktop');
    insert(document.querySelector('.mobile-header'), ' owner-feed-choice--mobile');
  }
})();
