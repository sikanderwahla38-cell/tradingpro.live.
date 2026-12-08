import { saveChartSnapshot } from './chart-snapshot.js?v=bc14b252ae32';
import { intervals, goldIntervals, palette, candleStyle, indicativeHistory, mountReplay } from './chart-display.js?v=d937d1488c2c';
import { openExnessGoldFeed, goldCandleHistory } from './exness-gold-feed.js?v=7cf7878a2bfc';
import { feedRequest, feedCode } from './tradingpro-feed.js?v=23478c0e4b98';
import { closePosition, executionPrice, exitPrice, openPosition, profit, requiredMargin, restoreAccount, settleQuote, validateExits } from './paper-account.js?v=eeeffebc50ed';
const host = document.querySelector('#chart');
let demoChart = null;
let showTradePlan = true;

function usesExnessChart() {
  return feedCode(prefs.symbol) === 'XAUUSD' && exnessRequested() && load('owner-gold-chart-source', 'tradingview') === 'exness';
}
function usesLocalChart() {
  return prefs.symbol.startsWith('BIQUOTE:') || usesExnessChart();
}

function showMarket() {
  const feedOnly = usesLocalChart();
  const card = $('trade-plan-card');
  card.hidden = true;
  closeOrderChart();
  document.documentElement.dataset.theme = prefs.theme;
  $('chart-tools').hidden = !prefs.topToolbar || (!feedOnly && prefs.fullToolbar);
  $('toolbar-style').value = prefs.style;
  for (const button of document.querySelectorAll('[data-chart-style]')) {
    button.setAttribute('aria-pressed',String(button.dataset.chartStyle === prefs.style));
  }
  $('active-symbol').textContent = feedCode(prefs.symbol);
  syncTimeframe();
  paintWatermark();
  if (feedOnly) {
    host.replaceChildren();
    void enableOrderChart();
    return;
  }
  const container = document.createElement('div');
  container.className = 'tradingview-widget-container';
  const widget = document.createElement('div');
  widget.className = 'tradingview-widget-container__widget';
  const credit = document.createElement('div');
  credit.className = 'tradingview-widget-copyright';
  const link = document.createElement('a');
  link.href = 'https://www.tradingview.com/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Charts by TradingView';
  credit.append(link);
  const script = document.createElement('script');
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
  script.async = true;
  script.textContent = JSON.stringify({
    autosize: true, width: '100%', height: '100%', symbol: prefs.symbol, interval: prefs.interval, timezone: prefs.timezone,
    theme: prefs.theme, style: prefs.style, locale: 'en', allow_symbol_change: false,
    backgroundColor:palette(prefs).background, gridColor:palette(prefs).grid,
    studies:[...(prefs.sma ? ['STD;SMA'] : []), ...(prefs.ema ? ['STD;EMA'] : [])],
    studies_overrides:{'moving average.length':20,'moving average exponential.length':50},
    overrides:Object.fromEntries(Object.entries(candleStyle(prefs)).map(([key,value]) => ['mainSeriesProperties.candleStyle.' + key,value])),
    hide_side_toolbar: !prefs.drawings, withdateranges: prefs.dateRanges,
    hide_top_toolbar: !prefs.topToolbar || !prefs.fullToolbar, hide_volume: !prefs.volume, hide_legend: !prefs.legend,
  });
  container.append(widget, credit, script);
  host.replaceChildren(container);

}


const $ = id => document.getElementById(id);
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
const prefs = { symbol:'OANDA:XAUUSD', theme:'light', upColor:'#00aeb9', downColor:'', watermark:true, watermarkText:'', sma:false, ema:false, interval:'15', drawings:true, timezone:'Etc/UTC', style:'1', topToolbar:true, dateRanges:true, volume:true, legend:true, ...load('tv-owner-settings', {}) };
const marketNames = {
  'OANDA:XAUUSD': 'Gold Spot / U.S. Dollar', 'COINBASE:BTCUSD': 'Bitcoin vs US Dollar',
  'COINBASE:ETHUSD': 'Ethereum vs US Dollar', 'FX:EURUSD': 'Euro vs US Dollar',
  'FX:GBPUSD': 'British Pound vs US Dollar', 'FX:USDJPY': 'US Dollar vs Japanese Yen',
  'TVC:USOIL': 'WTI Crude Oil', 'TVC:DJI': 'Dow Jones Industrial Average',
  'NASDAQ:NDX': 'Nasdaq 100 Index', 'TVC:US10Y': 'US 10-Year Treasury Yield'
};
let watchlist = load('tv-owner-watch', Object.keys(marketNames));
const panels = [...document.querySelectorAll('[data-panel]')];

