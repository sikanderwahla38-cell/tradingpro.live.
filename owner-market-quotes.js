import { openExnessFeed, exnessCandleHistory, exnessInstruments } from './exness-market-feed.js';
import { feedRequest, feedCode } from './tradingpro-feed.js?v=e336f7e';
import { closePosition, executionPrice, exitPrice, openPosition, profit, requiredMargin, restoreAccount, settleQuote, validateExits } from './paper-account.js?v=paper-history-entry-and-exit';
const host = document.querySelector('#chart');
let demoChart = null;
let showTradePlan = true;

function marketCode(symbol) {
  return symbol.startsWith('EXNESS:') ? symbol.slice('EXNESS:'.length) : feedCode(symbol);
}
function exnessCandlesSelected() {
  return !document.body.hasAttribute('data-tradingview-chart') &&
    exnessRequested() && load('owner-gold-chart-source', 'tradingview') === 'exness';
}
function usesExnessQuote(symbol) {
  return exnessRequested() && (
    exnessSymbols.has(symbol) || (!exnessSymbols.size && symbol === goldSymbol) ||
    (!exnessSymbols.size && prefs.symbol === 'EXNESS:' + symbol)
  );
}
function usesExnessChart() {
  return exnessCandlesSelected() && usesExnessQuote(marketCode(prefs.symbol));
}
function usesLocalChart() {
  return tradingViewSymbol().startsWith('BIQUOTE:') || usesExnessChart();
}
function tradingViewSymbol() {
  if (!prefs.symbol.startsWith('EXNESS:')) return prefs.symbol;
  const code = marketCode(prefs.symbol);
  return Object.keys(marketNames).find(symbol => marketCode(symbol) === code) || 'BIQUOTE:' + code;
}

const advancedWidgetModule = 'https://widgets.tradingview-widget.com/w/en/tv-advanced-chart.js';
const advancedWidgetTag = 'tv-advanced-chart';
const chartTypes = { '0':'bars', '1':'candles', '2':'line', '3':'area', '8':'heikin-ashi' };
let advancedWidgetReady;

