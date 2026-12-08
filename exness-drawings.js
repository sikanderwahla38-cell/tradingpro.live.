const tools = [
  ['cursor', 'Pointer', '↖'],
  ['trend', 'Trend line', '╱'],
  ['horizontal', 'Horizontal line', '─'],
  ['vertical', 'Vertical line', '│'],
  ['rectangle', 'Rectangle', '□'],
  ['fibonacci', 'Fibonacci retracement', 'Fib'],
];
const toolsById = new Map(tools.map(([id, label]) => [id, label]));
const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const singlePoint = type => type === 'horizontal' || type === 'vertical';

function readDrawings(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(saved)) return [];
    const validPoint = point => Number.isFinite(point?.time) && Number.isFinite(point?.price);
    return saved.filter(drawing => toolsById.has(drawing?.type) && drawing.type !== 'cursor' &&
      validPoint(drawing.start) && validPoint(drawing.end));
  } catch {
    return [];
  }
}

function line(context, x1, y1, x2, y2) {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

function paintDrawing(context, width, height, {type, start, end}, preview) {
  const hasX = typeof start.x === 'number' && typeof end.x === 'number';
  const hasY = typeof start.y === 'number' && typeof end.y === 'number';
  if ((type === 'horizontal' && !hasY) || (type === 'vertical' && !hasX) ||
      (!singlePoint(type) && !(hasX && hasY))) return;

  context.save();
  context.lineWidth = 1.5;
  context.strokeStyle = '#215dcc';
  context.fillStyle = '#1e4d9e';
  if (preview) context.setLineDash([4, 4]);

  switch (type) {
    case 'horizontal':
      line(context, 0, start.y, width, start.y);
      break;
    case 'vertical':
      line(context, start.x, 0, start.x, height);
      break;
    case 'trend':
      line(context, start.x, start.y, end.x, end.y);
      break;
    case 'rectangle': {
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const w = Math.abs(end.x - start.x);
      const h = Math.abs(end.y - start.y);
      context.fillStyle = '#3975df24';
      context.fillRect(x, y, w, h);
      context.strokeRect(x, y, w, h);
      break;
    }
    case 'fibonacci': {
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      context.font = '11px system-ui';
      for (const ratio of levels) {
        const y = start.y + ratio * (end.y - start.y);
        line(context, left, y, right, y);
        context.fillText((ratio * 100).toFixed(ratio === 0 || ratio === 1 || ratio === 0.5 ? 0 : 1) + '%',
          Math.max(2, left + 4), y - 3);
      }
      break;
    }
  }
  context.restore();
}

export function addExnessDrawings(area, chart, candles, symbol, interval, showToolbar) {
  const key = 'owner-exness-drawings:' + symbol + ':' + interval;
  const drawings = readDrawings(key);
  const buttons = new Map();
  let active = 'cursor';
  let start;
  let pointer;
  let requestUpdate = () => {};
  let coordinates = [];

  function pointCoordinates(point) {
    return {
      x: chart.timeScale().timeToCoordinate(point.time),
      y: candles.priceToCoordinate(point.price),
    };
  }

  const renderer = {
    draw(target) {
      target.useMediaCoordinateSpace(({context, mediaSize}) => {
        for (const drawing of coordinates) {
          paintDrawing(context, mediaSize.width, mediaSize.height, drawing, drawing.preview);
        }
      });
    },
  };
  const view = { zOrder: () => 'top', renderer: () => renderer };
  const primitive = {
    attached(event) { requestUpdate = event.requestUpdate; },
    detached() { requestUpdate = () => {}; },
    updateAllViews() {
      const preview = start && pointer ? [{type:active, start, end:pointer, preview:true}] : [];
      coordinates = [...drawings, ...preview].map(drawing => ({
        ...drawing, start:pointCoordinates(drawing.start), end:pointCoordinates(drawing.end),
      }));
    },
    paneViews: () => [view],
  };
  candles.attachPrimitive(primitive);

  if (!showToolbar) return () => candles.detachPrimitive(primitive);

  const toolbar = document.createElement('div');
  toolbar.className = 'exness-drawing-tools';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Chart drawing tools');
  const status = document.createElement('div');
  status.className = 'exness-drawing-status';
  status.setAttribute('role', 'status');
  area.classList.add('exness-drawings');
  area.append(toolbar, status);

  function activate(type) {
    active = type;
    start = pointer = undefined;
    area.classList.toggle('is-drawing', type !== 'cursor');
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(type === id));
    status.textContent = type === 'cursor' ? '' : toolsById.get(type) +
      (singlePoint(type) ? ' · Select a point' : ' · Select the first point');
    requestUpdate();
  }

  function addButton(label, glyph, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.textContent = glyph;
    button.addEventListener('click', handler);
    toolbar.append(button);
    return button;
  }

  for (const [id, label, glyph] of tools) buttons.set(id, addButton(label, glyph, () => activate(id)));

  function save() {
    try { localStorage.setItem(key, JSON.stringify(drawings)); }
    catch { status.textContent = 'This browser could not save chart drawings.'; }
    undo.disabled = drawings.length === 0;
    requestUpdate();
  }

  const undo = addButton('Remove last drawing', '↶', () => {
    drawings.pop();
    activate('cursor');
    save();
  });
  undo.disabled = drawings.length === 0;
  activate('cursor');

  function chartPoint(event) {
    if (!event.point || typeof event.time !== 'number') return;
    const price = candles.coordinateToPrice(event.point.y);
    if (Number.isFinite(price)) return {time:event.time, price};
  }

  function place(event) {
    if (active === 'cursor') return;
    const point = chartPoint(event);
    if (!point) return;
    if (!singlePoint(active) && !start) {
      start = point;
      status.textContent = toolsById.get(active) + ' · Select the second point';
      return;
    }
    drawings.push({type:active, start:start || point, end:point});
    activate('cursor');
    save();
  }

  function move(event) {
    if (!start) return;
    pointer = chartPoint(event);
    requestUpdate();
  }

  function cancel(event) {
    if (event.key === 'Escape' && active !== 'cursor') activate('cursor');
  }

  chart.subscribeClick(place);
  chart.subscribeCrosshairMove(move);
  document.addEventListener('keydown', cancel);
  return () => {
    chart.unsubscribeClick(place);
    chart.unsubscribeCrosshairMove(move);
    document.removeEventListener('keydown', cancel);
    candles.detachPrimitive(primitive);
  };
}
