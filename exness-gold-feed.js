const endpoint = 'wss://tradingpro-exness-feed.sikanderwahla38.workers.dev/browser-ticks';

export function openExnessGoldFeed(token, onQuote, onState) {
  let socket;
  let timer;
  let retries = 0;
  let stopped = false;
  let lastTime = -Infinity;

  function connect() {
    socket = new WebSocket(endpoint);
    const current = socket;
    onState('Connecting to Exness…');
    current.addEventListener('open', () => {
      if (!stopped && current === socket) current.send(JSON.stringify({token}));
    });
    current.addEventListener('message', event => {
      if (stopped || current !== socket) return;
      let tick;
      try { tick = JSON.parse(event.data); } catch { return; }
      const { bid, ask, time } = tick ?? {};
      const age = Date.now() - time;
      if (!Number.isFinite(time) || age < -2000 || age > 30000 || time <= lastTime ||
          !Number.isFinite(bid) || !Number.isFinite(ask) || !(bid > 0 && bid <= ask)) return;
      lastTime = time;
      retries = 0;
      onState('Exness connected');
      onQuote({bid, ask, time, price:(bid + ask) / 2});
    });
    current.addEventListener('close', event => {
      if (stopped || current !== socket) return;
      if (event.code === 1008) { onState('Feed token rejected.'); return; }
      if (event.code === 4400 && /^Check EXN_[A-Z_]+(?: format)?$/.test(event.reason)) {
        onState(event.reason + ' in Cloudflare Worker settings.'); return;
      }
      if (event.code === 4401) { onState('Exness rejected the signing credentials. Check that the API key ID and private signing key match.'); return; }
      if (event.code === 4403) { onState('Exness denied access. Check that the API key can read this account and access the feed.'); return; }
      if (event.code === 4429) { onState('Connection limit reached. Wait a minute before reconnecting.'); return; }
      if (event.code === 1013) { onState('Exness feed unavailable. Check Worker setup and reconnect.'); return; }
      if (retries >= 3) {
        const detail = event.code === 1011 && /^(?:Exness (?:access point discovery failed(?: HTTP \d{3})?|tick handshake (?:failed|HTTP \d{3})|stream disconnected)|TradingPRO Worker could not start the Exness stream)$/.test(event.reason)
          ? event.reason + '.'
          : 'Exness feed disconnected (WebSocket ' + event.code + ').';
        onState(detail + ' Reconnect to try again.');
        return;
      }
      onState('Exness feed disconnected. Reconnecting…');
      timer = setTimeout(connect, 4000 * 2 ** retries++);
    });
  }
  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket.close();
  };
}
