const publicBuild = 'https://tradingpro-web.pages.dev';
const terminal = '/tradingpro-tradingpro-staging-auth/';

export async function onRequest({request}) {
  const url = new URL(request.url);
  const {method} = request;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed', {status:405, headers:{Allow:'GET, HEAD'}});
  }
  if (url.pathname === terminal.slice(0, -1)) {
    return Response.redirect(new URL(terminal + url.search, url), 302);
  }
  if (!url.pathname.startsWith(terminal)) return new Response('Not found', {status:404});

  // Request only the public frontend. Sign-in and market data stay on the owner site's API routes.
  const headers = new Headers();
  for (const name of ['accept', 'if-none-match', 'if-modified-since', 'range']) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  }

  try {
    const upstream = await fetch(publicBuild + url.pathname + url.search, {method, headers, redirect:'manual'});
    const location = upstream.headers.get('Location');
    if (location) {
      const target = new URL(location, publicBuild + url.pathname);
      if (target.origin !== publicBuild || !target.pathname.startsWith(terminal)) {
        return new Response('Unexpected terminal redirect', {status:502});
      }
      return Response.redirect(new URL(target.pathname + target.search + target.hash, url), upstream.status);
    }
    const response = new Response(upstream.body, upstream);
    response.headers.delete('Set-Cookie');
    if (method === 'GET' && response.ok && response.headers.get('Content-Type')?.includes('text/html')) {
      response.headers.delete('ETag');
      return new HTMLRewriter().on('head', {
        element(head) {
          head.append('<script defer src="/owner-feed-switch.js?v=chart-mode-buttons"></script>', {html:true});
        }
      }).transform(response);
    }
    return response;
  } catch {
    return new Response('TradingPRO terminal is temporarily unavailable', {status:502});
  }
}
