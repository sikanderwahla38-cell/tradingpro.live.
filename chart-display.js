import { createChart, CandlestickSeries, ColorType, LineSeries } from './vendor/lightweight-charts-5.0.8.mjs';
import { feedRequest } from './tradingpro-feed.js?v=23478c0e4b98';

export const intervals = {'1':'1m','5':'5m','15':'15m','30':'30m','60':'1h','240':'4h','D':'1d'};
export const goldIntervals = ['1m','5m','15m','30m','1h','4h','1d'];

export function palette(settings) {
  const dark = settings.theme === 'dark';
  return {
    background:dark ? '#131722' : '#ffffff', text:dark ? '#d1d4dc' : '#252832',
    grid:dark ? '#202433' : '#f1f2f5', border:dark ? '#363a45' : '#e0e3eb',
    upColor:settings.upColor, downColor:settings.downColor || (dark ? '#e0e3eb' : '#17191f'),
  };
}

export function candleStyle(settings) {
  const {upColor,downColor} = palette(settings);
  return {upColor,downColor,borderUpColor:upColor,borderDownColor:downColor,wickUpColor:upColor,wickDownColor:downColor};
}

export function canvasOptions(settings) {
  const {background,text,grid,border} = palette(settings);
  return {autoSize:true, localization:{locale:'en-US'},
    layout:{background:{type:ColorType.Solid,color:background},textColor:text},
    grid:{vertLines:{color:grid},horzLines:{color:grid}},
    rightPriceScale:{borderColor:border}, timeScale:{timeVisible:true,borderColor:border}};
}

export async function indicativeHistory(symbol, interval, signal) {
  const query = new URLSearchParams({interval, limit:'1000'});
  const data = await feedRequest(encodeURIComponent(symbol) + '/ohlc?' + query, signal);
  const byTime = new Map();
  for (const row of data.bars ?? []) {
    const time = Date.parse(row.openTime) / 1000;
    const bar = {time,open:Number(row.open),high:Number(row.high),low:Number(row.low),close:Number(row.close)};
    if (Number.isFinite(time) && [bar.open,bar.high,bar.low,bar.close].every(v => Number.isFinite(v) && v > 0)) byTime.set(time,bar);
  }
  return [...byTime.values()].sort((a,b) => a.time - b.time);
}

export function addAverages(chart, settings) {
  const studies = [];
  if (settings.sma) studies.push({period:20, color:'#d78719', title:'SMA 20', exponential:false});
  if (settings.ema) studies.push({period:50, color:'#8662cc', title:'EMA 50', exponential:true});
  for (const study of studies) study.line = chart.addSeries(LineSeries, {
    color:study.color,lineWidth:2,title:study.title,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,
  });
  return bars => {
    for (const {period,line,exponential} of studies) {
      let sum = 0, previous;
      const points = [];
      for (let i=0; i<bars.length; i++) {
        sum += bars[i].close;
        if (i >= period) sum -= bars[i-period].close;
        if (i < period-1) continue;
        previous = exponential && previous !== undefined ? previous + 2/(period+1)*(bars[i].close-previous) : sum/period;
        points.push({time:bars[i].time,value:previous});
      }
      line.setData(points);
    }
  };
}

export function mountReplay(dialog, settings, symbol, interval, loadHistory, source) {
  const find = id => dialog.querySelector('#' + id);
  const host = find('replay-chart'), state = find('replay-state'), slider = find('replay-position');
  const play = find('replay-play'), step = find('replay-step'), retry = find('replay-retry');
  const abort = new AbortController();
  let timer, bars = [], chart;
  host.replaceChildren();
  find('replay-source').textContent = symbol + ' · ' + interval + ' · ' + source;
  state.textContent = 'Loading historical candles…';
  slider.disabled = play.disabled = step.disabled = true;
  retry.hidden = true;
  play.textContent = 'Play';
  function pause() { clearInterval(timer); timer = null; play.textContent = 'Play'; }
  function close() { pause(); abort.abort(); chart?.remove(); host.replaceChildren(); }
  dialog.addEventListener('close', close, {once:true});
  async function start() {
    retry.hidden = true;
    state.textContent = 'Loading historical candles…';
    try {
      bars = await loadHistory(abort.signal);
      if (abort.signal.aborted) return;
      if (bars.length < 2) throw Error('At least two historical candles are needed.');
      chart = createChart(host, canvasOptions(settings));
      const series = chart.addSeries(CandlestickSeries, candleStyle(settings));
      const averages = addAverages(chart, settings);
      slider.max = String(bars.length);
      slider.value = String(Math.min(Math.max(1,bars.length-40),Math.ceil(bars.length*0.8)));
      slider.disabled = false;
      function draw() {
        const count = Number(slider.value);
        const section = bars.slice(0,count);
        series.setData(section); averages(section);
        chart.timeScale().setVisibleLogicalRange({from:Math.max(-1,count-65),to:count+3});
        state.textContent = count + ' / ' + bars.length + ' · ' + new Date(section.at(-1).time*1000).toLocaleString();
        play.disabled = step.disabled = count >= bars.length;
        if (play.disabled) pause();
      }
      function advance() { slider.value = String(Math.min(bars.length,Number(slider.value)+1)); draw(); }
      slider.oninput = () => { pause(); draw(); };
      step.onclick = advance;
      play.onclick = () => {
        if (timer) { pause(); return; }
        play.textContent = 'Pause'; timer = setInterval(advance,700);
      };
      draw();
    } catch (error) {
      if (abort.signal.aborted) return;
      state.textContent = 'Replay history unavailable. ' + error.message;
      retry.hidden = false;
    }
  }
  retry.onclick = start;
  void start();
}