const chartColorKey = 'tv-owner-chart-colors';
const chartColorTokens = {
  up: ['--tv-widget-positive-color'],
  down: ['--tv-widget-negative-color'],
  background: ['--tv-chart-bg-color', '--tv-chart-pane-bg-color'],
};
const isChartColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function applyChartColors() {
  const colors = load(chartColorKey, {});
  for (const [field, tokens] of Object.entries(chartColorTokens)) {
    for (const token of tokens) {
      if (isChartColor(colors[field])) host.style.setProperty(token, colors[field]);
      else host.style.removeProperty(token);
    }
  }
  const scaleColor = '--tv-widget-scales-font-color';
  const gridColor = '--tv-widget-chart-grid-color';
  if (!isChartColor(colors.background)) {
    host.style.removeProperty(scaleColor);
    host.style.removeProperty(gridColor);
    return;
  }
  const [red, green, blue] = colors.background.slice(1).match(/../g).map(pair => {
    const channel = parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const darkCanvas = 0.2126 * red + 0.7152 * green + 0.0722 * blue < 0.18;
  host.style.setProperty(scaleColor, darkCanvas ? '#f1f5f9' : '#182230');
  host.style.setProperty(gridColor, darkCanvas ? 'rgba(241, 245, 249, 0.16)' : 'rgba(24, 34, 48, 0.13)');
}

function mountTradingViewChart() {
  applyChartColors();
  const widget = document.createElement(advancedWidgetTag);
  widget.style.cssText = 'display:block;width:100%;height:100%;color-scheme:' + prefs.theme;
  widget.setAttribute('symbol', tradingViewSymbol());
  widget.setAttribute('theme', prefs.theme);
  widget.setAttribute('interval', prefs.interval === 'D' ? '1D' : prefs.interval);
  widget.setAttribute('timezone', prefs.timezone);
  widget.setAttribute('chart-type', chartTypes[prefs.style] ?? 'candles');
  widget.setAttribute('watchlist', watchlist.filter(symbol => !/^(BIQUOTE|EXNESS):/.test(symbol)).join(','));
  widget.setAttribute('studies', JSON.stringify([
    ...(prefs.sma ? [{id:'STD;SMA',overlay:true,inputs:{length:20}}] : []),
    ...(prefs.ema ? [{id:'STD;EMA',overlay:true,inputs:{length:50}}] : []),
  ]));
  widget.setAttribute('allow-symbol-change', '');
  widget.toggleAttribute('show-drawing-toolbar', prefs.drawings);
  widget.toggleAttribute('hide-top-toolbar', !prefs.topToolbar);
  widget.toggleAttribute('show-date-ranges', prefs.dateRanges);
  widget.toggleAttribute('hide-volume', !prefs.volume);
  widget.toggleAttribute('hide-legend', !prefs.legend);
  host.replaceChildren(widget);
  const chartSymbolObserver = new MutationObserver(() => {
    const symbol = widget.getAttribute('symbol');
    if (!widget.isConnected) return;
    updateSuperchartLink(widget);
    if (!symbol || symbol === tradingViewSymbol()) return;
    prefs.symbol = symbol;
    localStorage.setItem('tv-owner-settings', JSON.stringify(prefs));
    selectPaperSymbol();
  });
  chartSymbolObserver.observe(widget, {attributes:true, attributeFilter:['symbol','interval']});

  advancedWidgetReady ??= import(advancedWidgetModule).then(() => customElements.whenDefined(advancedWidgetTag));
  advancedWidgetReady.catch(() => {
    advancedWidgetReady = undefined;
    if (widget.isConnected) showLegacyTradingViewChart();
  });
}

function updateSuperchartLink(widget) {
  const chartSymbol = widget?.getAttribute('symbol') || tradingViewSymbol();
  const ticker = chartSymbol.startsWith('BIQUOTE:') ? marketCode(prefs.symbol) : chartSymbol;
  const chartInterval = usesLocalChart()
    ? ({'15m':'15','1h':'60','4h':'240','1d':'D'})[$('order-chart-timeframe').value]
    : widget?.getAttribute('interval') || prefs.interval;
  const url = new URL('https://www.tradingview.com/chart/');
  if (/^(?:[A-Z0-9._-]+:)?[A-Z0-9._!/-]+$/i.test(ticker)) url.searchParams.set('symbol', ticker);
  if (chartInterval && /^(?:[1-9]\d{0,3}|(?:[1-9]\d?)?[DWM])$/.test(chartInterval)) {
    url.searchParams.set('interval', chartInterval.replace(/^1([DWM])$/, '$1'));
  }
  $('open-replay').href = url.href;
  $('trade-replay-settings').href = url.href;
}

function setChartActions(useOwnToolbar) {
  $('owner-chart-shell').classList.toggle('has-own-actions', useOwnToolbar);
  $('open-indicators').hidden = !useOwnToolbar;
}

function showMarket() {
  $('trade-dock').dataset.theme = prefs.theme;
  const feedOnly = usesLocalChart();
  setChartActions(feedOnly || !prefs.topToolbar);
  updateSuperchartLink();
  $('chart-appearance-open').hidden = feedOnly;
  const quickOrders = $('quick-orders');
  quickOrders.classList.toggle('has-chart-toolbar', !feedOnly && prefs.topToolbar);
  quickOrders.classList.toggle('has-drawing-toolbar', !feedOnly && prefs.drawings);
  quickOrders.classList.toggle('is-local-chart', feedOnly);
  const card = $('trade-plan-card');
  card.hidden = true;
  host.after(card);
  closeOrderChart();
  $('plan-timeframe-label').hidden = !feedOnly;
  if (feedOnly) {
    host.replaceChildren();
    void enableOrderChart();
    return;
  }
  mountTradingViewChart();
  host.append(card);
}

function showLegacyTradingViewChart() {
  setChartActions(true);
  $('chart-appearance-open').hidden = true;
  const card = $('trade-plan-card');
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
    autosize: true, symbol: tradingViewSymbol(), interval: prefs.interval, timezone: prefs.timezone,
    theme: prefs.theme, style: prefs.style, locale: 'en', allow_symbol_change: true,
    watchlist: watchlist.filter(symbol => !/^(BIQUOTE|EXNESS):/.test(symbol)),
    studies: [...(prefs.sma ? ['STD;SMA'] : []), ...(prefs.ema ? ['STD;EMA'] : [])],
    studies_overrides: {'moving average.length': 20, 'moving average exponential.length': 50},
    hide_side_toolbar: !prefs.drawings, withdateranges: prefs.dateRanges,
    hide_top_toolbar: !prefs.topToolbar, hide_volume: !prefs.volume, hide_legend: !prefs.legend,
  });
  container.append(widget, credit, script);
  host.replaceChildren(container);
  host.append(card);
}