function showPanel(name) {
  $('watch').hidden = name !== 'watch';
  $('panel').hidden = name !== 'watch';
  document.querySelector('[data-panel="watch"]').setAttribute('aria-expanded', String(name === 'watch'));
  $('current-market').setAttribute('aria-expanded', String(name === 'watch'));
  if (name === 'watch') void refreshWatchlist();
}
function togglePaper() {
  $('paper').hidden = !$('paper').hidden;
  for (const button of [$('trade-dock-toggle'), document.querySelector('[data-panel="paper"]')]) {
    button.setAttribute('aria-expanded', String(!$('paper').hidden));
  }
}
for (const button of panels) button.addEventListener('click', () => {
  if (button.dataset.panel === 'paper') togglePaper();
  else showPanel($('watch').hidden ? 'watch' : '');
});
$('trade-dock-toggle').addEventListener('click', togglePaper);
$('close-panel').addEventListener('click', () => {
  showPanel('');
  document.querySelector('[data-panel="watch"]').focus();
});
$('current-market').onclick = () => showPanel($('watch').hidden ? 'watch' : '');
$('add-symbol').onclick = () => { showPanel('watch'); $('ticker').focus(); };
showPanel('');

function applySettings() {
  localStorage.setItem('tv-owner-settings', JSON.stringify(prefs));
  showMarket();
  selectPaperSymbol();
}
const chartFields = ['theme', 'interval', 'timezone', 'style', 'drawings', 'topToolbar', 'dateRanges', 'volume', 'legend', 'upColor', 'downColor', 'watermark', 'watermarkText', 'fullToolbar'];
const orderControls = $('orderControls');
const settingsDialog = $('settings');
const settingsTabs = document.querySelectorAll('[data-settings-tab]');
const settingsPages = document.querySelectorAll('[data-settings-page]');
function selectSettingsPage(name) {
  for (const tab of settingsTabs) tab.setAttribute('aria-pressed', String(tab.dataset.settingsTab === name));
  for (const page of settingsPages) {
    page.hidden = page.dataset.settingsPage !== name;
    for (const input of page.querySelectorAll('input, select')) input.disabled = page.hidden;
  }
}
for (const tab of settingsTabs) tab.addEventListener('click', () => selectSettingsPage(tab.dataset.settingsTab));
function syncOrderControls() {
  $('quick-orders').hidden = !load('owner-show-order-controls', true);
}
syncOrderControls();
$('open-chart-settings').addEventListener('click', () => {
  for (const id of chartFields) {
    const field = $(id);
    if (field.type === 'checkbox') field.checked = prefs[id];
    else field.value = id === 'downColor' ? palette(prefs).downColor : prefs[id];
  }
  $('downColor').dataset.edited = 'false';
  orderControls.checked = load('owner-show-order-controls', true);
  defaultSize.value = String(load('owner-paper-default-lots', 0.01));
  $('full-tools-option').hidden = usesLocalChart();
  const isGold = usesExnessChart();
  for (const option of $('interval').options) option.disabled = isGold && !goldIntervals.includes(intervals[option.value]);
  $('interval').value = Object.keys(intervals).find(key => intervals[key] === chartTimeframe.value) || prefs.interval;
  selectSettingsPage('symbol');
  settingsDialog.showModal();
});
$('chart-settings').addEventListener('submit', event => {
  if (event.submitter?.value !== 'apply') return;
  if (!Number.isFinite(defaultSize.valueAsNumber) || defaultSize.valueAsNumber < 0.000001 || defaultSize.valueAsNumber > 100) {
    event.preventDefault();
    selectSettingsPage('trading');
    defaultSize.reportValidity();
    return;
  }
  for (const id of chartFields) {
    const field = $(id);
    if (id === 'downColor' && field.dataset.edited !== 'true' && !prefs.downColor) continue;
    prefs[id] = field.type === 'checkbox' ? field.checked : field.value;
  }
  localStorage.setItem('owner-show-order-controls', JSON.stringify(orderControls.checked));
  localStorage.setItem('owner-paper-default-lots', JSON.stringify(defaultSize.valueAsNumber));
  if (usesLocalChart()) localStorage.setItem('owner-chart-timeframe', JSON.stringify(intervals[prefs.interval]));
  orderSize.value = defaultSize.value;
  syncOrderControls();
  applySettings();
});

$('chart-camera').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    if (usesLocalChart() && !demoChart) throw Error('Wait for the chart to load.');
    await saveChartSnapshot(host.parentElement, demoChart, feedCode(prefs.symbol), chartTimeframe.value);
  } catch (error) {
    if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') message(error.message);
  } finally { button.disabled = false; }
};
function changeChartStyle(value) {
  if (value === prefs.style) return;
  prefs.style = value;
  applySettings();
}
for (const button of document.querySelectorAll('[data-chart-style]')) {
  button.onclick = () => changeChartStyle(button.dataset.chartStyle);
}
$('toolbar-style').onchange = event => changeChartStyle(event.target.value);

$('downColor').oninput = () => { $('downColor').dataset.edited = 'true'; };
$('open-indicators').onclick = () => {
  $('study-sma').checked = prefs.sma;
  $('study-ema').checked = prefs.ema;
  $('indicators').showModal();
};
$('indicators').querySelector('form').onsubmit = event => {
  if (event.submitter?.value !== 'apply') return;
  prefs.sma = $('study-sma').checked;
  prefs.ema = $('study-ema').checked;
  applySettings();
};
$('open-replay').onclick = () => {
  const dialog = $('replay'), symbol = feedCode(prefs.symbol), interval = chartTimeframe.value;
  const exness = usesExnessChart();
  dialog.showModal();
  mountReplay(dialog, prefs, symbol, interval, signal => exness
    ? goldCandleHistory(activeExnessToken || savedExnessToken(),interval,null,signal)
    : indicativeHistory(symbol,interval,signal), exness ? 'Exness Bid' : 'TradingPRO indicative history');
};
function paintWatermark() {
  const mark = $('chart-watermark');
  mark.hidden = !prefs.watermark;
  mark.querySelector('strong').textContent = chartTimeframe.value;
  mark.querySelector('span').textContent = prefs.watermarkText.trim() || marketNames[prefs.symbol] || feedCode(prefs.symbol);
}

