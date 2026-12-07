import { feedRequest } from './tradingpro-feed.js';
import {
  AreaSeries, BarSeries, CandlestickSeries, ColorType, HistogramSeries, LineSeries, createChart,
} from 'https://cdn.jsdelivr.net/npm/lightweight-charts@5.0.8/+esm';

const historyLimit = 1000;
const intervalSeconds = { '1m':60, '5m':300, '15m':900, '30m':1800, '1h':3600, '4h':14400, '1d':86400 };
const seriesTypes = { '0':BarSeries, '1':CandlestickSeries, '2':LineSeries, '3':AreaSeries };
const priceFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits:6 });
const pnlFormat = new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', signDisplay:'always' });
const number = value => priceFormat.format(value);
const volumeColor = bar => bar.close >= bar.open ? '#08998165' : '#f2364565';

export function openDemoChart(host, symbol, interval, onMove, options, onInterval, intervals) {
  const seconds = intervalSeconds[interval];
  const dark = options.theme === 'dark';
  const area = document.createElement('div');
  const plot = document.createElement('div');
  const canvas = document.createElement('div');
  const controls = document.createElement('div');
  const status = document.createElement('div');
  const toolbar = document.createElement('nav');
  const rangeBar = document.createElement('nav');
  const credit = document.createElement('a');
  area.className = 'market-chart';
  area.dataset.theme = dark ? 'dark' : 'light';
  area.setAttribute('aria-label', symbol + ' price chart');
  plot.className = 'market-plot demo-chart';
  controls.className = 'demo-chart-lines';
  status.className = 'demo-chart-status';
  status.textContent = 'Loading ' + symbol + ' · ' + interval;
  toolbar.className = rangeBar.className = 'market-chart-toolbar';
  toolbar.setAttribute('aria-label', 'Chart timeframe');
  rangeBar.setAttribute('aria-label', 'Chart date range');
  toolbar.hidden = !options.topToolbar;
  rangeBar.hidden = !options.dateRanges;
  credit.href = 'https://www.tradingview.com/';
  credit.target = '_blank';
  credit.rel = 'noopener noreferrer';
  credit.textContent = 'Chart by TradingView';
  credit.className = 'market-chart-credit';
  plot.append(canvas, controls, status, credit);
  area.append(toolbar, plot, rangeBar);
  host.replaceChildren(area);

  const timezone = options.timezone;
  const date = new Intl.DateTimeFormat('en', { timeZone:timezone, month:'short', day:'numeric' });
  const time = new Intl.DateTimeFormat('en-GB', { timeZone:timezone, hour:'2-digit', minute:'2-digit' });
  const stamp = new Intl.DateTimeFormat('en', {
    timeZone:timezone, month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  });
  const toDate = value => typeof value === 'number' ? new Date(value * 1000) : new Date(Date.UTC(value.year, value.month - 1, value.day));
  let chart;
  try {
    chart = createChart(canvas, {
      autoSize: true,
      layout: { background:{type:ColorType.Solid,color:dark ? '#101721' : '#fbfcfe'}, textColor:dark ? '#c5d0e3' : '#263449' },
      grid: { vertLines:{color:dark ? '#253145' : '#e9edf3'}, horzLines:{color:dark ? '#253145' : '#e9edf3'} },
      localization: { priceFormatter:number, timeFormatter:value => stamp.format(toDate(value)) },
      timeScale: {
        timeVisible: interval !== '1d', rightOffset: 6,
        tickMarkFormatter: (value, type) => type < 3 ? date.format(toDate(value)) : time.format(toDate(value)),
      },
      rightPriceScale: { scaleMargins:{top:.12,bottom:options.volume ? .23 : .12} },
    });
  } catch (error) {
    area.remove();
    throw error;
  }

  let plan = null;
  let dragging = false;
  let deferredPlan = null;
  let lines = [];
  let latest = null;
  let oldest = null;
  let lastTickTime = -Infinity;
  let destroyed = false;
  let frame;
  const guideColors = { entry:'#245fd6', take:'#087b5f', stop:'#cf4058' };
  const chartType = seriesTypes[options.style] ?? CandlestickSeries;
  const isLine = chartType === LineSeries || chartType === AreaSeries;
  const series = chart.addSeries(chartType, {
    priceFormat: { type:'custom', minMove:0.000001, formatter:number },
    priceLineVisible: true,
    autoscaleInfoProvider: original => {
      const scale = original();
      if (!scale?.priceRange || !plan || dragging) return scale;
      const values = [plan.entry, plan.take, plan.stop].filter(value => value != null);
      return {
        ...scale,
        priceRange: {
          minValue:Math.min(scale.priceRange.minValue,...values),
          maxValue:Math.max(scale.priceRange.maxValue,...values),
        },
      };
    },
  });
  let volume = null;
  if (options.volume) {
    volume = chart.addSeries(HistogramSeries, {
      priceScaleId:'volume', priceFormat:{type:'volume'}, priceLineVisible:false, lastValueVisible:false,
    });
    volume.priceScale().applyOptions({ scaleMargins:{ top:.82,bottom:0 }, visible:false });
  }
  const barPoint = bar => isLine ? {time:bar.time,value:bar.close} : bar;
  const volumePoint = bar => ({time:bar.time,value:bar.volume,color:volumeColor(bar)});
  const abort = new AbortController();
  const query = new URLSearchParams({interval,limit:String(historyLimit)});
  feedRequest(encodeURIComponent(symbol) + '/ohlc?' + query, abort.signal)
    .then(data => {
      const bars = new Map();
      for (const source of data.bars || []) {
        const bar = {
          time:Date.parse(source.openTime) / 1000, open:Number(source.open), high:Number(source.high),
          low:Number(source.low), close:Number(source.close), volume:Number(source.volume ?? source.tickVolume) || 0,
        };
        if (Number.isFinite(bar.time) && [bar.open, bar.high, bar.low, bar.close].every(value => Number.isFinite(value) && value > 0)) {
          bars.set(bar.time, bar);
        }
      }
      const ordered = [...bars.values()].sort((a,b) => a.time - b.time);
      if (!ordered.length) throw Error('History unavailable');
      if (destroyed) return;
      series.setData(ordered.map(barPoint));
      volume?.setData(ordered.map(volumePoint));
      oldest = ordered[0].time;
      latest = ordered.at(-1);
      if (ordered.length > 120) chart.timeScale().setVisibleLogicalRange({ from:ordered.length - 120,to:ordered.length + 5 });
      else chart.timeScale().fitContent();
      paintStatus();
    }).catch(() => {
      if (!destroyed) status.textContent = symbol + ' candle history unavailable';
    });
  function paintStatus() {
    status.hidden = !options.legend;
    if (!status.hidden && latest) {
      status.textContent = symbol + ' · ' + interval + ' · O ' + number(latest.open) + ' H ' + number(latest.high)
        + ' L ' + number(latest.low) + ' C ' + number(latest.close);
    }
  }
  function button(label, action) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.onclick = action;
    return control;
  }
  for (const choice of intervals) {
    const control = button(choice, () => onInterval(choice));
    control.setAttribute('aria-pressed', String(choice === interval));
    toolbar.append(control);
  }
  for (const [label, days] of [['1D',1],['5D',5],['1M',30],['3M',90],['All',null]]) {
    rangeBar.append(button(label, () => {
      if (!latest) return;
      const from = days && Math.max(oldest,latest.time - days * 86400);
      if (from && from < latest.time) chart.timeScale().setVisibleRange({from,to:latest.time});
      else chart.timeScale().fitContent();
    }));
  }

  const profitArea = document.createElement('div');
  profitArea.className = 'plan-area plan-profit';
  const riskArea = document.createElement('div');
  riskArea.className = 'plan-area plan-risk';
  function entryLabel() {
    const side = plan.side === 'buy' ? 'BUY' : 'SELL';
    const volumeLabel = plan.lots == null ? '' : ' ' + number(plan.lots) + ' lots';
    const pnl = plan.pnl == null ? '' : ' · P&L ' + pnlFormat.format(plan.pnl);
    return side + volumeLabel + ' @ ' + number(plan.entry) + pnl;
  }

  function renderPlan(next) {
    if (destroyed) return;
    if (dragging) { deferredPlan = next; return; }
    const signature = value => value && [value.id, value.entry, value.take, value.stop].join(':');
    const unchanged = signature(plan) === signature(next);
    plan = next;
    if (unchanged) {
      if (plan && lines.length) lines[0].handle.textContent = entryLabel();
      return;
    }
    for (const item of lines) series.removePriceLine(item.line);
    lines = [];
    controls.replaceChildren(profitArea, riskArea);
    if (!plan) { placePlan(); return; }
    const id = plan.id;
    lines = ['entry','take','stop'].filter(kind => plan[kind] != null).map(kind => {
      const price = plan[kind];
      const title = kind === 'entry' ? 'Entry' : kind === 'take' ? 'TP' : 'SL';
      const color = guideColors[kind];
      const line = series.createPriceLine({price,color,lineWidth:2,axisLabelVisible:true,title});
      const handle = button(kind === 'entry' ? entryLabel() : title + ' ' + number(price),
        () => { if (kind === 'entry') onMove(id); });
      const item = {kind,line,handle,price};
      handle.className = 'plan-handle plan-' + kind;
      handle.style.setProperty('--handle-color', color);
      handle.setAttribute('aria-label', kind === 'entry' ? 'Edit position exits' : 'Drag or edit ' + title + ' at ' + number(price));
      if (kind !== 'entry') addDrag(item,id,title);
      controls.append(handle);
      return item;
    });
    placePlan();
  }

  function addDrag(item,id,title) {
    const {handle,line,kind} = item;
    handle.addEventListener('click', event => {
      if (event.detail === 0 && !dragging) onMove(id,kind,item.price);
    });
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || dragging) return;
      dragging = true;
      deferredPlan = plan;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (!handle.hasPointerCapture(event.pointerId)) return;
      const price = series.coordinateToPrice(event.clientY - plot.getBoundingClientRect().top);
      if (!(price > 0) || !Number.isFinite(price)) return;
      item.price = Number(price.toFixed(6));
      line.applyOptions({price:item.price});
      handle.textContent = title + ' ' + number(item.price);
    });
    const finish = event => {
      if (!dragging) return;
      dragging = false;
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      const pending = deferredPlan;
      deferredPlan = null;
      for (const old of lines) series.removePriceLine(old.line);
      lines = [];
      plan = null;
      if (pending) renderPlan(pending);
      else controls.replaceChildren();
      if (event.type === 'pointerup' && pending?.id === id) onMove(id,kind,item.price);
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
  }

  function placePlan() {
    const coordinates = {};
    const pane = chart.paneSize();
    const limit = pane.height;
    const right = plot.clientWidth - pane.width;
    controls.style.setProperty('--plan-axis-width', right + 'px');
    for (const item of lines) {
      const y = series.priceToCoordinate(item.price);
      coordinates[item.kind] = y;
      item.handle.hidden = y === null || !Number.isFinite(y) || y < 8 || y > limit - 8;
      if (!item.handle.hidden) item.handle.style.top = y + 'px';
    }
    for (const [kind, block] of [['take',profitArea],['stop',riskArea]]) {
      const entry = coordinates.entry;
      const exit = coordinates[kind];
      block.hidden = !Number.isFinite(entry) || !Number.isFinite(exit);
      if (block.hidden) continue;
      const top = Math.max(0,Math.min(entry,exit));
      const bottom = Math.min(limit,Math.max(entry,exit));
      block.style.top = top + 'px';
      block.style.height = Math.max(0,bottom - top) + 'px';
    }
  }
  function placeHandles() {
    if (lines.length) placePlan();
    frame = requestAnimationFrame(placeHandles);
  }
  placeHandles();
  return {
    renderPlan,
    update(quote) {
      if (!latest || !quote || quote.time <= lastTickTime) return;
      const elapsed = quote.time / 1000 - latest.time;
      const time = latest.time + Math.floor(elapsed / seconds) * seconds;
      if (time < latest.time) return;
      lastTickTime = quote.time;
      const price = quote.price;
      const isLatest = time === latest.time;
      latest = isLatest
        ? {...latest,high:Math.max(latest.high,price),low:Math.min(latest.low,price),close:price}
        : {time,open:price,high:price,low:price,close:price,volume:0};
      series.update(barPoint(latest));
      if (isLatest) volume?.update(volumePoint(latest));
      paintStatus();
    },
    close() { destroyed = true; abort.abort(); cancelAnimationFrame(frame); chart.remove(); area.remove(); },
  };
}
