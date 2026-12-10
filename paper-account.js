const tolerance = 1e-8;

export const starter = { cash: 10000, realized: 0, positions: [], pending: [], history: [] };

export function restoreAccount(saved) {
  const account = { ...structuredClone(starter), ...saved };
  if (Array.isArray(saved?.positions)) return account;
  account.pending = account.pending.map(order => order.side === 'sell' ? { ...order, reduceOnly: true } : order);
  const units = Number(saved?.units);
  const entry = Number(saved?.cost) / units;
  if (!(units > 0 && entry > 0)) return account;
  let available = units;
  for (const [index, exit] of (saved.exits || []).entries()) {
    const quantity = Math.min(available, exit.quantity);
    if (!(quantity > tolerance)) continue;
    account.positions.push({ ...exit, id: exit.id || 'legacy-' + index, side: 'buy', quantity, entry, margin: entry * quantity });
    available -= quantity;
  }
  if (available > tolerance) account.positions.push({
    id: 'legacy-unprotected', side: 'buy', quantity: available, entry, margin: entry * available,
  });
  return account;
}

export function executionPrice(side, quote) {
  return side === 'buy' ? quote.ask : quote.bid;
}

export function exitPrice(position, quote) {
  return position.side === 'buy' ? quote.bid : quote.ask;
}

export function profit(position, price) {
  const direction = position.side === 'buy' ? 1 : -1;
  return (price - position.entry) * position.quantity * direction;
}

export function requiredMargin(price, quantity) {
  return price * quantity * 0.1;
}

export function validateExits(side, { take, stop }, reference) {
  const buy = side === 'buy';
  if (take != null && (!Number.isFinite(take) || take <= 0 || (buy ? take <= reference : take >= reference))) {
    throw Error('Take profit must be ' + (buy ? 'above' : 'below') + ' ' + reference + '.');
  }
  if (stop != null && (!Number.isFinite(stop) || stop <= 0 || (buy ? stop >= reference : stop <= reference))) {
    throw Error('Stop loss must be ' + (buy ? 'below' : 'above') + ' ' + reference + '.');
  }
}

function addHistory(account, fill) {
  account.history.unshift(fill);
  account.history.length = Math.min(100, account.history.length);
}

export function openPosition(account, order, quote, time = Date.now()) {
  if (!Number.isFinite(order.quantity) || order.quantity <= 0) throw Error('Enter a positive volume.');
  const entry = executionPrice(order.side, quote);
  const position = {
    id: order.id, side: order.side, entry, quantity: order.quantity, lots: order.lots,
    take: order.exits?.take ?? null, stop: order.exits?.stop ?? null, time,
    margin: requiredMargin(entry, order.quantity),
  };
  if (!Number.isFinite(position.margin) || position.margin > account.cash + tolerance) throw Error('Insufficient available demo margin.');
  validateExits(position.side, position, entry);
  validateExits(position.side, position, exitPrice(position, quote));
  account.cash -= position.margin;
  account.positions.push(position);
  addHistory(account, { side: position.side, quantity: position.quantity, price: entry, time, reason: 'Opened' });
  return position;
}

export function closePosition(account, position, quote, reason, time = Date.now(), quantity = position.quantity) {
  const price = exitPrice(position, quote);
  const margin = position.margin * (quantity / position.quantity);
  const pnl = profit({ ...position, quantity }, price);
  account.cash += margin + pnl;
  account.realized += pnl;
  account.positions = account.positions.flatMap(item => {
    if (item.id !== position.id) return [item];
    if (item.quantity - quantity < tolerance) return [];
    return [{ ...item, quantity: item.quantity - quantity, margin: item.margin - margin,
      lots: item.lots == null ? undefined : item.lots * (1 - quantity / item.quantity) }];
  });
  addHistory(account, {
    side: position.side === 'buy' ? 'sell' : 'buy', quantity, entry: position.entry, price, time, reason, pnl,
  });
}

function fillLegacySell(account, order, quote, time) {
  const longs = account.positions.filter(position => position.side === 'buy');
  if (longs.reduce((sum, position) => sum + position.quantity, 0) + tolerance < order.quantity) {
    throw Error('Quantity exceeds your existing long positions.');
  }
  let remaining = order.quantity;
  for (const position of longs) {
    if (remaining <= tolerance) break;
    const quantity = Math.min(remaining, position.quantity);
    closePosition(account, position, quote, 'Pending exit', time, quantity);
    remaining -= quantity;
  }
}

export function settleQuote(account, quote, time) {
  const closed = [];
  const opened = [];
  const rejected = [];
  for (const position of account.positions) {
    const price = exitPrice(position, quote);
    const buy = position.side === 'buy';
    const stop = position.stop && (buy ? price <= position.stop : price >= position.stop);
    const take = position.take && (buy ? price >= position.take : price <= position.take);
    if (!stop && !take) continue;
    const reason = stop ? 'Stop loss' : 'Take profit';
    closePosition(account, position, quote, reason, time);
    closed.push(reason);
  }
  account.pending = account.pending.filter(order => {
    const fillsBelow = (order.type === 'limit') === (order.side === 'buy');
    const price = executionPrice(order.side, quote);
    if (fillsBelow ? price > order.trigger : price < order.trigger) return true;
    try {
      if (order.reduceOnly) {
        fillLegacySell(account, order, quote, time);
        closed.push('Pending exit');
      } else opened.push(openPosition(account, order, quote, time));
    }
    catch (error) {
      rejected.push(error.message);
      addHistory(account, { side: order.side, quantity: order.quantity, price, time, reason: 'Rejected: ' + error.message });
    }
    return false;
  });
  return { closed, opened, rejected };
}