const paperTabs = document.querySelectorAll('[data-paper-tab]');
function selectPaperView(view) {
  for (const tab of paperTabs) tab.setAttribute('aria-pressed', String(tab.dataset.paperTab === view));
  $('paper-positions').hidden = view !== 'positions';
  $('paper-history').hidden = view !== 'history';
}
for (const tab of paperTabs) tab.addEventListener('click', () => selectPaperView(tab.dataset.paperTab));
selectPaperView('positions');

function renderWatchlist() {
  localStorage.setItem('tv-owner-watch', JSON.stringify(watchlist));
  $('watch-items').replaceChildren(...watchlist.map(symbol => {
    const row = document.createElement('li');
    const select = document.createElement('button');
    select.className = 'wl-symbol';
    const name = document.createElement('strong');
    name.textContent = symbol.split(':').at(-1);
    const description = document.createElement('small');
    description.textContent = marketNames[symbol] || symbol;
    select.append(name, description);
    select.setAttribute('aria-pressed', String(prefs.symbol === symbol));
    select.onclick = () => {
      if (prefs.symbol !== symbol) { prefs.symbol = symbol; applySettings(); renderWatchlist(); }
      if (matchMedia('(max-width: 700px)').matches) showPanel('');
    };
    const remove = document.createElement('button');
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove ' + symbol);
    remove.onclick = () => { watchlist = watchlist.filter(item => item !== symbol); renderWatchlist(); };
    const cells = ['last', 'change', 'percent'].map(key => {
      const cell = document.createElement('span');
      cell.dataset.quote = key;
      cell.textContent = '—';
      return cell;
    });
    row.dataset.market = symbol;
    row.append(select, ...cells, remove);
    return row;
  }));
  document.dispatchEvent(new Event('owner-watchlist-rendered'));
}
$('watch-form').addEventListener('submit', event => {
  event.preventDefault();
  const field = $('ticker');
  const input = field.value.trim().toUpperCase();
  const code = input.replace('/','');
  const value = input.includes(':') ? input
    : [...watchlist,...Object.keys(marketNames)].find(symbol => feedCode(symbol) === code) || 'BIQUOTE:' + code;
  if (!/^[A-Z0-9._-]+:[A-Z0-9._!/-]+$/.test(value)) {
    field.setCustomValidity('Enter a symbol, for example XAUUSD.');
    field.reportValidity();
    return;
  }
  const exists = watchlist.includes(value);
  if (!exists) watchlist.push(value);
  $('watch-status').textContent = feedCode(value) + (exists ? ' is already in your watchlist.' : ' added to watchlist.');
  field.value = '';
  renderWatchlist();
  void refreshWatchlist();
});
$('ticker').addEventListener('input', event => event.target.setCustomValidity(''));
renderWatchlist();

let paperSymbol = feedCode(prefs.symbol);
let demoKey = paperKey(paperSymbol);
let quote = null;
let selectedPosition = null;
let chartRequest = 0;
let chartTarget = null;
let editing = null;
let orderSide = 'buy';
let orderMode = 'market';
let submittingOrder = false;
let polling = false;
let pollAgain = false;
const goldFeedSetting = 'owner-use-exness-gold-feed';
const goldFeedTokenKey = 'owner-exness-feed-token';
const goldSymbol = 'XAUUSD';
const exnessRequested = () => load(goldFeedSetting, false) === true;
let stopExness;
let activeExnessToken;
let closeFeedOnQuote = false;
let lastExnessTime = -Infinity;

const orderSize = $('size');
const defaultSize = $('default-size');
const priceFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const priceText = value => value == null ? '—' : priceFormat.format(value);
const signedMoney = value => (value >= 0 ? '+' : '') + money.format(value);
const message = text => { $('message').textContent = text; };