const $ = id => document.getElementById(id);
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
const prefs = { symbol:'OANDA:XAUUSD', theme:'light', interval:'15', drawings:true, timezone:'Etc/UTC', style:'1', topToolbar:true, dateRanges:true, volume:true, legend:true, ...load('tv-owner-settings', {}) };
const chartAppearance = $('chart-appearance');
$('chart-appearance-open').addEventListener('click', () => {
  const defaults = {up:'#089981', down:'#f23645', background:prefs.theme === 'dark' ? '#131722' : '#ffffff'};
  const saved = load(chartColorKey, {});
  for (const field of Object.keys(chartColorTokens)) {
    $('appearance-' + field).value = isChartColor(saved[field]) ? saved[field] : defaults[field];
  }
  chartAppearance.showModal();
});
chartAppearance.querySelector('form').addEventListener('submit', event => {
  const action = event.submitter?.value;
  if (action === 'apply') {
    const colors = Object.fromEntries(Object.keys(chartColorTokens).map(field => [field, $('appearance-' + field).value]));
    localStorage.setItem(chartColorKey, JSON.stringify(colors));
  } else if (action === 'reset') {
    localStorage.removeItem(chartColorKey);
  } else {
    return;
  }
  applyChartColors();
});

const marketNames = {
  'OANDA:XAUUSD': 'Gold Spot vs US Dollar', 'COINBASE:BTCUSD': 'Bitcoin vs US Dollar',
  'COINBASE:ETHUSD': 'Ethereum vs US Dollar', 'FX:EURUSD': 'Euro vs US Dollar',
  'FX:GBPUSD': 'British Pound vs US Dollar', 'FX:USDJPY': 'US Dollar vs Japanese Yen',
  'TVC:USOIL': 'WTI Crude Oil', 'TVC:DJI': 'Dow Jones Industrial Average',
  'NASDAQ:NDX': 'Nasdaq 100 Index', 'TVC:US10Y': 'US 10-Year Treasury Yield'
};
let watchlist = load('tv-owner-watch', Object.keys(marketNames));
const feedSymbols = new Map();
let exnessSymbols = new Set();
const panels = [...document.querySelectorAll('[data-panel]')];
const tradButton = document.querySelector('[data-panel="paper"]');

function showPanel(name) {
  $('watch').hidden = name !== 'watch';
  $('panel').hidden = name !== 'watch';
  document.querySelector('[data-panel="watch"]').setAttribute('aria-expanded', String(name === 'watch'));
}
function togglePaper() {
  const dock = $('trade-dock');
  dock.hidden = !dock.hidden;
  tradButton.setAttribute('aria-expanded', String(!dock.hidden));
  $('trade-dock-toggle').setAttribute('aria-expanded', String(!dock.hidden));
  if (dock.hidden) {
    showPanel('');
    tradButton.focus();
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
showPanel('');

function applySettings() {
  localStorage.setItem('tv-owner-settings', JSON.stringify(prefs));
  showMarket();
  selectPaperSymbol();
}
const chartFields = ['theme', 'interval', 'timezone', 'style', 'drawings', 'topToolbar', 'dateRanges', 'volume', 'legend'];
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
    else field.value = prefs[id];
  }
  orderControls.checked = load('owner-show-order-controls', true);
  defaultSize.value = String(load('owner-paper-default-lots', 0.01));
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
    prefs[id] = field.type === 'checkbox' ? field.checked : field.value;
  }
  localStorage.setItem('owner-show-order-controls', JSON.stringify(orderControls.checked));
  localStorage.setItem('owner-paper-default-lots', JSON.stringify(defaultSize.valueAsNumber));
  orderSize.value = defaultSize.value;
  syncOrderControls();
  applySettings();
});

