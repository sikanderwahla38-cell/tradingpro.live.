const base = 'https://biquote.io/api/';

export async function feedRequest(path, signal) {
  const response = await fetch(base + path, {cache:'no-store', signal});
  if (!response.ok) throw Error('TradingPRO quote or history unavailable');
  return response.json();
}

export function feedCode(symbol) {
  const code = symbol.split(':').at(-1);
  return ({DJI:'US30', NDX:'NAS100'})[code] || code;
}