function paperKey(symbol) {
  return symbol === 'BTCUSD' ? 'owner-btc-paper-v1' : 'owner-paper-v1:' + symbol;
}
function contractSize(symbol) {
  if (symbol === 'XAUUSD') return 100;
  if (/^(EUR|GBP|AUD|NZD)USD$/.test(symbol)) return 100000;
  return 1;
}
function fresh(value = quote) {
  return !!value && Date.now() - value.time < 30000;
}
function getAccount(key = demoKey) {
  return restoreAccount(load(key, null));
}
function savePaper(account, key) {
  localStorage.setItem(key, JSON.stringify(account));
}
function withPaperAccount(key, action) {
  return navigator.locks ? navigator.locks.request(key, action) : action();
}
function actionButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = action;
  return button;
}
function selectPaperSymbol() {
  const next = feedCode(prefs.symbol);
  if (next === paperSymbol) return;
  paperSymbol = next;
  demoKey = paperKey(next);
  selectedPosition = null;
  quote = null;
  message('');
  repaint();
  void pollQuotes();
}
const watchQuotes = new Map();
let refreshingWatch = false;
let previousGoldClose;
async function refreshWatchlist() {
  if ($('watch').hidden || refreshingWatch) return;
  refreshingWatch = true;
  const symbols = [...new Set(watchlist.map(feedCode))];
  try {
    async function fetchNext() {
      while (symbols.length && !$('watch').hidden) {
        const symbol = symbols.shift();
        try {
          if (symbol === goldSymbol && exnessRequested()) {
            const token = activeExnessToken || savedExnessToken();
            const day = new Date().toISOString().slice(0,10);
            if (token && previousGoldClose?.day !== day) {
              const bars = await goldCandleHistory(token,'1d',null,AbortSignal.timeout(7000));
              if (bars.length > 1) previousGoldClose = {day,price:bars.at(-2).close};
            }
            continue;
          }
          const data = await feedRequest(encodeURIComponent(symbol),AbortSignal.timeout(5000));
          const last = Number(data.mid), percent = data.dayDiffPercent;
          if (Number.isFinite(last) && last > 0) watchQuotes.set(symbol,{last,percent});
        } catch { /* Unavailable quotes keep their last reported value. */ }
      }
    }
    await Promise.all([fetchNext(),fetchNext(),fetchNext()]);
  } finally { refreshingWatch = false; repaintWatchlistQuote(); }
}
let goldWatchBid;
function repaintWatchlistQuote() {
  if ($('watch').hidden) return;
  for (const row of $('watch-items').children) {
    const symbol = feedCode(row.dataset.market);
    const fromGold = symbol === goldSymbol && exnessRequested();
    const data = watchQuotes.get(symbol);
    const last = fromGold ? goldWatchBid : symbol === paperSymbol && fresh() ? quote.price : data?.last;
    const percent = fromGold ? (last && previousGoldClose ? (last/previousGoldClose.price-1)*100 : null) : data?.percent;
    const change = Number.isFinite(percent) && Number.isFinite(last) && percent > -100 ? last-last/(1+percent/100) : null;
    row.querySelector('[data-quote="last"]').textContent = priceText(last);
    for (const [key,value] of [['change',change],['percent',percent]]) {
      const cell = row.querySelector('[data-quote="'+key+'"]');
      cell.textContent = Number.isFinite(value) ? (value>0 ? '+' : '') + value.toFixed(2) + (key==='percent' ? '%' : '') : '—';
      cell.dataset.sign = value > 0 ? 'up' : value < 0 ? 'down' : '';
    }
  }
}
document.addEventListener('owner-watchlist-rendered', repaintWatchlistQuote);

function repaint() {
  repaintWatchlistQuote();
  const account = getAccount();
  const current = fresh();
  const totalPnl = current ? account.positions.reduce((sum, position) => sum + profit(position, exitPrice(position, quote)), 0) : 0;
  const reserved = account.positions.reduce((sum, position) => sum + position.margin, 0);
  for (const side of ['buy', 'sell']) {
    const price = current ? priceText(executionPrice(side, quote)) : '—';
    $(side + '-price').textContent = price;
    $('header-' + side + '-price').textContent = price;
    document.querySelector('[data-order="' + side + '"]').disabled = !current;
  }
  $('cash').textContent = money.format(account.cash);
  const balance = account.cash + reserved;
  const hasMark = current || !account.positions.length;
  $('header-cash').textContent = money.format(balance);
  $('header-pnl').textContent = hasMark ? signedMoney(totalPnl) : '—';
  $('header-pnl').dataset.sign = !hasMark ? '' : totalPnl < 0 ? 'down' : totalPnl > 0 ? 'up' : '';
  $('position-count').textContent = '(' + account.positions.length + ')';
  $('fill-count').textContent = '(' + account.history.length + ')';
  $('paper-symbol').textContent = paperSymbol;
  $('equity').textContent = current || !account.positions.length ? money.format(account.cash + reserved + totalPnl) : '—';
  $('pnl').textContent = money.format(account.realized);
  const exnessGold = paperSymbol === goldSymbol && exnessRequested();
  $('quote').textContent = exnessGold
    ? current ? 'Exness Bid/Ask · demo fills' : 'Waiting for a fresh Exness quote…'
    : current ? 'Indicative feed · demo fills' : 'Waiting for a fresh quote…';
  $('exness-feed-open').textContent = exnessGold && current ? 'Exness live' : 'Exness feed';
  if (!account.positions.some(position => position.id === selectedPosition)) {
    selectedPosition = account.positions.at(-1)?.id ?? null;
  }
  const focusedList = document.activeElement?.closest('#open-positions, #pending-orders');
  if (!focusedList) repaintLists(account, current);
  const position = account.positions.find(item => item.id === selectedPosition);
  if (demoChart?.symbol === paperSymbol) {
    const draft = editing && editing.key === demoKey && editing.id === position?.id ? editing.draft : null;
    const details = position && { ...position, ...draft, pnl: current ? profit(position, exitPrice(position, quote)) : null };
    if (current) demoChart.update(quote);
    demoChart.renderPlan(showTradePlan ? details : null);
  }
  paintPlanCard(position, current);
  $('demo-chart-toggle').setAttribute('aria-pressed', String(showTradePlan && !!position));
  if ($('order-ticket').open) repaintTicket();
}

