const terminal = '/tradingpro-tradingpro-staging-auth/';

export function onRequest({request}) {
  const url = new URL(request.url);
  const destination = new URL(terminal + url.search, url);
  destination.searchParams.set('guest', '1');
  return new Response(null, {
    status:302,
    headers:{Location:destination.href, 'Cache-Control':'private, no-store'}
  });
}