const paperTabs = document.querySelectorAll('[data-paper-tab]');
function selectPaperView(view) {
  for (const tab of paperTabs) tab.setAttribute('aria-pressed', String(tab.dataset.paperTab === view));
  $('paper-positions').hidden = view !== 'positions';
  if ($('paper-pending')) $('paper-pending').hidden = view !== 'pending';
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
    select.onclick = () => { prefs.symbol = symbol; applySettings(); renderWatchlist(); };
    const remove = document.createElement('button');
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove ' + symbol);
    remove.onclick = () => {
      watchlist = watchlist.filter(item => item !== symbol);
      if (!usesLocalChart() && !symbol.startsWith('BIQUOTE:')) showMarket();
      renderWatchlist();
    };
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
  const value = resolveSymbol(input);
  if (!/^[A-Z0-9._-]+:[A-Z0-9._!/-]+$/i.test(value) || !canSelectSymbol(value)) {
    field.setCustomValidity('Enter a symbol, for example XAUUSD.');
    field.reportValidity();
    return;
  }
  selectSearchSymbol(value);
  field.value = '';
});
$('ticker').addEventListener('input', event => event.target.setCustomValidity(''));
renderWatchlist();

function resolveSymbol(value) {
  const input = value.trim().toUpperCase();
  const name = input.split(':').at(-1);
  if (exnessCandlesSelected()) {
    const instrument = [...exnessSymbols].find(symbol => symbol.toUpperCase() === name);
    if (instrument) return 'EXNESS:' + instrument;
  }
  if (input.includes(':')) return input;
  return [...watchlist, ...Object.keys(marketNames)].find(symbol => feedCode(symbol) === input)
    || 'BIQUOTE:' + input;
}

function canSelectSymbol(symbol) {
  return !exnessCandlesSelected() || !exnessSymbols.size || exnessSymbols.has(marketCode(symbol));
}
function selectSearchSymbol(symbol) {
  const sameMarket = item => marketCode(item) === marketCode(symbol);
  if (symbol.startsWith('EXNESS:') && !watchlist.includes(symbol) && watchlist.some(sameMarket)) {
    watchlist = [...new Set(watchlist.map(item => sameMarket(item) ? symbol : item))];
  }
  if (!watchlist.includes(symbol)) watchlist.push(symbol);
  prefs.symbol = symbol;
  applySettings();
  renderWatchlist();
  $('symbol-search').close();
  message(marketCode(symbol) + ' · saved in watchlist');
}

function renderSymbolResults() {
  const query = $('symbol-query').value.trim().toUpperCase();
  const choices = new Map();
  if (exnessCandlesSelected()) {
    for (const code of exnessSymbols) choices.set('EXNESS:' + code, feedSymbols.get(code) || 'Exness');
  } else {
    for (const [code, name] of Object.entries(marketNames)) choices.set(code, name);
    for (const symbol of watchlist) {
      if (!symbol.startsWith('EXNESS:')) choices.set(symbol, marketNames[symbol] || '');
    }
    const listedCodes = new Set([...choices.keys()].map(marketCode));
    for (const [code, description] of feedSymbols) {
      if (!listedCodes.has(code)) choices.set('BIQUOTE:' + code, description);
    }
  }
  const rows = [...choices].filter(([code, name]) => (code + ' ' + name).toUpperCase().includes(query));
  $('symbol-search-status').textContent = exnessCandlesSelected() && !exnessSymbols.size
    ? (exnessCatalogError || 'Loading Exness symbols…')
    : rows.length ? '' : 'No matching symbols.';
  $('symbol-results').replaceChildren(...rows.map(([symbol, name]) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const ticker = document.createElement('strong');
    ticker.textContent = symbol;
    const description = document.createElement('small');
    description.textContent = name;
    button.append(ticker, description);
    button.addEventListener('click', () => selectSearchSymbol(symbol));
    row.append(button);
    return row;
  }));
}
$('open-symbol-search').addEventListener('click', () => {
  const field = $('symbol-query');
  field.value = '';
  field.setCustomValidity('');
  if (exnessCandlesSelected() && activeExnessToken && !exnessSymbols.size && !catalogRequest) void loadExnessSymbols(activeExnessToken);
  renderSymbolResults();
  $('symbol-search').showModal();
  field.focus();
});
$('symbol-query').addEventListener('input', event => {
  event.target.setCustomValidity('');
  renderSymbolResults();
});
$('symbol-search-form').addEventListener('submit', event => {
  event.preventDefault();
  const field = $('symbol-query');
  const symbol = resolveSymbol(field.value);
  if (!/^[A-Z0-9._-]+:[A-Z0-9._!/-]+$/i.test(symbol) || !canSelectSymbol(symbol)) {
    field.setCustomValidity(exnessCandlesSelected() && exnessSymbols.size
      ? 'Enter a symbol available on this Exness account.'
      : 'Enter a symbol such as EURUSD or FX:EURUSD.');
    field.reportValidity();
    return;
  }
  selectSearchSymbol(symbol);
});
$('open-indicators').addEventListener('click', () => {
  $('study-sma').checked = Boolean(prefs.sma);
  $('study-ema').checked = Boolean(prefs.ema);
  $('indicators').showModal();
});
$('indicators').querySelector('form').addEventListener('submit', event => {
  if (event.submitter?.value !== 'apply') return;
  prefs.sma = $('study-sma').checked;
  prefs.ema = $('study-ema').checked;
  applySettings();
});