function repaintLists(account, current) {
  $('empty-positions').hidden = account.positions.length > 0;
  $('empty-pending').hidden = account.pending.length > 0;
  $('empty-fills').hidden = account.history.length > 0;
  $('open-positions').replaceChildren(...account.positions.map(position => {
    const row = document.createElement('li');
    const details = document.createElement('span');
    const lots = position.lots ?? position.quantity / contractSize(paperSymbol);
    details.textContent = position.side.toUpperCase() + ' ' + priceText(lots) + ' lots @ ' + priceText(position.entry)
      + ' · TP ' + priceText(position.take) + ' · SL ' + priceText(position.stop)
      + (current ? ' · P&L ' + signedMoney(profit(position, exitPrice(position, quote))) : '');
    row.append(details, actionButton('Show on chart', () => {
      revealTradePlan(position.id);
      repaint();
    }), actionButton('Edit TP/SL', () => openExitEditor(position.id)), actionButton('Close demo trade', async () => {
      const key = demoKey;
      try {
        await withPaperAccount(key, () => {
          if (key !== demoKey || !fresh()) throw Error('Wait for a fresh quote to close this position.');
          const latest = getAccount(key);
          const target = latest.positions.find(item => item.id === position.id);
          if (!target) throw Error('This position is already closed.');
          closePosition(latest, target, quote, 'Manual close');
          savePaper(latest, key);
        });
        $('trade-dock-toggle').focus();
        message('Demo position closed.');
      } catch (error) { message(error.message); }
      repaint();
    }));
    return row;
  }));
  $('pending-orders').replaceChildren(...account.pending.map(order => {
    const row = document.createElement('li');
    row.append(order.side.toUpperCase() + ' ' + order.type + ' @ ' + priceText(order.trigger), actionButton('Cancel', async () => {
      const key = demoKey;
      await withPaperAccount(key, () => {
        const latest = getAccount(key);
        latest.pending = latest.pending.filter(item => item.id !== order.id);
        savePaper(latest, key);
      });
      $('trade-dock-toggle').focus();
      message('Pending order canceled.');
      repaint();
    }));
    return row;
  }));
  $('fills').replaceChildren(...account.history.map(fill => {
    const item = document.createElement('li');
    item.textContent = new Date(fill.time).toLocaleString() + ' · ' + fill.side.toUpperCase() + ' ' + priceText(fill.quantity)
      + ' units @ ' + priceText(fill.price) + (fill.reason ? ' · ' + fill.reason : '')
      + (Number.isFinite(fill.pnl) ? ' · ' + signedMoney(fill.pnl) : '');
    return item;
  }));
}

async function getQuote(symbol) {
  const data = await feedRequest(encodeURIComponent(symbol) + '?allowStale=false', AbortSignal.timeout(4500));
  const time = Math.min(Date.parse(data.timestamp ?? data.lastQuoteAt), Date.now());
  const price = Number(data.mid);
  const bid = Number(data.bid);
  const ask = Number(data.ask);
  if (data.stale || data.marketState !== 'open' || !(bid > 0 && bid <= price && price <= ask) || !Number.isFinite(ask) || !Number.isFinite(time)) return null;
  return { time, price, bid, ask };
}

function monitoredSymbols() {
  const symbols = new Set([paperSymbol]);
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== paperKey('BTCUSD') && !key?.startsWith('owner-paper-v1:')) continue;
    const account = getAccount(key);
    if (account.positions.some(item => item.take || item.stop) || account.pending.length) {
      symbols.add(key === paperKey('BTCUSD') ? 'BTCUSD' : key.slice('owner-paper-v1:'.length));
    }
  }
  return symbols;
}

async function applyMarketQuote(symbol, next, source) {
  const key = paperKey(symbol);
  await withPaperAccount(key, () => {
    const expected = symbol === goldSymbol && exnessRequested() ? 'exness' : 'indicative';
    if (source !== expected) return;
    if (source === 'exness' && next) {
      if (next.time <= lastExnessTime || !fresh(next)) return;
      lastExnessTime = next.time;
      goldWatchBid = next.bid;
    }
    if (symbol === paperSymbol) quote = next;
    if (!fresh(next)) return;
    const account = getAccount(key);
    const settled = settleQuote(account, next, Date.now());
    if (settled.closed.length || settled.opened.length || settled.rejected.length) savePaper(account, key);
    if (symbol !== paperSymbol) return;
    if (settled.opened.length) revealTradePlan(settled.opened.at(-1).id);
    if (settled.closed.length) message('Demo trade closed · ' + settled.closed.join(', '));
    else if (settled.opened.length) message('Pending demo order filled.');
    else if (settled.rejected.length) message('Demo order rejected. ' + settled.rejected[0]);
  });
}

