const terminal = '/tradingpro-tradingpro-staging-auth/';
const feedCookie = '__Host-tradingpro_owner_feed=';

export function onRequest({request}) {
  const url = new URL(request.url);
  const saved = (request.headers.get('Cookie') || '').split(';')
    .map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(feedCookie))
    ?.slice(feedCookie.length);

  const path = saved === 'tradingview' ? '/markets' : terminal;
  const destination = new URL(path + url.search, url);
  if (saved === 'exness') destination.searchParams.set('guest', '1');
  return new Response(null, {
    status:302,
    headers:{Location:destination.href, 'Cache-Control':'private, no-store'}
  });
}