const goldFeedSetting = 'owner-use-exness-gold-feed';
const goldFeedTokenKey = 'owner-exness-feed-token';
const goldSymbol = 'XAUUSD';
const exnessRequested = () => load(goldFeedSetting, false) === true;
let exnessFeed;
let exnessCatalogError = '';
let catalogRequest;
let activeExnessToken;
let closeFeedOnQuote = false;
const lastExnessTimes = new Map();
const quoteBySymbol = new Map();

let paperSymbol = marketCode(prefs.symbol);
let paperSource = usesExnessQuote(paperSymbol) ? 'exness' : 'indicative';
let demoKey = paperKey(paperSymbol, paperSource);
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

const orderSize = $('size');
const defaultSize = $('default-size');
const priceFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const priceText = value => value == null ? '—' : priceFormat.format(value);
const signedMoney = value => (value >= 0 ? '+' : '') + money.format(value);
const message = text => { $('message').textContent = text; };

function paperKey(symbol, source = 'indicative') {
  if (source === 'exness' && symbol !== 'XAUUSD') return 'owner-exness-paper-v1:' + symbol;
  return symbol === 'BTCUSD' ? 'owner-btc-paper-v1' : 'owner-paper-v1:' + symbol;
}
function storedPaperAccounts() {
  const accounts = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key === paperKey('BTCUSD')) accounts.push({key, symbol:'BTCUSD', source:'indicative'});
    else if (key?.startsWith('owner-exness-paper-v1:')) {
      accounts.push({key, symbol:key.slice('owner-exness-paper-v1:'.length), source:'exness'});
    } else if (key?.startsWith('owner-paper-v1:')) {
      const symbol = key.slice('owner-paper-v1:'.length);
      accounts.push({key, symbol, source:symbol === goldSymbol && exnessRequested() ? 'exness' : 'indicative'});
    }
  }
  return accounts;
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
  const next = marketCode(prefs.symbol);
  const source = usesExnessQuote(next) ? 'exness' : 'indicative';
  if (next === paperSymbol && source === paperSource) return;
  paperSymbol = next;
  paperSource = source;
  demoKey = paperKey(next, source);
  selectedPosition = null;
  const last = source === 'exness' ? (quoteBySymbol.get(next) ?? null) : null;
  quote = fresh(last) ? last : null;
  syncExnessSubscriptions();
  message('');
  repaint();
  void pollQuotes();
}
function repaintWatchlistQuote() {
  for (const row of $('watch-items').children) {
    const last = row.querySelector('[data-quote="last"]');
    const symbol = marketCode(row.dataset.market);
    const lastQuote = symbol === paperSymbol ? quote : (quoteBySymbol.get(symbol) ?? null);
    if (last) last.textContent = fresh(lastQuote) ? priceText(lastQuote.price) : '—';
  }
}
document.addEventListener('owner-watchlist-rendered', repaintWatchlistQuote);