async function pollQuotes() {
  if (polling) { pollAgain = true; return; }
  polling = true;
  try {
    await Promise.allSettled([...monitoredSymbols()].map(async symbol => {
      if (symbol === goldSymbol && exnessRequested()) return;
      const next = await getQuote(symbol).catch(() => null);
      await applyMarketQuote(symbol, next, 'indicative');
    }));
  } finally {
    polling = false;
    repaint();
    if (pollAgain) { pollAgain = false; void pollQuotes(); }
  }
}

async function setGoldFeed(enabled) {
  const key = paperKey(goldSymbol);
  await withPaperAccount(key, () => {
    if (exnessRequested() === enabled) return;
    const account = getAccount(key);
    if (account.positions.length || account.pending.length) throw Error('Close or cancel open gold demo orders before switching feeds.');
    localStorage.setItem(goldFeedSetting, JSON.stringify(enabled));
    if (paperSymbol === goldSymbol) quote = null;
  });
}
function resetExnessConnection() {
  stopExness?.();
  stopExness = undefined;
  activeExnessToken = undefined;
  lastExnessTime = -Infinity;
  if (paperSymbol === goldSymbol) quote = null;
}
function setExnessState(status) {
  $('exness-feed-state').textContent = status;
  if (!status.startsWith('Exness connected') && paperSymbol === goldSymbol && exnessRequested()) {
    quote = null;
    repaint();
  }
}
function savedExnessToken() {
  const token = load(goldFeedTokenKey, '');
  return typeof token === 'string' && token.length >= 6 && token.length <= 256 ? token : '';
}
function forgetExnessToken() {
  try { localStorage.removeItem(goldFeedTokenKey); } catch {}
}
function startExnessConnection(token) {
  let connectedBefore = false;
  resetExnessConnection();
  activeExnessToken = token;
  let rememberToken = true;
  stopExness = openExnessGoldFeed(token, next => {
    if (rememberToken && savedExnessToken() !== token) {
      rememberToken = false;
      try { localStorage.setItem(goldFeedTokenKey, JSON.stringify(token)); }
      catch { setExnessState('Exness connected. This browser could not save the feed token.'); }
    }
    void applyMarketQuote(goldSymbol, next, 'exness').then(repaint);
  }, status => {
    setExnessState(status);
    if (status === 'Exness connected') {
      if (closeFeedOnQuote && $('exness-feed-dialog').open) $('exness-feed-dialog').close();
      if (connectedBefore && usesExnessChart()) demoChart?.reloadHistory();
      connectedBefore = true;
    }
  }, () => {
    if (savedExnessToken() === token) forgetExnessToken();
    activeExnessToken = undefined;
  });
}
$('exness-feed-open').addEventListener('click', () => {
  $('gold-chart-source').value = load('owner-gold-chart-source', 'exness');
  $('exness-feed-dialog').showModal();
});
$('exness-feed-form').addEventListener('submit', async event => {
  event.preventDefault();
  const token = $('exness-feed-token').value.trim() || savedExnessToken();
  $('exness-feed-token').value = '';
  if (token.length < 6) { setExnessState('Enter at least 6 characters.'); return; }
  event.submitter.disabled = true;
  try {
    const wasExness = usesExnessChart();
    await setGoldFeed(true);
    localStorage.setItem('owner-gold-chart-source', JSON.stringify($('gold-chart-source').value));
    if (token !== activeExnessToken || !stopExness || !Number.isFinite(lastExnessTime) || Date.now() - lastExnessTime >= 30000) {
      closeFeedOnQuote = true;
      startExnessConnection(token);
    } else {
      $('exness-feed-dialog').close();
    }
    if (wasExness !== usesExnessChart()) showMarket();
    else if (usesExnessChart()) demoChart?.reloadHistory();
    repaint();
  } catch (error) { setExnessState(error.message); }
  finally { event.submitter.disabled = false; }
});
$('exness-use-indicative').addEventListener('click', async () => {
  try {
    const wasExness = usesExnessChart();
    await setGoldFeed(false);
    forgetExnessToken();
    resetExnessConnection();
    if (wasExness) showMarket();
    setExnessState('Using the indicative feed.');
    repaint();
    void pollQuotes();
  } catch (error) { setExnessState(error.message); }
});
$('exness-feed-dialog').addEventListener('close', () => {
  closeFeedOnQuote = false;
  $('exness-feed-token').value = '';
});

async function loadFeedSymbols() {
  try {
    const data = await feedRequest('symbols', AbortSignal.timeout(12000));
    const names = new Map(data.filter(item => item.hasData && item.isActive).map(item => [item.name, item.description]));
    $('feed-symbols').replaceChildren(...[...names].sort().map(([name, description]) => new Option(description || name, name)));
  } catch (error) { console.warn('TradingPRO symbol search unavailable', error); }
}

