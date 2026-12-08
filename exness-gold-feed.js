const endpoint = 'wss://tradingpro-exness-feed.sikanderwahla38.workers.dev/browser-ticks';

async function marketData(token, path, params, signal) {
  if (!token) throw Error('Open Exness feed to connect.');
  const url = new URL(path, endpoint.replace('wss:', 'https:'));
  url.search = new URLSearchParams(params);
  const timeout = AbortSignal.timeout(15000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(url, {headers:{Authorization:'Bearer ' + token}, redirect:'error', signal:requestSignal});
  if (!response.ok) {
    if (response.status === 429) throw Error('History limit reached. Retry in one minute.');
    if (response.status === 401) throw Error('Open Exness feed and check the feed token.');
    const body = await response.json().catch(() => null);
    throw Error(typeof body?.error === 'string' ? body.error : 'Exness candle history unavailable.');
  }
  return response.json();
}

export async function exnessInstruments(token, signal) {
  const { instruments } = await marketData(token, '/browser-instruments', {}, signal);
  if (!Array.isArray(instruments)) throw Error('Exness returned an invalid symbol list.');
  return instruments;
}

export async function exnessCandleHistory(token, symbol, interval, before, signal) {
  const params = {instrument:symbol, interval};
  if (before != null) params.before = String(before);
  const { bars } = await marketData(token, '/browser-candles', params, signal);
  if (!Array.isArray(bars)) throw Error('Exness returned an invalid candle response.');
  return bars;
}

export function openExnessFeed(token, initialSymbols, onQuote, onState, onTokenRejected) {
  let socket;
  let timer;
  let retries = 0;
  let stopped = false;
  let symbols = new Set(initialSymbols);
  let lastTimes = new Map();
  let authenticated = false;
  let onlineListener;

  function queueReconnect(status, minDelay = 0) {
    const delay = Math.max(minDelay, 4000 * 2 ** Math.min(retries++, 4));
    onState(status + ' Reconnecting automatically…');
    timer = setTimeout(connect, delay + Math.random() * 1000);
  }

  function connect() {
    if (stopped) return;
    if (navigator.onLine === false) {
      onState('Offline. Exness will reconnect when you are back online.');
      onlineListener = () => { onlineListener = undefined; connect(); };
      window.addEventListener('online', onlineListener, {once:true});
      return;
    }
    socket = new WebSocket(endpoint);
    const current = socket;
    authenticated = false;
    let announcedConnection = false;
    function ready() {
      if (announcedConnection) return;
      announcedConnection = true;
      authenticated = true;
      current.send(JSON.stringify({instruments:[...symbols]}));
      onState('Exness connected');
    }
    onState('Connecting to Exness…');
    current.addEventListener('open', () => {
      if (!stopped && current === socket) current.send(JSON.stringify({token, instruments:[...symbols]}));
    });
    current.addEventListener('message', event => {
      if (stopped || current !== socket) return;
      let tick;
      try { tick = JSON.parse(event.data); } catch { return; }
      if (tick?.type === 'ready') { retries = 0; ready(); return; }
      const { symbol = 'XAUUSD', bid, ask, time } = tick ?? {};
      const age = Date.now() - time;
      if (!symbols.has(symbol) || !Number.isFinite(time) || age < -2000 || age > 30000 || time <= (lastTimes.get(symbol) ?? -Infinity) ||
          !Number.isFinite(bid) || !Number.isFinite(ask) || !(bid > 0 && bid <= ask)) return;
      lastTimes.set(symbol, time);
      retries = 0;
      ready();
      onQuote(symbol, {bid, ask, time, price:(bid + ask) / 2});
    });
    current.addEventListener('close', event => {
      if (stopped || current !== socket) return;
      if (event.code === 1008 && event.reason === 'Invalid feed token') {
        onTokenRejected();
        onState('Feed token rejected. Enter the current feed token.');
        return;
      }
      if (event.code === 4400 && /^Check EXN_[A-Z_]+(?: format)?$/.test(event.reason)) {
        onState(event.reason + ' in Cloudflare Worker settings.'); return;
      }
      if (event.code === 4401) { onState('Exness rejected the signing credentials. Check that the API key ID and private signing key match.'); return; }
      if (event.code === 4403) { onState('Exness denied access. Check that the API key can read this account and access the feed.'); return; }
      if (event.code === 4429) { queueReconnect('Connection limit reached.', 65000); return; }
      if (event.code === 1013) { queueReconnect('Exness feed temporarily unavailable.', 65000); return; }
      const detail = event.code === 1011 && /^(?:Exness (?:access point discovery failed(?: HTTP \d{3})?|tick handshake (?:failed|HTTP \d{3})|stream disconnected)|TradingPRO Worker could not start the Exness stream)$/.test(event.reason)
        ? event.reason + '.'
        : 'Exness feed disconnected (WebSocket ' + event.code + ').';
      queueReconnect(detail);
    });
  }
  connect();
  return {
    setSymbols(nextSymbols) {
      const next = new Set(nextSymbols);
      if (next.size === symbols.size && [...next].every(symbol => symbols.has(symbol))) return;
      for (const symbol of lastTimes.keys()) if (!next.has(symbol)) lastTimes.delete(symbol);
      symbols = next;
      if (authenticated && socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({instruments:[...symbols]}));
      }
    },
    close() {
      stopped = true;
      clearTimeout(timer);
      if (onlineListener) window.removeEventListener('online', onlineListener);
      socket?.close();
    },
  };
}