function repaint() {
  repaintWatchlistQuote();
  const account = getAccount();
  const current = fresh();
  const totalPnl = current ? account.positions.reduce((sum, position) => sum + profit(position, exitPrice(position, quote)), 0) : 0;
  const reserved = account.positions.reduce((sum, position) => sum + position.margin, 0);
  const balance = account.cash + reserved;
  const hasCurrentEquity = current || !account.positions.length;
  const equity = hasCurrentEquity ? money.format(balance + totalPnl) : '—';
  const accountPnl = account.realized + totalPnl;
  for (const side of ['buy', 'sell']) {
    const price = current ? priceText(executionPrice(side, quote)) : '—';
    $(side + '-price').textContent = price;
    $('header-' + side + '-price').textContent = price;
    document.querySelector('[data-order="' + side + '"]').disabled = !current;
  }
  $('cash').textContent = money.format(account.cash);
  $('header-balance').textContent = money.format(balance);
  $('header-equity').textContent = equity;
  $('header-pnl').textContent = hasCurrentEquity ? signedMoney(accountPnl) : '—';
  $('header-pnl').classList.toggle('negative', hasCurrentEquity && accountPnl < 0);
  $('position-count').textContent = '(' + account.positions.length + ')';
  $('fill-count').textContent = '(' + account.history.length + ')';
  if ($('positions-count')) {
    $('positions-count').textContent = $('position-count').textContent;
    $('pending-count').textContent = '(' + account.pending.length + ')';
    $('paper-close-all').disabled = !current || !account.positions.length;
  }
  $('paper-symbol').textContent = paperSymbol;
  $('header-trade-symbol').textContent = paperSymbol;
  $('equity').textContent = equity;
  $('pnl').textContent = money.format(account.realized);
  const exnessGold = paperSource === 'exness';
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

function paperRow(body, summary, cells, actions = []) {
  if ($(body).tagName !== 'TBODY') {
    const row = document.createElement('li');
    row.append(summary, ...actions);
    return row;
  }
  const row = document.createElement('tr');
  for (const [value, style] of cells) {
    const cell = row.insertCell();
    cell.textContent = value;
    if (style) cell.className = style;
  }
  if (actions.length) {
    const cell = row.insertCell();
    cell.className = 'market-paper-row-actions';
    cell.append(...actions);
  }
  return row;
}

function closedTradeEntry(fill) {
  if (Number.isFinite(fill.entry) && fill.entry > 0) return fill.entry;
  if (!Number.isFinite(fill.price) || !Number.isFinite(fill.quantity) || fill.quantity <= 0 ||
      !Number.isFinite(fill.pnl) || !['buy', 'sell'].includes(fill.side)) return null;

  // Older fills store the closing side, exit price and realized P&L.
  const positionDirection = fill.side === 'sell' ? 1 : -1;
  const entry = fill.price - positionDirection * fill.pnl / fill.quantity;
  return Number.isFinite(entry) && entry > 0 ? entry : null;
}

function paperPnlClass(value) {
  return value > 0 ? 'is-profit' : value < 0 ? 'is-loss' : '';
}

$('paper-close-all')?.addEventListener('click', async () => {
  const key = demoKey;
  try {
    await withPaperAccount(key, () => {
      if (key !== demoKey || !fresh()) throw Error('Wait for a fresh quote to close these positions.');
      const account = getAccount(key);
      for (const position of account.positions) closePosition(account, position, quote, 'Close All');
      savePaper(account, key);
    });
    message('Demo positions closed.');
  } catch (error) { message(error.message); }
  repaint();
});

$('paper-reset')?.addEventListener('click', async () => {
  if (!window.confirm('Reset the ' + paperSymbol + ' demo account to $10,000 and clear its positions, orders and history?')) return;
  const key = demoKey;
  await withPaperAccount(key, () => savePaper(restoreAccount(null), key));
  syncExnessSubscriptions();
  message('Demo balance reset.');
  repaint();
});

function repaintLists(account, current) {
  $('empty-positions').hidden = account.positions.length > 0;
  $('empty-pending').hidden = account.pending.length > 0;
  $('empty-fills').hidden = account.history.length > 0;
  $('open-positions').replaceChildren(...account.positions.map(position => {
    const lots = position.lots ?? position.quantity / contractSize(paperSymbol);
    const mark = current ? exitPrice(position, quote) : null;
    const livePnl = current ? profit(position, mark) : null;
    const side = position.side.toUpperCase();
    const details = side + ' ' + priceText(lots) + ' lots @ ' + priceText(position.entry)
      + ' · TP ' + priceText(position.take) + ' · SL ' + priceText(position.stop)
      + (current ? ' · P&L ' + signedMoney(livePnl) : '');
    const cells = [[paperSymbol], [side, 'side-' + position.side], [priceText(lots)], [priceText(position.entry)],
      [priceText(mark)], [priceText(position.take), 'tp-value'], [priceText(position.stop), 'sl-value'],
      [current ? signedMoney(livePnl) : '—', paperPnlClass(livePnl)]];
    return paperRow('open-positions', details, cells, [actionButton('Show on chart', () => {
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
    })]);
  }));
  $('pending-orders').replaceChildren(...account.pending.map(order => {
    const side = order.side.toUpperCase() + ' ' + order.type;
    const cells = [[paperSymbol], [side, 'side-' + order.side], [priceText(order.lots ?? order.quantity / contractSize(paperSymbol))],
      [priceText(order.trigger)], [priceText(order.exits?.take), 'tp-value'], [priceText(order.exits?.stop), 'sl-value']];
    return paperRow('pending-orders', side + ' @ ' + priceText(order.trigger), cells, [actionButton('Cancel', async () => {
      const key = demoKey;
      await withPaperAccount(key, () => {
        const latest = getAccount(key);
        latest.pending = latest.pending.filter(item => item.id !== order.id);
        savePaper(latest, key);
      });
      $('trade-dock-toggle').focus();
      message('Pending order canceled.');
      repaint();
    })]);
  }));
  $('fills').replaceChildren(...account.history.map(fill => {
    const time = new Date(fill.time).toLocaleString();
    const closed = Number.isFinite(fill.pnl);
    const side = closed ? (fill.side === 'buy' ? 'sell' : 'buy') : fill.side;
    const pnl = closed ? signedMoney(fill.pnl) : '—';
    const details = time + ' · ' + fill.side.toUpperCase() + ' ' + priceText(fill.quantity)
      + ' units @ ' + priceText(fill.price) + (fill.reason ? ' · ' + fill.reason : '')
      + (closed ? ' · ' + pnl : '');
    return paperRow('fills', details, [[time], [paperSymbol], [side.toUpperCase(), 'side-' + side],
      [priceText(fill.quantity / contractSize(paperSymbol))], [priceText(closed ? closedTradeEntry(fill) : fill.price)],
      [closed ? priceText(fill.price) : '—'], [fill.reason || '—'], [pnl, paperPnlClass(fill.pnl)]]);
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

function monitoredSymbols(source) {
  const symbols = new Set(paperSource === source ? [paperSymbol] : []);
  for (const {key, symbol, source: accountSource} of storedPaperAccounts()) {
    if (accountSource !== source) continue;
    const account = getAccount(key);
    if (account.positions.some(item => item.take || item.stop) || account.pending.length) symbols.add(symbol);
  }
  return symbols;
}

function exnessSubscriptions() {
  const symbols = [...monitoredSymbols('exness')].filter(symbol => !exnessSymbols.size || exnessSymbols.has(symbol));
  return symbols.length ? symbols.slice(0, 100) : [exnessSymbols.has(goldSymbol) || !exnessSymbols.size ? goldSymbol : exnessSymbols.values().next().value];
}
function syncExnessSubscriptions() {
  exnessFeed?.setSymbols(exnessSubscriptions());
}

async function applyMarketQuote(symbol, next, source) {
  const key = paperKey(symbol, source);
  await withPaperAccount(key, () => {
    if (symbol === goldSymbol && source !== (exnessRequested() ? 'exness' : 'indicative')) return;
    if (source === 'exness') {
      if (!exnessRequested() || !fresh(next) || next.time <= (lastExnessTimes.get(symbol) ?? -Infinity)) return;
      lastExnessTimes.set(symbol, next.time);
      quoteBySymbol.set(symbol, next);
    }
    const displayed = symbol === paperSymbol && source === paperSource;
    if (displayed) quote = next;
    if (!fresh(next)) return;
    const account = getAccount(key);
    const settled = settleQuote(account, next, Date.now());
    if (settled.closed.length || settled.opened.length || settled.rejected.length) savePaper(account, key);
    if (!displayed) return;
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
    syncExnessSubscriptions();
    await Promise.allSettled([...monitoredSymbols('indicative')].map(async symbol => {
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
    const keys = enabled ? [key] : [key, ...storedPaperAccounts().filter(item => item.source === 'exness').map(item => item.key)];
    if (keys.some(accountKey => {
      const account = getAccount(accountKey);
      return account.positions.length || account.pending.length;
    })) throw Error('Close or cancel open demo orders before switching their feed.');
    localStorage.setItem(goldFeedSetting, JSON.stringify(enabled));
  });
}
function resetExnessConnection() {
  exnessFeed?.close();
  exnessFeed = undefined;
  catalogRequest?.abort();
  catalogRequest = undefined;
  activeExnessToken = undefined;
  lastExnessTimes.clear();
  quoteBySymbol.clear();
  if (paperSource === 'exness') quote = null;
}
function setExnessState(status) {
  $('exness-feed-state').textContent = status;
  if (!status.startsWith('Exness connected') && paperSource === 'exness') {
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
async function loadExnessSymbols(token) {
  const request = new AbortController();
  catalogRequest = request;
  exnessCatalogError = '';
  try {
    const instruments = await exnessInstruments(token, request.signal);
    if (request.signal.aborted) return;
    const wasExness = usesExnessChart();
    exnessSymbols = new Set(instruments);
    if (wasExness !== usesExnessChart()) showMarket();
    selectPaperSymbol();
    syncExnessSubscriptions();
  } catch (error) {
    if (!request.signal.aborted) exnessCatalogError = error.message;
  } finally {
    if (catalogRequest === request) {
      catalogRequest = undefined;
      if ($('symbol-search').open) renderSymbolResults();
    }
  }
}
function startExnessConnection(token) {
  let connectedBefore = false;
  resetExnessConnection();
  activeExnessToken = token;
  exnessFeed = openExnessFeed(token, exnessSubscriptions(), (symbol, next) => {
    void applyMarketQuote(symbol, next, 'exness').then(repaint);
  }, status => {
    setExnessState(status);
    if (status === 'Exness connected') {
      if (savedExnessToken() !== token) {
        try { localStorage.setItem(goldFeedTokenKey, JSON.stringify(token)); }
        catch { setExnessState('Exness connected. This browser could not save the feed token.'); }
      }
      if (closeFeedOnQuote && $('exness-feed-dialog').open) $('exness-feed-dialog').close();
      if (usesExnessChart()) demoChart?.reloadHistory(connectedBefore);
      connectedBefore = true;
      if (!exnessSymbols.size && !catalogRequest) void loadExnessSymbols(token);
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
    if (token !== activeExnessToken || !exnessFeed) {
      closeFeedOnQuote = true;
      startExnessConnection(token);
    } else {
      $('exness-feed-dialog').close();
    }
    if (wasExness !== usesExnessChart()) showMarket();
    else if (usesExnessChart()) demoChart?.reloadHistory();
    selectPaperSymbol();
    if (!exnessSymbols.size && !catalogRequest && exnessFeed) void loadExnessSymbols(token);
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
    exnessSymbols = new Set();
    if (wasExness) showMarket();
    selectPaperSymbol();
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
    for (const [name, description] of [...names].sort()) feedSymbols.set(name, description || name);
    $('feed-symbols').replaceChildren(...[...feedSymbols].map(([name, description]) => new Option(description, name)));
    if ($('symbol-search').open) renderSymbolResults();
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
  card.hidden = usesLocalChart() || !showTradePlan || !position;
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
  tradButton.focus();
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
const storedInterval = load('owner-chart-timeframe', '15m');
if ([...chartTimeframe.options].some(option => option.value === storedInterval)) chartTimeframe.value = storedInterval;
chartTimeframe.addEventListener('change', () => {
  localStorage.setItem('owner-chart-timeframe', JSON.stringify(chartTimeframe.value));
  updateSuperchartLink();
  if (usesLocalChart()) void enableOrderChart();
});
async function enableOrderChart() {
  if (!usesLocalChart()) return;
  const symbol = marketCode(prefs.symbol);
  const interval = $('order-chart-timeframe').value;
  const exness = usesExnessChart();
  const target = symbol + ' ' + interval + (exness ? ' Exness' : '');
  if (demoChart?.target === target || chartTarget === target) return;
  chartTarget = target;
  const request = ++chartRequest;
  try {
    const { openDemoChart } = await import('./demo-market-chart.js');
    if (request !== chartRequest || symbol !== marketCode(prefs.symbol)) return;
    demoChart?.close();
    demoChart = null;
    const history = exness
      ? (before, signal) => exnessCandleHistory(activeExnessToken || savedExnessToken(), symbol, interval, before, signal)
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
  if (event.key === 'owner-gold-chart-source' || event.key === goldFeedSetting || event.key === null) {
    showMarket();
    selectPaperSymbol();
  }
  if (event.key?.startsWith('owner-exness-paper-v1:')) syncExnessSubscriptions();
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
void pollQuotes();
setInterval(pollQuotes, 5000);