function repaintTicket() {
  for (const button of document.querySelectorAll('[data-ticket-side]')) {
    button.setAttribute('aria-pressed', String(button.dataset.ticketSide === orderSide));
  }
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === orderMode));
  }
  const pending = orderMode === 'pending';
  $('order-type-row').hidden = $('trigger-row').hidden = !pending;
  $('trigger-price').required = pending;
  const lots = orderSize.valueAsNumber;
  const price = pending ? $('trigger-price').valueAsNumber : fresh() ? executionPrice(orderSide, quote) : NaN;
  const contract = contractSize(paperSymbol);
  $('contract-size').textContent = 'Lots · 1 lot = ' + contract.toLocaleString('en-US') + (paperSymbol === 'XAUUSD' ? ' oz' : ' units');
  const estimate = requiredMargin(price, lots * contract);
  $('margin-estimate').textContent = Number.isFinite(estimate) ? 'Estimated demo margin ' + money.format(estimate) + ' (10%)' : '';
  const confirm = $('confirm-order');
  confirm.dataset.side = orderSide;
  confirm.textContent = 'Confirm ' + (orderSide === 'buy' ? 'Buy' : 'Sell') + (lots > 0 ? ' · ' + priceText(lots) + ' lots' : '');
  confirm.disabled = submittingOrder || !fresh();
}
function openTicket(side) {
  orderSide = side;
  orderMode = 'market';
  $('order').reset();
  orderSize.value = String(load('owner-paper-default-lots', 0.01));
  $('ticket-symbol').textContent = paperSymbol;
  $('ticket-error').textContent = '';
  repaintTicket();
  $('order-ticket').showModal();
  orderSize.focus();
}
for (const button of document.querySelectorAll('[data-order]')) button.onclick = () => openTicket(button.dataset.order);
for (const button of document.querySelectorAll('[data-ticket-side]')) button.onclick = () => {
  orderSide = button.dataset.ticketSide;
  $('ticket-error').textContent = '';
  repaintTicket();
};
for (const button of document.querySelectorAll('[data-mode]')) button.onclick = () => {
  orderMode = button.dataset.mode;
  $('ticket-error').textContent = '';
  repaintTicket();
};
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => $(button.dataset.close).close();
$('order').addEventListener('input', repaintTicket);
$('order').addEventListener('submit', async event => {
  event.preventDefault();
  const key = demoKey;
  const lots = orderSize.valueAsNumber;
  const quantity = lots * contractSize(paperSymbol);
  const type = orderMode === 'market' ? 'market' : $('order-type').value;
  const trigger = $('trigger-price').valueAsNumber;
  const order = {
    id: crypto.randomUUID(), side: orderSide, type, trigger, quantity, lots,
    exits: { take: $('take-profit').valueAsNumber || null, stop: $('stop-loss').valueAsNumber || null },
  };
  const confirm = $('confirm-order');
  if (confirm.disabled) return;
  submittingOrder = true;
  confirm.disabled = true;
  try {
    const position = await withPaperAccount(key, () => {
      if (key !== demoKey || !fresh()) throw Error('Wait for a fresh quote.');
      const account = getAccount(key);
      let result;
      if (type === 'market') result = openPosition(account, order, quote);
      else {
        if (!(quantity > 0 && trigger > 0) || !Number.isFinite(quantity) || !Number.isFinite(trigger)) throw Error('Enter a valid trigger and volume.');
        const current = executionPrice(order.side, quote);
        const below = (type === 'limit') === (order.side === 'buy');
        if (below ? trigger >= current : trigger <= current) throw Error('Set the trigger ' + (below ? 'below' : 'above') + ' the current price.');
        validateExits(order.side, order.exits, trigger);
        if (requiredMargin(trigger, quantity) > account.cash) throw Error('Insufficient available demo margin.');
        account.pending.push(order);
      }
      savePaper(account, key);
      return result;
    });
    $('order-ticket').close();
    if (position) revealTradePlan(position.id);
    message(position ? 'Demo ' + order.side + ' filled at ' + priceText(position.entry) + '.' : 'Pending demo order placed.');
  } catch (error) { $('ticket-error').textContent = error.message; }
  finally { submittingOrder = false; }
  repaint();
});

function openExitEditor(id, kind, price) {
  if ($('exit-editor').open) return;
  const position = getAccount().positions.find(item => item.id === id);
  if (!position) return;
  selectedPosition = id;
  const draft = { take: position.take, stop: position.stop };
  if (kind) draft[kind] = price;
  editing = { key: demoKey, id, draft };
  $('edit-take').value = draft.take ?? '';
  $('edit-stop').value = draft.stop ?? '';
  $('exit-error').textContent = '';
  $('exit-editor').showModal();
  $(kind === 'stop' ? 'edit-stop' : 'edit-take').focus();
  repaint();
}
function updateDraft() {
  if (!editing) return;
  editing.draft = { take: $('edit-take').valueAsNumber || null, stop: $('edit-stop').valueAsNumber || null };
  repaint();
}
$('edit-exits').addEventListener('input', updateDraft);
$('exit-editor').addEventListener('close', () => { editing = null; repaint(); });
$('edit-exits').addEventListener('submit', async event => {
  event.preventDefault();
  if (!editing || event.submitter.disabled) return;
  const { key, id, draft } = editing;
  event.submitter.disabled = true;
  try {
    await withPaperAccount(key, () => {
      if (key !== demoKey || !fresh()) throw Error('Wait for a fresh quote before updating exits.');
      const account = getAccount(key);
      const position = account.positions.find(item => item.id === id);
      if (!position) throw Error('This position is already closed.');
      validateExits(position.side, draft, exitPrice(position, quote));
      Object.assign(position, draft);
      savePaper(account, key);
    });
    $('exit-editor').close();
    message('Demo take profit and stop loss updated.');
  } catch (error) { $('exit-error').textContent = error.message; }
  finally { event.submitter.disabled = false; }
});

