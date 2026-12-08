import { addExnessDrawings } from './exness-drawings.js';
import { addAverages } from './chart-display.js?v=watchlist-replay';
import { feedRequest } from './tradingpro-feed.js?v=e336f7e';
import { createChart, CandlestickSeries, ColorType } from './vendor/lightweight-charts-5.0.8.mjs?v=e336f7e';

const historyLimit = 1000;
const intervalSeconds = { '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

export function openDemoChart(host, symbol, interval, onMove, exnessHistory = null, studies = {}) {
  const seconds = intervalSeconds[interval];
  const title = symbol + (exnessHistory ? ' · Exness Bid · ' : ' · TradingPRO · ') + interval;
  const area = document.createElement('div');
  const controls = document.createElement('div');
  const canvas = document.createElement('div');
  const status = document.createElement('p');
  area.className = 'demo-chart';
  controls.className = 'demo-chart-lines';
  status.className = 'demo-chart-status';
  status.textContent = 'Loading ' + title;
  area.append(canvas, controls, status);
  host.replaceChildren(area);
  const chart = createChart(canvas, {
    autoSize: true,
    localization: {locale:'en-US'},
    layout: { background: {type:ColorType.Solid,color:'#fbfcfe'}, textColor:'#263449' },
    timeScale: {timeVisible:true},
  });
  let plan = null;
  let dragging = false;
  const candles = chart.addSeries(CandlestickSeries, {
    priceFormat:exnessHistory && symbol === 'XAUUSD' ? {type:'price',precision:3,minMove:0.001} : {type:'price',precision:6,minMove:0.000001},
    autoscaleInfoProvider: original => {
      const scale = original();
      if (!scale || !plan || dragging) return scale;
      const values = [plan.entry, plan.take, plan.stop].filter(value => value != null);
      return {
        ...scale,
        priceRange: {
          minValue: Math.min(scale.priceRange.minValue, ...values),
          maxValue: Math.max(scale.priceRange.maxValue, ...values),
        },
      };
    },
  });
  const updateAverages = studies.sma || studies.ema ? addAverages(chart, studies) : null;
  const removeDrawings = exnessHistory ? addExnessDrawings(area, chart, candles, symbol, interval, studies.drawings !== false) : null;
  const attribution = document.createElement('a');
  attribution.className = 'chart-attribution';
  attribution.href = 'https://www.tradingview.com/';
  attribution.target = '_blank';
  attribution.rel = 'noopener noreferrer';
  attribution.textContent = 'TradingView Lightweight Charts™';
  attribution.title = 'Copyright © 2025 TradingView, Inc.';
  area.append(attribution);
  const abort = new AbortController();
  let latest = null;
  let ready = false;
  let frame;
  let deferredPlan;
  let lines = [];
  let destroyed = false;
  const profitArea = document.createElement('div');
  profitArea.className = 'plan-area plan-profit';
  const riskArea = document.createElement('div');
  riskArea.className = 'plan-area plan-risk';
  const number = value => Number(value.toFixed(6)).toString();
  const historyButton = document.createElement('button');
  historyButton.type = 'button';
  historyButton.className = 'chart-history-button';
  historyButton.hidden = true;
  if (exnessHistory) area.append(historyButton);
  let loading = false;
  let retryOlder = false;
  let haveOlder = true;
  let pendingTicks = [];
  let lastQuoteTime = -Infinity;
  let historyError = '';

  async function history(before) {
    if (exnessHistory) return exnessHistory(before, abort.signal);
    const query = new URLSearchParams({interval, limit:String(historyLimit)});
    const data = await feedRequest(encodeURIComponent(symbol) + '/ohlc?' + query, abort.signal);
    return data.bars.map(({openTime,open,high,low,close}) => ({
      time:Date.parse(openTime) / 1000, open, high, low, close,
    })).filter(bar => Number.isFinite(bar.time));
  }

  function appendQuote(quote) {
    const first = !latest;
    if (first && !exnessHistory) return;
    const anchor = latest?.time ?? 0;
    const time = anchor + Math.floor((quote.time / 1000 - anchor) / seconds) * seconds;
    if (time < anchor) return;
    const price = exnessHistory ? quote.bid : quote.price;
    latest = time === latest?.time
      ? {...latest,high:Math.max(latest.high,price),low:Math.min(latest.low,price),close:price}
      : {time,open:price,high:price,low:price,close:price};
    candles.update(latest);
    if (updateAverages) updateAverages(candles.data());
    if (first) {
      chart.timeScale().fitContent();
      if (historyError) status.textContent = title + ' · Live Bid only · ' + historyError;
    }
  }

  async function loadBars(older = false) {
    if (destroyed || loading) return;
    loading = true;
    historyButton.disabled = true;
    const before = older ? candles.data()[0]?.time : null;
    try {
      const page = await history(before);
      if (destroyed) return;
      const current = candles.data();
      const previousFirst = current[0]?.time;
      const range = chart.timeScale().getVisibleLogicalRange();
      const combined = new Map(current.map(bar => [bar.time,bar]));
      for (const bar of page) {
        if (!older || bar.time < before) combined.set(bar.time,bar);
      }
      const bars = [...combined.values()].sort((a,b) => a.time - b.time);
      if (!page.length && !older) throw Error('No candle history available.');
      if (!bars.length) throw Error('No candle history available.');
      historyError = '';
      candles.setData(bars);
      if (updateAverages) updateAverages(bars);
      latest = bars.at(-1);
      for (const tick of pendingTicks) appendQuote(tick);
      if (!ready) {
        if (bars.length > 120) chart.timeScale().setVisibleLogicalRange({from:bars.length - 120,to:bars.length + 3});
        else chart.timeScale().fitContent();
      } else if (range && previousFirst !== undefined) {
        const offset = bars.findIndex(bar => bar.time === previousFirst);
        if (offset >= 0) chart.timeScale().setVisibleLogicalRange({from:range.from + offset,to:range.to + offset});
      }
      ready = true;
      if (older && bars[0].time === before) haveOlder = false;
      status.textContent = title + ' · ' + bars.length + ' candles';
      retryOlder = true;
      historyButton.hidden = !haveOlder;
      historyButton.textContent = 'Earlier candles';
    } catch (error) {
      if (destroyed) return;
      if (ready) for (const tick of pendingTicks) appendQuote(tick);
      historyError = exnessHistory ? error.message : 'Candle history unavailable';
      status.textContent = title + ' · ' + (exnessHistory && !ready && latest ? 'Live Bid only · ' : '') + historyError;
      retryOlder = older;
      historyButton.hidden = false;
      historyButton.textContent = 'Retry history';
    } finally {
      pendingTicks = [];
      loading = false;
      historyButton.disabled = false;
    }
  }
  historyButton.onclick = () => void loadBars(retryOlder);
  void loadBars();

  function renderPlan(next) {
    if (destroyed) return;
    if (dragging) { deferredPlan = next; return; }
    const signature = value => value && [value.id, value.entry, value.take, value.stop].join(':');
    const unchanged = signature(plan) === signature(next);
    plan = next;
    if (unchanged && plan && lines.length) {
      lines[0].handle.textContent = entryLabel();
      return;
    }
    for (const item of lines) candles.removePriceLine(item.line);
    lines = [];
    controls.replaceChildren(profitArea, riskArea);
    if (!plan) { placePlan(); return; }
    const rows = [
      { kind:'entry', price:plan.entry, color:'#2962ff' },
      { kind:'take', price:plan.take, color:'#128064' },
      { kind:'stop', price:plan.stop, color:'#e94b61' },
    ].filter(row => row.price != null);
    lines = rows.map(row => {
      const title = row.kind === 'entry' ? 'Entry' : row.kind === 'take' ? 'TP' : 'SL';
      const line = candles.createPriceLine({ price:row.price, color:row.color, lineWidth:1, axisLabelVisible:true, title });
      const handle = document.createElement('button');
      const item = { line, handle, price:row.price, kind:row.kind };
      handle.type = 'button';
      handle.className = 'plan-handle plan-' + row.kind;
      handle.style.setProperty('--handle-color', row.color);
      handle.textContent = row.kind === 'entry' ? entryLabel() : title + '  ' + number(row.price);
      handle.setAttribute('aria-label', row.kind === 'entry' ? 'Edit position exits' : 'Drag or edit ' + title + ' at ' + number(row.price));
      if (row.kind === 'entry') handle.onclick = () => onMove(plan.id);
      else {
        const positionId = plan.id;
        handle.addEventListener('click', event => {
          if (event.detail === 0 && !dragging) onMove(positionId, row.kind, item.price);
        });
        handle.addEventListener('pointerdown', event => {
          if (event.button !== 0 || dragging) return;
          dragging = true;
          deferredPlan = plan;
          handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', event => {
          if (!handle.hasPointerCapture(event.pointerId)) return;
          const price = candles.coordinateToPrice(event.clientY - area.getBoundingClientRect().top);
          if (!(price > 0) || !Number.isFinite(price)) return;
          item.price = Number(price.toFixed(6));
          line.applyOptions({ price:item.price });
          handle.textContent = title + '  ' + number(item.price);
        });
        const finish = event => {
          if (!dragging) return;
          dragging = false;
          if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
          const pending = deferredPlan;
          deferredPlan = null;
          plan = null;
          renderPlan(pending);
          if (event.type === 'pointerup' && pending?.id === positionId) onMove(positionId, row.kind, item.price);
        };
        handle.addEventListener('pointerup', finish);
        handle.addEventListener('pointercancel', finish);
        handle.addEventListener('lostpointercapture', finish);
      }
      controls.append(handle);
      return item;
    });
    placePlan();
  }

  function entryLabel() {
    const side = plan.side === 'buy' ? 'BUY' : 'SELL';
    const volume = plan.lots == null ? '' : ' ' + number(plan.lots) + ' lots';
    const pnl = plan.pnl == null ? '' : ' · P&L ' + new Intl.NumberFormat('en-US', {
      style:'currency', currency:'USD', signDisplay:'always',
    }).format(plan.pnl);
    return side + volume + ' @ ' + number(plan.entry) + pnl;
  }

  function placePlan() {
    const coordinates = {};
    const limit = Math.max(0, area.clientHeight - 30);
    for (const item of lines) {
      const y = candles.priceToCoordinate(item.price);
      coordinates[item.kind] = y;
      item.handle.hidden = y === null || !Number.isFinite(y) || limit < 20;
      if (!item.handle.hidden) {
        const handleY = Math.min(limit - 10, Math.max(11, y));
        item.handle.style.top = handleY + 'px';
        item.handle.classList.toggle('offscreen', handleY !== y);
      }
    }
    for (const [kind, block] of [['take', profitArea], ['stop', riskArea]]) {
      const entry = coordinates.entry;
      const exit = coordinates[kind];
      block.hidden = !Number.isFinite(entry) || !Number.isFinite(exit);
      if (!block.hidden) {
        const top = Math.max(0, Math.min(entry, exit));
        const bottom = Math.min(limit, Math.max(entry, exit));
        block.style.top = top + 'px';
        block.style.height = Math.max(0, bottom - top) + 'px';
      }
    }
  }

  function placeHandles() {
    placePlan();
    frame = requestAnimationFrame(placeHandles);
  }
  placeHandles();
  return {
    renderPlan,
    reloadHistory(force = true) { if (exnessHistory && (force || !ready)) void loadBars(); },
    update(quote) {
      if (!quote || quote.time <= lastQuoteTime) return;
      lastQuoteTime = quote.time;
      if (loading) pendingTicks.push(quote);
      if (exnessHistory || (!loading && ready)) appendQuote(quote);
    },
    close() {
      destroyed = true;
      abort.abort();
      cancelAnimationFrame(frame);
      removeDrawings?.();
      chart.remove();
    },
  };
}
