import { feedRequest } from './tradingpro-feed.js';
import { createChart, CandlestickSeries, ColorType } from 'https://cdn.jsdelivr.net/npm/lightweight-charts@5.0.8/+esm';

const historyLimit = 1000;
const intervalSeconds = { '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

export function openDemoChart(host, symbol, interval, onMove, { overlay = false } = {}) {
  const seconds = intervalSeconds[interval];
  const title = symbol + ' · TradingPRO · ' + interval;
  const area = document.createElement('div');
  const controls = document.createElement('div');
  const canvas = document.createElement('div');
  const status = document.createElement('p');
  area.className = overlay ? 'demo-chart demo-chart-overlay' : 'demo-chart';
  controls.className = 'demo-chart-lines';
  status.className = 'demo-chart-status';
  status.textContent = overlay ? symbol + ' · Trade plan scale' : 'Loading ' + title;
  if (overlay) canvas.setAttribute('aria-hidden', 'true');
  area.append(canvas, controls, status);
  if (overlay) host.append(area);
  else host.replaceChildren(area);
  let chart;
  try {
    chart = createChart(canvas, {
      autoSize: true,
      layout: { background: {type:ColorType.Solid,color:'#fbfcfe'}, textColor:'#263449' },
      timeScale: {timeVisible:true},
    });
  } catch (error) {
    area.remove();
    throw error;
  }
  let plan = null;
  let dragging = false;
  const candles = chart.addSeries(CandlestickSeries, {
    priceFormat:{type:'price',precision:6,minMove:0.000001},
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
  const query = new URLSearchParams({interval, limit:String(historyLimit)});
  feedRequest(encodeURIComponent(symbol) + '/ohlc?' + query, abort.signal)
    .then(data => {
      const bars = data.bars.map(({openTime,open,high,low,close}) => ({
        time:Date.parse(openTime) / 1000, open, high, low, close,
      })).filter(bar=>Number.isFinite(bar.time)).sort((a,b)=>a.time-b.time);
      if (!bars.length) throw Error('History unavailable');
      candles.setData(bars);
      latest = bars.at(-1);
      ready = true;
      if (!overlay) status.textContent = title + ' · ' + bars.length + ' candles';
      if (bars.length > 120) chart.timeScale().setVisibleLogicalRange({from:bars.length - 120,to:bars.length + 3});
      else chart.timeScale().fitContent();
    }).catch(() => {
      if (!abort.signal.aborted) status.textContent = overlay ? symbol + ' · Plan scale unavailable' : symbol + ' candle history unavailable';
    });

  function renderPlan(next) {
    if (destroyed) return;
    if (dragging) { deferredPlan = next; return; }
    const signature = value => value && [value.id, value.entry, value.take, value.stop].join(':');
    const unchanged = signature(plan) === signature(next);
    plan = next;
    if (overlay) status.hidden = !plan;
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
      const guide = overlay ? document.createElement('div') : null;
      if (guide) {
        guide.className = 'plan-guide plan-guide-' + row.kind;
        guide.style.setProperty('--handle-color', row.color);
        controls.append(guide);
      }
      item.guide = guide;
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
      if (item.guide) {
        item.guide.hidden = item.handle.hidden || y < 0 || y > limit;
        if (!item.guide.hidden) item.guide.style.top = y + 'px';
      }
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
    update(quote) {
      if (!ready || !quote) return;
      const elapsedSeconds = quote.time / 1000 - latest.time;
      const time = latest.time + Math.floor(elapsedSeconds / seconds) * seconds;
      if (time < latest.time) return;
      const price = quote.price;
      latest = time === latest.time
        ? {...latest,high:Math.max(latest.high,price),low:Math.min(latest.low,price),close:price}
        : {time,open:price,high:price,low:price,close:price};
      candles.update(latest);
    },
    close() { destroyed = true; abort.abort(); cancelAnimationFrame(frame); chart.remove(); area.remove(); },
  };
}