function paintPlanCard(position, current) {
  const card = $('trade-plan-card');
  card.hidden = !showTradePlan || !position;
  if (card.hidden) return;
  const lots = position.lots ?? position.quantity / contractSize(paperSymbol);
  $('trade-plan-position').textContent = paperSymbol + ' · ' + position.side.toUpperCase() + ' ' + priceText(lots) + ' lots';
  $('trade-plan-entry').textContent = priceText(position.entry);
  $('trade-plan-take').textContent = priceText(position.take);
  $('trade-plan-stop').textContent = priceText(position.stop);
  $('trade-plan-pnl').textContent = current ? signedMoney(profit(position, exitPrice(position, quote))) : '—';
}
function revealTradePlan(positionId) {
  selectedPosition = positionId;
  showTradePlan = true;
  repaint();
}
function closeOrderChart() {
  ++chartRequest;
  chartTarget = null;
  demoChart?.close();
  demoChart = null;
}
$('trade-plan-hide').addEventListener('click', () => {
  showTradePlan = false;
  repaint();
  $('trade-dock-toggle').focus();
});
$('trade-plan-edit').addEventListener('click', () => {
  if (selectedPosition) openExitEditor(selectedPosition);
});
$('demo-chart-toggle').addEventListener('click', () => {
  if (!getAccount().positions.length) {
    message('Open a demo position to show its trade plan.');
    return;
  }
  showTradePlan = !showTradePlan;
  repaint();
});
const chartTimeframe = $('order-chart-timeframe');
function syncTimeframe() {
  const available = usesLocalChart() ? goldIntervals : Object.values(intervals);
  const saved = usesLocalChart() ? load('owner-chart-timeframe','15m') : intervals[prefs.interval];
  chartTimeframe.replaceChildren(...available.map(value => new Option(value,value)));
  chartTimeframe.value = available.includes(saved) ? saved : '15m';
  const shortcuts = ['1m','30m','1h'].filter(value => available.includes(value));
  $('quick-intervals').replaceChildren(...shortcuts.map(value => {
    const button = actionButton(value, () => {
      if (chartTimeframe.value === value) return;
      chartTimeframe.value = value;
      chartTimeframe.dispatchEvent(new Event('change'));
    });
    button.setAttribute('aria-pressed', String(value === chartTimeframe.value));
    return button;
  }));
}
chartTimeframe.addEventListener('change', () => {
  const interval = chartTimeframe.value;
  for (const button of $('quick-intervals').children) button.setAttribute('aria-pressed',String(button.textContent === interval));
  if (usesLocalChart()) {
    localStorage.setItem('owner-chart-timeframe', JSON.stringify(interval));
    paintWatermark();
    void enableOrderChart();
  } else {
    prefs.interval = Object.keys(intervals).find(key => intervals[key] === interval);
    applySettings();
  }
});
async function enableOrderChart() {
  if (!usesLocalChart()) return;
  const symbol = feedCode(prefs.symbol);
  const interval = $('order-chart-timeframe').value;
  const exness = usesExnessChart();
  const target = symbol + ' ' + interval + (exness ? ' Exness' : '');
  if (demoChart?.target === target || chartTarget === target) return;
  chartTarget = target;
  const request = ++chartRequest;
  try {
    const { openDemoChart } = await import('./demo-chart.js?v=ac2d0349d4a1');
    if (request !== chartRequest || symbol !== feedCode(prefs.symbol)) return;
    demoChart?.close();
    demoChart = null;
    const history = exness
      ? (before, signal) => goldCandleHistory(activeExnessToken || savedExnessToken(), interval, before, signal)
      : null;
    demoChart = openDemoChart(host, symbol, interval, openExitEditor, history, prefs);
    demoChart.symbol = symbol;
    demoChart.target = target;
    repaint();
  } catch {
    if (request === chartRequest) message('The chart could not load. Use Open Positions to edit exits.');
  } finally {
    if (request === chartRequest) chartTarget = null;
  }
}

for (const id of ['open-positions', 'pending-orders']) {
  $(id).addEventListener('focusout', event => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setTimeout(repaint, 0);
  });
}
window.addEventListener('storage', event => {
  if (event.key === demoKey) repaint();
  if (feedCode(prefs.symbol) === 'XAUUSD' && (event.key === 'owner-gold-chart-source' || event.key === goldFeedSetting || event.key === null)) {
    showMarket();
  }
  if (event.key !== goldFeedSetting && event.key !== goldFeedTokenKey && event.key !== null) return;
  const token = exnessRequested() ? savedExnessToken() : '';
  if (token && token === activeExnessToken) return;
  if (token) startExnessConnection(token);
  else resetExnessConnection();
  repaint();
  void pollQuotes();
});
showMarket();
const rememberedExnessToken = exnessRequested() ? savedExnessToken() : '';
if (rememberedExnessToken) startExnessConnection(rememberedExnessToken);
repaint();
void loadFeedSymbols();
setInterval(refreshWatchlist,30000);
void pollQuotes();
setInterval(pollQuotes, 5000);
