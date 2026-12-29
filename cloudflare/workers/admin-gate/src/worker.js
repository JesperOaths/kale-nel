const ADMIN_HOST = 'admin.kalenel.nl';
const PUBLIC_HOST = 'kalenel.nl';
const HOME_HOST = 'home.kalenel.nl';
const HOME_SESSION_COOKIE = '__Host-kalenel_home_session';
const HOME_OAUTH_COOKIE = '__Host-kalenel_home_oauth';
const HOME_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const HOME_HANDOFF_TTL_SECONDS = 45;
const HOME_ORIGIN_FRESH_SECONDS = 180;
const HOME_ORIGIN_CACHE_TTL_MS = 20_000;
const HOME_ORIGIN_TUNNEL_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;
const HOME_ORIGIN_INSTANCE_RE = /^[a-f0-9]{32,64}$/i;
const HOME_ORIGIN_READ_HEADER = 'X-Kalenel-Home-Read-Token';
const HOME_INTROSPECTION_HEADER = 'X-Kalenel-Home-Introspection';
const HOME_GATEWAY_SESSION_HEADER = 'X-Kalenel-Home-Session';
const HOME_GATEWAY_CLIENT_IP_HEADER = 'X-Kalenel-Client-IP';
const HOME_GATEWAY_ORIGIN_SECRET_HEADER = 'X-Kalenel-Origin-Secret';
const HSTS_HEADER_VALUE = 'max-age=31536000; includeSubDomains';
// Visible version is the single site-wide release number, not this Worker's build identifier.
const SITE_VERSION = 'v817';
const SESSION_COOKIE = '__Host-kalenel_admin_session';
const OAUTH_COOKIE = '__Host-kalenel_admin_oauth';
const ATTEMPT_COOKIE = '__Host-kalenel_admin_attempts';
const SECURITY_COOKIE = '__Secure-kalenel_security_session';
const STAAL_COOKIE = '__Secure-kalenel_staal_session';
const STAAL_ORIGIN_BASE = 'https://staal-origin.kalenel.nl';
const STAAL_ORIGIN_SECRET_HEADER = 'X-Staal-Origin-Secret';
const SECURITY_MEDIA_COOKIE = '__Host-kalenel_security_media';
const SECURITY_MEDIA_TTL_SECONDS = 15 * 60;
const SUPABASE_URL = 'https://uiqntazgnrxwliaidkmy.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_rBDv3k3BWdnQZMDi2hjfuA_76FVf_wA';
const SECURITY_MEDIA_SESSION_URL = `${SUPABASE_URL}/functions/v1/c720p-security-media?action=session`;
const SECURITY_MEDIA_PROXY_URL = `${SUPABASE_URL}/functions/v1/c720p-security-relay`;
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_TTL_SECONDS = 10 * 60;
const ATTEMPT_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_ATTEMPTS = 8;
const SECURITY_LOGIN_UPSTREAM_TIMEOUT_MS = 9000;
const SECURITY_MEDIA_SESSION_TIMEOUT_MS = 12000;
const ADMIN_AUTH_PROXY_PATH = '/api/admin-auth-v845';
const ADMIN_SESSION_PROXY_PATH = '/api/admin-session';
const ADMIN_PROXY_TIMEOUT_MS = 6500;
const ADMIN_SESSION_RPC_ALLOWLIST = new Set([
  'admin_check_session',
  'admin_issue_trusted_device_v844',
  'admin_resume_trusted_device_v844',
  'admin_forget_trusted_device_v844'
]);
const ADMIN_BUILD = 'v861-page-version-watermark';
const ADMIN_PAGE_VERSION = SITE_VERSION;
// Public bootstraps have independent cache identities. They must not inherit
// ADMIN_BUILD or a stale public HTML shell can survive an unrelated admin deploy.
const PUBLIC_AUTH_ORIGIN_BUILD = '20261002-login-static-r17';
const PUBLIC_SHOP_ORIGIN_BUILD = '20261002-shop-static-r13';
const PUBLIC_LEAGUE_ORIGIN_BUILD = '20261002-league-public-r4';
const PUBLIC_BOOBS_ORIGIN_BUILD = '20261007-boobs-public-r1';
const PUBLIC_PRUTSTER_ORIGIN_BUILD = '20261221-prutster-r4';
const PUBLIC_CRITICAL_ASSET_BUILD = '20261002-worker-bundle-first-r2';
const PRUTSTER_WORKER_SECRET_HEADER = 'X-Prutster-Worker-Secret';
const PRUTSTER_DO_NAME = 'prutster-s21-v1';
const PRUTSTER_MAX_AUDIO_BYTES = 2_621_440;
const PRUTSTER_MAX_CLIENT_BODY_BYTES = 8192;
const PUBLIC_LOGIN_BOOTSTRAP_ASSETS = new Set([
  '/login.html',
  '/gejast-config.js',
  '/gejast-mobile-route-fixes-v583.js',
  '/gejast-mobile-foundation-v583.js',
  '/gejast-login-names-static.js',
  '/gejast-login-names-fallback.js',
  '/gejast-account-runtime.js',
  '/logo-small.png',
  '/site-bg-desktop.webp',
  '/VERSION'
]);

const PROTECTED_PUBLIC_PATTERNS = [
  /^\/admin[^/]*\.html$/i,
  /^\/admin[-_][^/]*\.js$/i,
  /^\/admin\.js$/i,
  /^\/gejast-admin[^/]*\.js$/i,
  /^\/gejast-push-admin-source\.js$/i,
  /^\/drinks_admin\.html$/i,
  /^\/familie_admin\.html$/i,
  /^\/match_control\.html$/i,
  /^\/match_swap\.html$/i,
  /^\/[^/]*_vault\.html$/i,
  /^\/vault\.html$/i,
  /^\/familie\/admin\.html$/i,
  /^\/repo\/admin[^/]*\.html$/i,
  /^\/admin-dev\.html$/i,
  /^\/admin_v60_orig\.html$/i,
  /^\/[^/]*_orig\.html$/i,
  /^\/[^/]*\.(md|txt|sql|patch)$/i,
  /^\/mnt(?:\/|$)/i,
  /^\/deployment_forensics_v761(?:\/|$)/i,
  /^\/sql(?:\/|$)/i
];

const PUBLIC_ALLOWED = new Set([
  '/', '/index.html', '/home.html', '/login.html', '/request.html', '/activate.html', '/invite.html'
]);
const PUBLIC_AUTH_ENTRY_DOCUMENTS = new Set(['/home.html','/login.html','/request.html','/activate.html','/invite.html']);
function isLeaguePublicPath(pathname) {
  const p = String(pathname || '');
  return p === '/league' || p === '/league/' || p.startsWith('/league/');
}
function isLeagueDocument(pathname) {
  return pathname === '/league' || pathname === '/league/' || pathname === '/league/index.html';
}
function isBoobsPublicPath(pathname) {
  const p = String(pathname || '');
  return p === '/boobs' || p === '/boobs/' || p.startsWith('/boobs/');
}
function isBoobsDocument(pathname) {
  return pathname === '/boobs' || pathname === '/boobs/' || pathname === '/boobs/index.html';
}
function criticalPublicAssetPath(pathname) {
  const p=String(pathname||'');
  if(p==='/shop') return '/shop/';
  if(p==='/league') return '/league/';
  if(p==='/prutster') return '/prutster/';
  if(p==='/shop/' || p==='/shop/index.html') return '/shop/index.html';
  if(p==='/league/' || p==='/league/index.html') return '/league/index.html';
  if(p==='/prutster/' || p==='/prutster/index.html') return '/prutster/index.html';
  if(p.startsWith('/shop/') || p.startsWith('/league/')) return p;
  if(p.startsWith('/prutster/') && !p.startsWith('/prutster/api/')) return p;
  if(PUBLIC_LOGIN_BOOTSTRAP_ASSETS.has(p)) return p;
  return '';
}
function publicCriticalDocument(pathname) {
  const p=String(pathname||'');
  return p==='/login.html' || p==='/shop/' || p==='/shop/index.html' || isLeagueDocument(p) || p==='/prutster/' || p==='/prutster/index.html';
}
async function publicBundledFirstResponse(request, env, url) {
  const method=String(request.method||'GET').toUpperCase();
  const mapped=criticalPublicAssetPath(url.pathname);
  if(!mapped || (method!=='GET'&&method!=='HEAD')) return null;
  if(mapped==='/shop/' || mapped==='/league/' || mapped==='/prutster/') return canonicalRedirect(mapped);
  if(!env.ASSETS || typeof env.ASSETS.fetch!=='function') return null;
  const assetUrl=new URL(url.toString());
  assetUrl.pathname=mapped;
  assetUrl.search='';
  const assetRequest=new Request(assetUrl.toString(),{method,headers:request.headers,redirect:'manual'});
  let response=null;
  try{response=await env.ASSETS.fetch(assetRequest);}catch(_){return null;}
  if(!response || response.status===404) return null;
  const headers=new Headers(response.headers);
  applyPublicSecurityHeaders(headers);
  const documentResponse=publicCriticalDocument(url.pathname);
  if(documentResponse){
    headers.set('Cache-Control','no-store, max-age=0, must-revalidate');
    headers.set('Pragma','no-cache');
    headers.delete('Age');
  }else{
    headers.set('Cache-Control','public, max-age=300, stale-while-revalidate=60');
  }
  headers.set('X-Kalenel-Public-Source','worker-assets');
  headers.set('X-Kalenel-Public-Build',PUBLIC_CRITICAL_ASSET_BUILD);
  return new Response(method==='HEAD'?null:response.body,{status:response.status,statusText:response.statusText,headers});
}
async function publicOriginResponse(request, url, { noStore = false, cacheBustKey = '', cacheBustValue = ADMIN_BUILD } = {}) {
  const method = String(request.method || 'GET').toUpperCase();
  const originUrl = new URL(url.toString());
  if (noStore && cacheBustKey) originUrl.searchParams.set(cacheBustKey, String(cacheBustValue || ADMIN_BUILD));
  // Every public GET/HEAD is rebuilt bodyless. Never clone or reuse the incoming
  // Request stream just to proxy a static asset/document.
  const originRequest = (method === 'GET' || method === 'HEAD')
    ? new Request(originUrl.toString(), { method, headers: request.headers, redirect: 'manual' })
    : request;
  const response = noStore
    ? await fetch(originRequest, { cf: { cacheEverything: false, cacheTtl: 0 } })
    : await fetch(originRequest);
  // Forward the origin response stream exactly once. HEAD remains bodyless.
  const headers = new Headers(response.headers);
  applyPublicSecurityHeaders(headers);
  if (noStore) {
    headers.set('Cache-Control', 'no-store, max-age=0, must-revalidate');
    headers.set('Pragma', 'no-cache');
    headers.delete('Age');
  }
  return new Response(method === 'HEAD' ? null : response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env, ctx) {
    try {
      if (!isSafeRawUrl(request.url)) return notFound();
      const url = new URL(request.url);
      if (url.protocol === 'http:') {
        const target = new URL(url.toString());
        target.protocol = 'https:';
        return new Response(null, {
          status: 308,
          headers: secureHeaders({
            Location: target.toString(),
            'Cache-Control': 'no-store'
          })
        });
      }
      if (url.hostname === HOME_HOST) {
        return await handleHomeHost(request, env, url);
      }
      if (url.hostname === PUBLIC_HOST || url.hostname === `www.${PUBLIC_HOST}`) {
        return await handlePublicApex(request, env, url);
      }
      if (url.hostname !== ADMIN_HOST) return notFound();
      return await handleAdminHost(request, env, url);
    } catch (error) {
      return failClosed(error);
    }
  }
};

async function handlePublicApex(request, env, url) {
  if (!isSafePath(url.pathname)) return notFound();
  if (url.pathname.startsWith('/_prutster/worker/')) return await handlePrutsterWorker(request, env, url);
  if (url.pathname.startsWith('/prutster/api/')) return await handlePrutsterClientApi(request, env, url);
  if (isSecurityPath(url.pathname)) return await handlePublicSecurity(request, env, url);
  if (isStaalPath(url.pathname)) return await handlePublicStaal(request, env, url);

  // Critical public bootstraps are served from the Worker's own static bundle first.
  // This keeps login-name rendering, shop first paint, and every /league/** resource
  // independent of transient Supabase/origin latency and avoids proxying request bodies.
  const bundled=await publicBundledFirstResponse(request,env,url);
  if(bundled)return bundled;

  if (url.pathname === '/prutster' && (request.method === 'GET' || request.method === 'HEAD')) {
    return canonicalRedirect('/prutster/');
  }
  if (url.pathname.startsWith('/prutster/')) {
    const freshDoc = (request.method === 'GET' || request.method === 'HEAD') && (url.pathname === '/prutster/' || url.pathname === '/prutster/index.html');
    return await publicOriginResponse(request, url, { noStore: freshDoc, cacheBustKey: freshDoc ? '__kalenel_prutster_public' : '', cacheBustValue: PUBLIC_PRUTSTER_ORIGIN_BUILD });
  }

  // League/Bruisienator is intentionally public. This fallback remains ahead of
  // protected-pattern routing so a missing bundled asset can never turn into a login gate.
  if (isLeaguePublicPath(url.pathname)) {
    const freshDocument = (request.method === 'GET' || request.method === 'HEAD') && isLeagueDocument(url.pathname);
    return await publicOriginResponse(request, url, { noStore: freshDocument, cacheBustKey: freshDocument ? '__kalenel_league_public' : '', cacheBustValue: PUBLIC_LEAGUE_ORIGIN_BUILD });
  }

  // The /boobs quiz is intentionally public and has its own server-side
  // one-attempt-per-IP boundary. It must never inherit the player login gate.
  if (isBoobsPublicPath(url.pathname)) {
    const freshDocument = (request.method === 'GET' || request.method === 'HEAD') && isBoobsDocument(url.pathname);
    return await publicOriginResponse(request, url, { noStore: freshDocument, cacheBustKey: freshDocument ? '__kalenel_boobs_public' : '', cacheBustValue: PUBLIC_BOOBS_ORIGIN_BUILD });
  }

  if (!isProtectedPublicPath(url.pathname)) {
    const isShopDocument = (request.method === 'GET' || request.method === 'HEAD')
      && (url.pathname === '/shop/' || url.pathname === '/shop/index.html');
    const isAuthEntryDocument = (request.method === 'GET' || request.method === 'HEAD')
      && PUBLIC_AUTH_ENTRY_DOCUMENTS.has(url.pathname);

    if (!isShopDocument && !isAuthEntryDocument) {
      return await publicOriginResponse(request, url);
    }

    return await publicOriginResponse(request, url, {
      noStore: true,
      cacheBustKey: isShopDocument ? '__kalenel_origin_build' : '__kalenel_public_boot',
      cacheBustValue: isShopDocument ? PUBLIC_SHOP_ORIGIN_BUILD : PUBLIC_AUTH_ORIGIN_BUILD
    });
  }
  const target = new URL(url.pathname + url.search, `https://${ADMIN_HOST}`);
  return new Response(null, {
    status: 302,
    headers: secureHeaders({
      Location: target.toString(),
      'Cache-Control': 'no-store'
    })
  });
}


function isStaalPath(pathname) { return pathname === '/staal' || pathname.startsWith('/staal/'); }
function staalPageReturnTo() { return '/staal/'; }
function isStaalReturnTo(value) {
  const path = String(value || '').split('?', 1)[0];
  return path === '/staal' || path === '/staal/';
}

async function handlePublicStaal(request, env, url) {
  const method = String(request.method || 'GET').toUpperCase();
  if (url.hostname === `www.${PUBLIC_HOST}`) {
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed();
    return canonicalRedirect(`https://${PUBLIC_HOST}${url.pathname}${url.search || ''}`);
  }
  if (url.pathname === '/staal') {
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed();
    return canonicalRedirect(`/staal/${url.search || ''}`);
  }

  const outer = await readSignedCookie(request, env, STAAL_COOKIE);
  if (!outer || outer.kind !== 'staal-session' || outer.exp <= now() || !isAllowedGithubAccount(env, outer.github)) {
    const accept = request.headers.get('Accept') || '';
    const isDoc = url.pathname === '/staal/' || url.pathname.endsWith('.html') || accept.includes('text/html');
    if ((method === 'GET' || method === 'HEAD') && isDoc) {
      const target = new URL('/login', `https://${ADMIN_HOST}`);
      target.searchParams.set('return_to', staalPageReturnTo());
      return new Response(null, { status: 302, headers: secureHeaders({ Location: target.toString(), 'Cache-Control': 'no-store' }) });
    }
    return securityJson({ ok: false, error: 'github_session_required' }, 401);
  }

  if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
    return new Response('Method not allowed', {
      status: 405,
      headers: securityResponseHeaders({ Allow: 'GET, HEAD, POST', 'Content-Type': 'text/plain; charset=utf-8' })
    });
  }

  if (method === 'POST') {
    const origin = request.headers.get('Origin') || '';
    if (origin && origin !== `https://${PUBLIC_HOST}`) {
      return securityJson({ ok: false, error: 'origin_forbidden' }, 403);
    }
  }

  const originSecret = trimWrappedSecret(env?.STAAL_ORIGIN_SECRET);
  if (originSecret.length < 32) {
    return securityJson({ ok: false, error: 'staal_origin_unconfigured' }, 503);
  }

  const upstreamHeaders = new Headers();
  for (const name of ['Accept', 'Accept-Language', 'Content-Type', 'Range', 'If-Range', 'If-None-Match', 'If-Modified-Since', 'User-Agent']) {
    const value = request.headers.get(name);
    if (value) upstreamHeaders.set(name, value);
  }
  upstreamHeaders.set(STAAL_ORIGIN_SECRET_HEADER, originSecret);
  upstreamHeaders.set('X-Forwarded-Proto', 'https');
  upstreamHeaders.set('X-Forwarded-Host', PUBLIC_HOST);

  const targetUrl = new URL(url.pathname + url.search, STAAL_ORIGIN_BASE);
  let upstream;
  try {
    upstream = await fetch(targetUrl.toString(), {
      method,
      headers: upstreamHeaders,
      body: method === 'POST' ? request.body : undefined,
      redirect: 'manual',
      cf: { cacheEverything: false, cacheTtl: 0 }
    });
  } catch {
    return securityJson({ ok: false, error: 'staal_origin_unavailable' }, 502);
  }

  const outHeaders = new Headers();
  for (const name of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified', 'Content-Disposition', 'Location']) {
    const value = upstream.headers.get(name);
    if (value) outHeaders.set(name, value);
  }
  const location = outHeaders.get('Location');
  if (location) {
    try {
      const resolved = new URL(location, STAAL_ORIGIN_BASE);
      if (resolved.origin === STAAL_ORIGIN_BASE) {
        outHeaders.set('Location', `https://${PUBLIC_HOST}${resolved.pathname}${resolved.search}${resolved.hash}`);
      }
    } catch {}
  }

  outHeaders.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
  outHeaders.set('Cache-Control', 'private, no-store, max-age=0');
  outHeaders.set('Pragma', 'no-cache');
  outHeaders.set('X-Content-Type-Options', 'nosniff');
  outHeaders.set('Referrer-Policy', 'same-origin');
  outHeaders.set('X-Frame-Options', 'SAMEORIGIN');
  outHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  outHeaders.set('Cross-Origin-Resource-Policy', 'same-origin');
  outHeaders.set('X-Kalenel-Staal-Gate', 'github');

  if ((outHeaders.get('Content-Type') || '').toLowerCase().includes('text/html')) {
    outHeaders.set(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
    );
  }

  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders
  });
}

async function handlePublicSecurity(request, env, url) {
  if (url.pathname === '/security') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed();
    return canonicalRedirect('/security/');
  }
  if (url.pathname === '/security/unlock') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed();
    return canonicalRedirect('/security/unlock/');
  }

  const outer = await readSignedCookie(request, env, SECURITY_COOKIE);
  if (!outer || outer.kind !== 'security-session' || outer.exp <= now() || !isAllowedGithubAccount(env, outer.github)) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const target = new URL('/login', `https://${ADMIN_HOST}`);
      target.searchParams.set('return_to', securityPageReturnTo(url.pathname));
      return new Response(null, { status: 302, headers: secureHeaders({ Location: target.toString(), 'Cache-Control': 'no-store' }) });
    }
    return securityJson({ ok: false, error: 'github_session_required' }, 401);
  }

  if (url.pathname === '/security/auth/login') {
    if (request.method !== 'POST') return securityMethodNotAllowed('POST');
    return await securityInnerLogin(request, env, outer);
  }
  if (url.pathname === '/security/auth/logout') {
    if (request.method !== 'POST') return securityMethodNotAllowed('POST');
    const headers = securityResponseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
    headers.append('Set-Cookie', expireCookie(SECURITY_MEDIA_COOKIE));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  }

  const cameraControlPost = request.method === 'POST' && /^\/security\/(?:new|s3)\/api\/control$/.test(url.pathname);
  if (request.method !== 'GET' && request.method !== 'HEAD' && !cameraControlPost) return methodNotAllowed();
  if (url.pathname === '/security/new-clips') return canonicalRedirect('/security/new-clips/');
  if (url.pathname === '/security/s3-clips') return canonicalRedirect('/security/s3-clips/');
  if (url.pathname === '/security/new-saved') return canonicalRedirect('/security/new-saved/');
  if (url.pathname === '/security/s3-saved') return canonicalRedirect('/security/s3-saved/');
  if (url.pathname === '/security/' || url.pathname === '/security/unlock/' || url.pathname === '/security/new-clips/' || url.pathname === '/security/s3-clips/' || url.pathname === '/security/new-saved/' || url.pathname === '/security/s3-saved/') {
    return await serveSecurityAsset(request, env);
  }

  const media = await readEncryptedCookie(request, env, SECURITY_MEDIA_COOKIE);
  if (!validSecurityMediaSession(env, media, outer)) {
    return securityJson({ ok: false, error: 'security_unlock_required' }, 401, true);
  }

  const upstreamPath = securityUpstreamPath(url.pathname);
  if (!upstreamPath) return notFound();
  return await proxySecurityOrigin(request, media, upstreamPath);
}


function sanitizeHomeReturnTo(value) {
  if (!value) return '/';
  try { value = decodeURIComponent(String(value)); } catch { value = String(value); }
  value = String(value).trim();
  if (/^\/\//.test(value) || /^[a-z][a-z0-9+.-]*:/i.test(value)) return '/';
  if (!value.startsWith('/')) value = '/' + value;
  const pathname = value.split('?', 1)[0];
  if (!isSafePath(pathname)) return '/';
  if (pathname.startsWith('/_home/') || pathname === '/logout' || pathname.startsWith('/oauth/') || pathname.startsWith('/home-login')) return '/';
  return value.slice(0, 500);
}

function isHomeAllowedGithubAccount(env, github) {
  const id = normalizeGithubId(github?.id);
  const login = normalizeGithubLogin(github?.login);
  const allowedIds = [
    normalizeGithubId(env.HOME_OWNER_GITHUB_ID),
    ...allowlistValues(env.HOME_APPROVED_GITHUB_IDS, normalizeGithubId),
    normalizeGithubId(env.HOME_APPROVED_GITHUB_ID)
  ].filter(Boolean);
  const allowedLogins = [
    normalizeGithubLogin(env.HOME_OWNER_GITHUB_LOGIN),
    ...allowlistValues(env.HOME_APPROVED_GITHUB_LOGINS, normalizeGithubLogin),
    normalizeGithubLogin(env.HOME_APPROVED_GITHUB_LOGIN)
  ].filter(Boolean);
  return !!(
    (id && allowedIds.some(value => constantTimeEqual(id, value))) ||
    (login && allowedLogins.some(value => constantTimeEqual(login, value)))
  );
}

async function signedTokenValue(env, value) {
  const payload = btoa(JSON.stringify(value)).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' }[m]));
  return payload + '.' + await hmac(env, payload);
}
async function readSignedTokenValue(env, raw) {
  try {
    const [payload, sig] = String(raw || '').split('.');
    if (!payload || !sig) return null;
    const expected = await hmac(env, payload);
    if (!constantTimeEqual(sig, expected)) return null;
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  } catch { return null; }
}

function homeGateHeaders(init = {}) {
  const headers = new Headers(init);
  headers.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
  headers.set('Cache-Control', 'private, no-store, max-age=0');
  headers.set('Pragma', 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self' https://admin.kalenel.nl https://home.kalenel.nl; frame-ancestors 'none'; base-uri 'none'");
  return headers;
}

function homeLoginPage(url, reason = 'session_required', status = 401) {
  const returnTo = sanitizeHomeReturnTo(url.pathname + url.search);
  const login = 'https://' + ADMIN_HOST + '/home-login?return_to=' + encodeURIComponent(returnTo);
  const body = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kalenel · Private Home Hub</title><style>body{font-family:Inter,system-ui,sans-serif;background:#080b10;color:#f5f8fb;display:grid;place-items:center;min-height:100vh;margin:0}.card{width:min(520px,calc(100vw - 36px));padding:30px;border:1px solid #65c7ff55;border-radius:20px;background:linear-gradient(145deg,#141c27,#080c12);box-shadow:0 20px 70px #0008}.eyebrow{font-size:12px;letter-spacing:.18em;color:#8fdcff;font-weight:900}h1{font-size:28px;margin:8px 0 12px}.muted{color:#aab8c7;line-height:1.55}.locks{margin:18px 0;padding:14px;border:1px solid #ffffff16;border-radius:14px;background:#ffffff08;font-size:13px;line-height:1.7}a{display:inline-block;margin-top:8px;color:#03111a;background:#8fdcff;padding:12px 17px;border-radius:12px;text-decoration:none;font-weight:900}.tiny{margin-top:16px;font-size:11px;color:#748696}</style></head><body><main class="card"><div class="eyebrow">KALENEL</div><h1>Private Home Hub</h1><p class="muted">Restricted access. Only individually approved GitHub identities can pass this outer gate.</p><div class="locks">1. Kalenel GitHub identity allowlist<br>2. Short-lived signed Home session<br>3. Home Assistant account + MFA<br>4. Security Hub relay token for camera controls and media</div><a href="' + escapeHtml(login) + '">Sign in securely with GitHub</a><div class="tiny">No public registration · Session stays signed in for 7 days · ' + escapeHtml(reason) + '</div></main></body></html>';
  return new Response(body, { status, headers: homeGateHeaders({ 'Content-Type': 'text/html; charset=utf-8' }) });
}

async function homeLogin(request, env, url) {
  requireEnv(env, ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'COOKIE_SECRET']);
  const attempts = await readAttemptCookie(request, env);
  if (attempts.count >= MAX_LOGIN_ATTEMPTS && attempts.resetAt > now()) return plain('Too many login attempts. Try again later.', 429);
  const returnTo = sanitizeHomeReturnTo(url.searchParams.get('return_to'));
  const state = randomToken(24);
  const nonce = randomToken(24);
  const oauth = { kind:'home-oauth', state, nonce, returnTo, iat:now(), exp:now()+OAUTH_TTL_SECONDS };
  const callback = 'https://' + ADMIN_HOST + '/oauth/callback';
  const github = new URL('https://github.com/login/oauth/authorize');
  github.searchParams.set('client_id', getGithubClientId(env));
  github.searchParams.set('redirect_uri', callback);
  github.searchParams.set('scope', 'read:user');
  github.searchParams.set('state', state);
  github.searchParams.set('allow_signup', 'false');
  const headers = secureHeaders({ Location: github.toString(), 'Cache-Control':'no-store' });
  headers.append('Set-Cookie', await signedCookie(env, HOME_OAUTH_COOKIE, oauth, OAUTH_TTL_SECONDS, 'Lax'));
  headers.append('Set-Cookie', await signedCookie(env, ATTEMPT_COOKIE, bumpAttempts(attempts), ATTEMPT_WINDOW_SECONDS));
  return new Response(null, { status:302, headers });
}

function clearHomeOauthAndDeny(message) {
  const headers = homeGateHeaders({ 'Content-Type':'text/plain; charset=utf-8' });
  headers.append('Set-Cookie', expireCookie(HOME_OAUTH_COOKIE));
  return new Response(message, { status:403, headers });
}

async function homeOauthCallback(request, env, oauth, state, code) {
  if (!oauth || oauth.kind !== 'home-oauth' || oauth.exp <= now() || !constantTimeEqual(state, oauth.state) || !code || code.length > 256) {
    return clearHomeOauthAndDeny('Home OAuth state mismatch or expired callback.');
  }
  const callback = 'https://' + ADMIN_HOST + '/oauth/callback';
  const tokenPayload = { code, redirect_uri: callback };
  tokenPayload[['client','id'].join('_')] = getGithubClientId(env);
  tokenPayload[['client','secret'].join('_')] = getGithubClientSecret(env);
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method:'POST',
    headers:{ Accept:'application/json','Content-Type':'application/json','User-Agent':'kalenel-home-worker' },
    body:JSON.stringify(tokenPayload)
  });
  const token = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !token.access_token || token.error) return clearHomeOauthAndDeny('GitHub OAuth token exchange failed.');
  const userRes = await fetch('https://api.github.com/user', {
    headers:{ Authorization:'Bearer ' + token.access_token, Accept:'application/vnd.github+json','User-Agent':'kalenel-home-worker' }
  });
  const github = await userRes.json().catch(() => ({}));
  if (!userRes.ok) return clearHomeOauthAndDeny('GitHub user lookup failed.');
  if (String(env.HOME_REQUIRE_GITHUB_2FA || '').trim().toLowerCase() === 'true' && github.two_factor_authentication !== true) {
    return clearHomeOauthAndDeny('GitHub two-factor authentication is required for the Home Hub.');
  }
  if (!isHomeAllowedGithubAccount(env, github)) return clearHomeOauthAndDeny('GitHub account is not approved for the Home Hub.');

  const returnTo = sanitizeHomeReturnTo(oauth.returnTo);
  const handoff = await signedTokenValue(env, {
    kind:'home-handoff',
    github:{ id:String(github.id || ''), login:String(github.login || '') },
    iat:now(), exp:now()+HOME_HANDOFF_TTL_SECONDS, nonce:oauth.nonce, returnTo
  });
  const headers = homeGateHeaders({ 'Content-Type':'text/html; charset=utf-8' });
  headers.set('Referrer-Policy', 'origin');
  headers.append('Set-Cookie', expireCookie(HOME_OAUTH_COOKIE));
  headers.append('Set-Cookie', expireCookie(ATTEMPT_COOKIE));
  const body = '<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="origin"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kalenel Home login</title></head><body><form id="handoff" method="post" action="https://' + HOME_HOST + '/_home/handoff"><input type="hidden" name="handoff" value="' + escapeHtml(handoff) + '"></form><script>document.getElementById("handoff").submit()</script><noscript><button form="handoff" type="submit">Continue to Home Hub</button></noscript></body></html>';
  return new Response(body, { status:200, headers });
}

async function homeSession(request, env) {
  const session = await readSignedCookie(request, env, HOME_SESSION_COOKIE);
  return session && session.kind === 'home-session' && session.iat <= now()+60 && session.exp > now() && isHomeAllowedGithubAccount(env, session.github) ? session : null;
}

function homeLogout() {
  const headers = homeGateHeaders({ Location:'/', 'Cache-Control':'no-store' });
  headers.append('Set-Cookie', expireCookie(HOME_SESSION_COOKIE));
  return new Response(null, { status:303, headers });
}

async function homeHandoff(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status:405, headers:homeGateHeaders({ Allow:'POST' }) });
  const reqOrigin = request.headers.get('Origin');
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  const allowedHandoffOrigin = reqOrigin === 'https://' + ADMIN_HOST || (reqOrigin === 'null' && secFetchSite === 'same-site');
  if (!allowedHandoffOrigin) return new Response('Forbidden', { status:403, headers:homeGateHeaders() });
  let form;
  try { form = await request.formData(); } catch { return new Response('Bad request', { status:400, headers:homeGateHeaders() }); }
  const handoff = await readSignedTokenValue(env, String(form.get('handoff') || ''));
  if (!handoff || handoff.kind !== 'home-handoff' || handoff.iat > now()+60 || handoff.exp <= now() || !isHomeAllowedGithubAccount(env, handoff.github)) {
    return new Response('Forbidden', { status:403, headers:homeGateHeaders() });
  }
  const returnTo = sanitizeHomeReturnTo(handoff.returnTo);
  const session = {
    kind:'home-session',
    github:{ id:String(handoff.github?.id || ''), login:String(handoff.github?.login || '') },
    iat:now(), exp:now()+HOME_SESSION_TTL_SECONDS, nonce:randomToken(18)
  };
  const headers = homeGateHeaders({ Location:returnTo, 'Cache-Control':'no-store' });
  headers.append('Set-Cookie', await signedCookie(env, HOME_SESSION_COOKIE, session, HOME_SESSION_TTL_SECONDS, 'Strict'));
  return new Response(null, { status:303, headers });
}

function removeCookie(raw, name) {
  return String(raw || '').split(';').map(x => x.trim()).filter(Boolean).filter(part => part.split('=',1)[0] !== name).join('; ');
}

function doJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export function createHomeOriginRegistryHandler(storage) {
  const prutster = createPrutsterBridgeState();
  return async (request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/prutster/')) {
      return await prutster.handle(request, url);
    }
    if (request.method === 'GET' && url.pathname === '/status') {
      const row = await storage.get('home_origin');
      const tunnelUrl = String(row?.tunnel_url || '').trim().replace(/\/+$/, '');
      const valid = HOME_ORIGIN_TUNNEL_RE.test(tunnelUrl);
      const lastSeenMs = typeof row?.last_seen_ms === 'number' ? row.last_seen_ms : null;
      const age = lastSeenMs !== null ? Math.max(0, (Date.now() - lastSeenMs) / 1000) : null;
      const fresh = valid && age !== null && age <= HOME_ORIGIN_FRESH_SECONDS;
      return doJson({
        ok: fresh,
        origin: fresh ? tunnelUrl : null,
        fresh,
        last_seen_age_seconds: age === null ? null : Math.round(age * 10) / 10,
        tunnel_updated_at: row?.tunnel_updated_at || null,
        last_seen_at: row?.last_seen_at || null,
        source: 'cloudflare-durable-object'
      }, fresh ? 200 : 503);
    }

    if (request.method === 'POST' && url.pathname === '/register') {
      const body = await request.json().catch(() => null);
      const tunnelUrl = String(body?.tunnel_url || '').trim().replace(/\/+$/, '');
      const instanceId = String(body?.instance_id || '').trim().toLowerCase();
      if (!HOME_ORIGIN_TUNNEL_RE.test(tunnelUrl)) return doJson({ ok: false, error: 'invalid_tunnel_url' }, 400);
      if (!HOME_ORIGIN_INSTANCE_RE.test(instanceId)) return doJson({ ok: false, error: 'invalid_instance' }, 400);
      const existing = await storage.get('home_origin');
      const nowIso = new Date().toISOString();
      const tunnelUpdatedAt = (existing?.tunnel_url === tunnelUrl && existing?.tunnel_updated_at)
        ? existing.tunnel_updated_at
        : nowIso;
      await storage.put('home_origin', {
        tunnel_url: tunnelUrl,
        instance_id: instanceId,
        tunnel_updated_at: tunnelUpdatedAt,
        last_seen_at: nowIso,
        last_seen_ms: Date.now()
      });
      return doJson({ ok: true, origin: tunnelUrl, fresh: true }, 200);
    }

    if (request.method === 'POST' && url.pathname === '/offline') {
      const body = await request.json().catch(() => null);
      const instanceId = String(body?.instance_id || '').trim().toLowerCase();
      if (!HOME_ORIGIN_INSTANCE_RE.test(instanceId)) return doJson({ ok: false, error: 'invalid_instance' }, 400);
      const existing = await storage.get('home_origin');
      if (existing && existing.instance_id === instanceId) {
        await storage.delete('home_origin');
      }
      return doJson({ ok: true }, 200);
    }

    return doJson({ ok: false, error: 'not_found' }, 404);
  };
}

let homeOriginCache = { origin: '', expiresAt: 0 };
let homeOriginInflight = null;

function clearHomeOriginCache() {
  homeOriginCache = { origin: '', expiresAt: 0 };
  homeOriginInflight = null;
}

function homeOriginStub(env) {
  if (!env?.HOME_ORIGIN_REGISTRY) return null;
  return env.HOME_ORIGIN_REGISTRY.get(env.HOME_ORIGIN_REGISTRY.idFromName('primary'));
}

function prutsterStub(env) {
  if (!env?.HOME_ORIGIN_REGISTRY) return null;
  return env.HOME_ORIGIN_REGISTRY.get(env.HOME_ORIGIN_REGISTRY.idFromName(PRUTSTER_DO_NAME));
}

function prutsterClientRoute(pathname, method) {
  const m = String(method || 'GET').toUpperCase();
  if (pathname === '/prutster/api/health' && (m === 'GET' || m === 'HEAD')) return '/api/health';
  if (pathname === '/prutster/api/session' && m === 'POST') return '/api/session';
  if (pathname === '/prutster/api/state' && m === 'GET') return '/api/state';
  if (pathname === '/prutster/api/action' && m === 'POST') return '/api/action';
  const audioMatch = pathname.match(/^\/prutster(\/api\/audio\/[A-Za-z0-9_-]{24,48})$/);
  if (audioMatch && (m === 'GET' || m === 'HEAD')) return audioMatch[1];
  return null;
}

function prutsterJson(body, status = 200) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  applyPublicSecurityHeaders(headers);
  return new Response(JSON.stringify(body), { status, headers });
}

async function handlePrutsterWorker(request, env, url) {
  const expectedSecret = trimWrappedSecret(env?.PRUTSTER_WORKER_SECRET);
  const providedSecret = request.headers.get(PRUTSTER_WORKER_SECRET_HEADER) || '';
  if (expectedSecret.length < 32 || !constantTimeEqual(providedSecret, expectedSecret)) {
    return notFound();
  }
  const stub = prutsterStub(env);
  if (!stub) return prutsterJson({ ok: false, error: 'prutster_bridge_unconfigured' }, 503);

  if (url.pathname === '/_prutster/worker/poll') {
    if (request.method !== 'GET') return methodNotAllowed();
    const headers = new Headers();
    const workerId = request.headers.get('X-Prutster-Worker-Id') || '';
    if (workerId) headers.set('X-Prutster-Worker-Id', workerId.slice(0, 40));
    return await stub.fetch('https://do.internal/prutster/worker/poll', { method: 'GET', headers });
  }
  if (url.pathname === '/_prutster/worker/reply') {
    if (request.method !== 'POST') return methodNotAllowed();
    const buf = await request.arrayBuffer().catch(() => null);
    if (!buf || buf.byteLength > PRUTSTER_MAX_AUDIO_BYTES) {
      return prutsterJson({ ok: false, error: 'invalid_reply_payload' }, 413);
    }
    const headers = new Headers();
    for (const h of ['X-Prutster-Job-Id', 'X-Prutster-Status', 'X-Prutster-Content-Type', 'X-Prutster-Accept-Ranges', 'X-Prutster-Content-Range']) {
      const val = request.headers.get(h);
      if (val) headers.set(h, val.slice(0, 200));
    }
    return await stub.fetch('https://do.internal/prutster/worker/reply', { method: 'POST', headers, body: buf });
  }
  return notFound();
}

async function handlePrutsterClientApi(request, env, url) {
  const method = String(request.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') return prutsterJson({ error: 'cross_origin_forbidden' }, 403);
  const targetPath = prutsterClientRoute(url.pathname, method);
  if (!targetPath) return prutsterJson({ error: 'not_found' }, 404);
  if (method === 'POST') {
    const origin = request.headers.get('Origin') || '';
    if (origin && origin !== `https://${PUBLIC_HOST}` && origin !== `https://www.${PUBLIC_HOST}`) {
      return prutsterJson({ error: 'origin_forbidden' }, 403);
    }
  }
  const stub = prutsterStub(env);
  if (!stub) return prutsterJson({ error: 'prutster_bridge_unconfigured' }, 503);

  let bodyBuf;
  if (method === 'POST') {
    bodyBuf = await request.arrayBuffer().catch(() => null);
    if (!bodyBuf || bodyBuf.byteLength === 0 || bodyBuf.byteLength > PRUTSTER_MAX_CLIENT_BODY_BYTES) {
      return prutsterJson({ error: 'invalid_request_size' }, 400);
    }
  }

  let search = '';
  if (targetPath.startsWith('/api/audio/')) {
    const part = url.searchParams.get('part');
    if (part === '1' || part === '2') search = `?part=${part}`;
  }

  const forwardHeaders = new Headers({
    'X-Prutster-Client-Method': method,
    'X-Prutster-Client-Path': targetPath + search
  });
  for (const h of ['Authorization', 'Range', 'Content-Type']) {
    const v = request.headers.get(h);
    if (v) forwardHeaders.set(h, v.slice(0, 256));
  }

  const res = await stub.fetch('https://do.internal/prutster/client', {
    method: method === 'POST' ? 'POST' : 'GET',
    headers: forwardHeaders,
    body: bodyBuf
  });
  const headers = new Headers(res.headers);
  applyPublicSecurityHeaders(headers);
  headers.set('Cache-Control', 'no-store');
  return new Response(method === 'HEAD' ? null : res.body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

function bytesToBase64(bytes) {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

function createPrutsterBridgeState() {
  const queue = [];
  const pollWaiters = [];
  const pendingReplies = new Map();
  let lastWorkerSeenMs = 0;
  let activeUntilMs = 0;

  function dispatchJob(jobPayload) {
    while (pollWaiters.length > 0) {
      const waiter = pollWaiters.shift();
      clearTimeout(waiter.timer);
      if (waiter.aborted) continue;
      waiter.resolve(doJson(jobPayload, 200));
      return true;
    }
    return false;
  }

  return {
    async handle(request, url) {
      if (url.pathname === '/prutster/worker/poll' && request.method === 'GET') {
        const nowMs = Date.now();
        lastWorkerSeenMs = nowMs;
        if (queue.length > 0) {
          const job = queue.shift();
          const res = doJson(job, 200);
          res.headers.set('X-Prutster-Mode', 'active');
          return res;
        }
        if (nowMs >= activeUntilMs) {
          return new Response(null, {
            status: 204,
            headers: { 'Cache-Control': 'no-store', 'X-Prutster-Mode': 'idle' }
          });
        }
        return await new Promise((resolve) => {
          const entry = {
            aborted: false,
            resolve(resp) {
              resp.headers.set('X-Prutster-Mode', 'active');
              resolve(resp);
            },
            timer: null
          };
          entry.timer = setTimeout(() => {
            const idx = pollWaiters.indexOf(entry);
            if (idx >= 0) pollWaiters.splice(idx, 1);
            entry.resolve(new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }));
          }, 20_000);
          if (request.signal && typeof request.signal.addEventListener === 'function') {
            request.signal.addEventListener('abort', () => {
              entry.aborted = true;
              clearTimeout(entry.timer);
              const idx = pollWaiters.indexOf(entry);
              if (idx >= 0) pollWaiters.splice(idx, 1);
              entry.resolve(new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }));
            }, { once: true });
          }
          pollWaiters.push(entry);
        });
      }

      if (url.pathname === '/prutster/worker/reply' && request.method === 'POST') {
        lastWorkerSeenMs = Date.now();
        const jobId = String(request.headers.get('X-Prutster-Job-Id') || '');
        const status = Math.min(599, Math.max(100, Number(request.headers.get('X-Prutster-Status') || '200') || 200));
        const contentType = request.headers.get('X-Prutster-Content-Type') || 'application/json; charset=utf-8';
        const acceptRanges = request.headers.get('X-Prutster-Accept-Ranges') || '';
        const contentRange = request.headers.get('X-Prutster-Content-Range') || '';
        const body = await request.arrayBuffer();
        const entry = pendingReplies.get(jobId);
        if (!entry) {
          return doJson({ ok: false, expired: true }, 200);
        }
        pendingReplies.delete(jobId);
        clearTimeout(entry.timer);
        entry.resolve({ status, contentType, acceptRanges, contentRange, body });
        return doJson({ ok: true }, 200);
      }

      if (url.pathname === '/prutster/client') {
        const nowMs = Date.now();
        activeUntilMs = nowMs + 600_000;
        const clientMethod = String(request.headers.get('X-Prutster-Client-Method') || 'GET').toUpperCase();
        const clientPath = String(request.headers.get('X-Prutster-Client-Path') || '/api/health');
        const forwardHeaders = {};
        for (const h of ['Authorization', 'Range', 'Content-Type']) {
          const val = request.headers.get(h);
          if (val) forwardHeaders[h] = val;
        }
        let bodyBase64 = null;
        if (clientMethod === 'POST') {
          const buf = await request.arrayBuffer();
          bodyBase64 = bytesToBase64(new Uint8Array(buf));
        }

        if (queue.length >= 32) {
          return doJson({ error: 'prutster_queue_busy' }, 503);
        }
        const jobId = crypto.randomUUID();
        const isHealth = clientPath === '/api/health';
        const s21RecentlySeen = lastWorkerSeenMs > 0 && (nowMs - lastWorkerSeenMs) < 30_000;
        const waitMs = (isHealth && !s21RecentlySeen) ? 5_500 : 22_000;
        const jobPayload = { id: jobId, method: clientMethod, path: clientPath, headers: forwardHeaders, bodyBase64 };

        const reply = await new Promise((resolve) => {
          const entry = {
            resolve,
            timer: setTimeout(() => {
              pendingReplies.delete(jobId);
              const qIdx = queue.findIndex((item) => item.id === jobId);
              if (qIdx >= 0) queue.splice(qIdx, 1);
              if (isHealth) {
                resolve({
                  status: 200,
                  contentType: 'application/json; charset=utf-8',
                  acceptRanges: '',
                  contentRange: '',
                  body: new TextEncoder().encode(JSON.stringify({
                    service: 'prutster-s21',
                    online: false,
                    ready: false,
                    reason: 's21_offline'
                  }))
                });
              } else {
                resolve({
                  status: 504,
                  contentType: 'application/json; charset=utf-8',
                  acceptRanges: '',
                  contentRange: '',
                  body: new TextEncoder().encode(JSON.stringify({
                    error: 'S21 phone is currently offline or timed out.'
                  }))
                });
              }
            }, waitMs)
          };
          pendingReplies.set(jobId, entry);
          if (!dispatchJob(jobPayload)) {
            queue.push(jobPayload);
          }
        });

        const outHeaders = new Headers({
          'Content-Type': reply.contentType,
          'Cache-Control': 'no-store'
        });
        if (reply.acceptRanges) outHeaders.set('Accept-Ranges', reply.acceptRanges);
        if (reply.contentRange) outHeaders.set('Content-Range', reply.contentRange);
        return new Response(clientMethod === 'HEAD' ? null : reply.body, {
          status: reply.status,
          headers: outHeaders
        });
      }

      return doJson({ ok: false, error: 'not_found' }, 404);
    }
  };
}

function hasValidHomeSecret(envValue, provided) {
  const expected = trimWrappedSecret(envValue);
  const actual = String(provided || '');
  return expected.length >= 32 && actual.length === expected.length && constantTimeEqual(actual, expected);
}

async function homeOrigin(env, { bypassCache = false } = {}) {
  if (!bypassCache && homeOriginCache.origin && Date.now() < homeOriginCache.expiresAt) {
    return homeOriginCache.origin;
  }
  if (!bypassCache && homeOriginInflight) {
    return await homeOriginInflight;
  }
  const loader = (async () => {
    try {
      const stub = homeOriginStub(env);
      if (!stub) return '';
      const response = await stub.fetch('https://do.internal/status', { method: 'GET' });
      const data = await response.json().catch(() => ({}));
      const origin = String(data?.origin || '').replace(/\/+$/, '');
      if (!response.ok || data?.ok !== true || data?.fresh !== true || !HOME_ORIGIN_TUNNEL_RE.test(origin)) {
        homeOriginCache = { origin: '', expiresAt: 0 };
        return '';
      }
      homeOriginCache = { origin, expiresAt: Date.now() + HOME_ORIGIN_CACHE_TTL_MS };
      return origin;
    } catch {
      return '';
    } finally {
      if (homeOriginInflight === loader) homeOriginInflight = null;
    }
  })();
  homeOriginInflight = loader;
  return await loader;
}

function validEdgeClientIp(value) {
  const v=String(value || '').trim();
  return v.length >= 3 && v.length <= 64 && /^[0-9a-f:.]+$/i.test(v) ? v : '';
}

function buildHomeUpstreamInit(request, env, sessionRaw, clientIp) {
  const headers = new Headers(request.headers);
  headers.delete('Host');
  headers.delete(HOME_GATEWAY_SESSION_HEADER);
  headers.delete(HOME_GATEWAY_CLIENT_IP_HEADER);
  headers.delete(HOME_GATEWAY_ORIGIN_SECRET_HEADER);
  const cookies = removeCookie(headers.get('Cookie'), HOME_SESSION_COOKIE);
  if (cookies) headers.set('Cookie', cookies); else headers.delete('Cookie');
  headers.set(HOME_GATEWAY_SESSION_HEADER, sessionRaw);
  headers.set(HOME_GATEWAY_CLIENT_IP_HEADER, clientIp);
  const gatewaySecret = trimWrappedSecret(env?.HOME_GATEWAY_SHARED_SECRET);
  if (gatewaySecret) headers.set(HOME_GATEWAY_ORIGIN_SECRET_HEADER, gatewaySecret);
  headers.set('X-Forwarded-Proto', 'https');
  headers.set('X-Forwarded-Host', HOME_HOST);
  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;
  return init;
}

async function proxyHomeOrigin(request, env, url, sessionRaw) {
  const isWs = (request.headers.get('Upgrade') || '').toLowerCase() === 'websocket';
  if (isWs && request.headers.get('Origin') !== 'https://' + HOME_HOST) {
    return new Response('Forbidden WebSocket origin', { status:403, headers:homeGateHeaders({ 'Content-Type':'text/plain; charset=utf-8' }) });
  }
  let origin = await homeOrigin(env);
  if (!origin) return homeLoginPage(url, 'home_origin_offline', 503);
  const clientIp = validEdgeClientIp(request.headers.get('CF-Connecting-IP'));
  if (!clientIp) return new Response('Home gateway unavailable', { status:503, headers:homeGateHeaders({ 'Content-Type':'text/plain; charset=utf-8' }) });

  let upstream = null;
  let upstreamFailed = false;
  try {
    const target = new URL(url.pathname + url.search, origin);
    upstream = await fetch(target.toString(), buildHomeUpstreamInit(request, env, sessionRaw, clientIp));
  } catch {
    upstreamFailed = true;
  }

  if (upstreamFailed || upstream?.status === 530) {
    clearHomeOriginCache();
    if ((request.method === 'GET' || request.method === 'HEAD') && !isWs) {
      const refreshed = await homeOrigin(env, { bypassCache: true });
      if (refreshed && refreshed !== origin) {
        origin = refreshed;
        upstream = null;
        upstreamFailed = false;
        try {
          const retryTarget = new URL(url.pathname + url.search, origin);
          upstream = await fetch(retryTarget.toString(), buildHomeUpstreamInit(request, env, sessionRaw, clientIp));
        } catch {
          upstreamFailed = true;
        }
      }
    }
  }

  if (upstreamFailed || !upstream) {
    return new Response('Home origin unavailable', { status:502, headers:homeGateHeaders({ 'Content-Type':'text/plain; charset=utf-8' }) });
  }

  if (isWs) {
    if (!upstream.webSocket) return new Response('WebSocket upstream unavailable', { status:502, headers:homeGateHeaders({ 'Content-Type':'text/plain; charset=utf-8' }) });
    return upstream;
  }

  const out = new Headers(upstream.headers);
  const location = out.get('Location');
  if (location) {
    try {
      const resolved = new URL(location, origin);
      if (resolved.origin === origin) out.set('Location', 'https://' + HOME_HOST + resolved.pathname + resolved.search + resolved.hash);
    } catch {}
  }
  out.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
  out.set('X-Content-Type-Options', 'nosniff');
  out.set('Referrer-Policy', 'same-origin');
  out.set('Cache-Control', 'private, no-store, max-age=0');
  out.set('Pragma', 'no-cache');
  out.set('X-Kalenel-Home-Gate', 'github+home-assistant');
  out.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  return new Response(request.method === 'HEAD' ? null : upstream.body, { status:upstream.status, statusText:upstream.statusText, headers:out });
}

async function handleHomeHost(request, env, url) {
  if (!isSafePath(url.pathname)) return notFound();
  if (url.pathname === '/_home/handoff') return await homeHandoff(request, env);
  if (url.pathname === '/_home/session-check') {
    const gatewaySecret = trimWrappedSecret(env?.HOME_GATEWAY_SHARED_SECRET);
    const providedSecret = request.headers.get(HOME_GATEWAY_ORIGIN_SECRET_HEADER) || '';
    if (request.method !== 'POST' || request.headers.get(HOME_INTROSPECTION_HEADER) !== 'gateway-v1' || (gatewaySecret && !constantTimeEqual(providedSecret, gatewaySecret))) {
      return new Response(null, { status:404, headers:homeGateHeaders() });
    }
    return new Response(null, { status:(await homeSession(request, env)) ? 204 : 401, headers:homeGateHeaders() });
  }
  if (url.pathname === '/_home/origin-register') {
    if (request.method !== 'POST' || !hasValidHomeSecret(env?.HOME_GATEWAY_SHARED_SECRET, request.headers.get(HOME_GATEWAY_ORIGIN_SECRET_HEADER))) {
      return new Response(null, { status:404, headers:homeGateHeaders() });
    }
    const stub = homeOriginStub(env);
    if (!stub) return new Response(JSON.stringify({ ok:false, error:'origin_registry_unconfigured' }), { status:503, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
    const bodyText = await request.text().catch(() => '');
    const res = await stub.fetch('https://do.internal/register', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:bodyText });
    const text = await res.text();
    if (res.status === 200) {
      try {
        const parsed = JSON.parse(text);
        if (HOME_ORIGIN_TUNNEL_RE.test(String(parsed?.origin || ''))) {
          homeOriginCache = { origin: String(parsed.origin), expiresAt: Date.now() + HOME_ORIGIN_CACHE_TTL_MS };
        }
      } catch {}
    }
    return new Response(text, { status:res.status, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
  }
  if (url.pathname === '/_home/origin-offline') {
    if (request.method !== 'POST' || !hasValidHomeSecret(env?.HOME_GATEWAY_SHARED_SECRET, request.headers.get(HOME_GATEWAY_ORIGIN_SECRET_HEADER))) {
      return new Response(null, { status:404, headers:homeGateHeaders() });
    }
    clearHomeOriginCache();
    const stub = homeOriginStub(env);
    if (!stub) return new Response(JSON.stringify({ ok:false, error:'origin_registry_unconfigured' }), { status:503, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
    const bodyText = await request.text().catch(() => '');
    const res = await stub.fetch('https://do.internal/offline', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:bodyText });
    const text = await res.text();
    return new Response(text, { status:res.status, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
  }
  if (url.pathname === '/_home/origin-status') {
    const readAuthorized = hasValidHomeSecret(env?.HOME_ORIGIN_READ_TOKEN, request.headers.get(HOME_ORIGIN_READ_HEADER));
    const gatewayAuthorized = hasValidHomeSecret(env?.HOME_GATEWAY_SHARED_SECRET, request.headers.get(HOME_GATEWAY_ORIGIN_SECRET_HEADER));
    if (request.method !== 'POST' || (!readAuthorized && !gatewayAuthorized)) {
      return new Response(null, { status:404, headers:homeGateHeaders() });
    }
    const stub = homeOriginStub(env);
    if (!stub) return new Response(JSON.stringify({ ok:false, error:'origin_registry_unconfigured' }), { status:503, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
    const res = await stub.fetch('https://do.internal/status', { method:'GET' });
    const text = await res.text();
    return new Response(text, { status:res.status, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
  }
  if (url.pathname === '/logout' && (request.method === 'GET' || request.method === 'HEAD')) return homeLogout();

  const session = await homeSession(request, env);
  if (!session) {
    if (request.method === 'GET' || request.method === 'HEAD') return homeLoginPage(url);
    return new Response(JSON.stringify({ok:false,error:'home_session_required'}), { status:401, headers:homeGateHeaders({ 'Content-Type':'application/json; charset=utf-8' }) });
  }
  const sessionRaw = parseCookies(request)[HOME_SESSION_COOKIE] || '';
  if (!sessionRaw) return homeLoginPage(url);
  return await proxyHomeOrigin(request, env, url, sessionRaw);
}


async function handleAdminHost(request, env, url) {
  if (!isSafePath(url.pathname)) return notFound();

  const canonical = canonicalAdminRedirectTarget(url);
  if (canonical && (request.method === 'GET' || request.method === 'HEAD')) return canonicalRedirect(canonical);

  if (url.pathname === '/admin_security.html' && (request.method === 'GET' || request.method === 'HEAD')) {
    return new Response(null, {
      status: 302,
      headers: secureHeaders({
        Location: `https://${PUBLIC_HOST}/security/unlock/`,
        'Cache-Control': 'no-store'
      })
    });
  }

  if (url.pathname === '/logout' && (request.method === 'GET' || request.method === 'HEAD')) return logout(url);
  if (url.pathname === '/oauth/callback' && (request.method === 'GET' || request.method === 'HEAD')) return await oauthCallback(request, env, url);
  if ((url.pathname === '/home-login' || url.pathname === '/home-login/') && (request.method === 'GET' || request.method === 'HEAD')) return await homeLogin(request, env, url);
  if ((url.pathname === '/login' || url.pathname === '/login/') && (request.method === 'GET' || request.method === 'HEAD')) return await login(request, env, url);

  const session = await readSignedCookie(request, env, SESSION_COOKIE);
  const validOuterSession = !!(session && session.kind === 'session' && session.exp > now() && isAllowedGithubAccount(env, session.github));

  if (url.pathname === ADMIN_AUTH_PROXY_PATH || url.pathname === ADMIN_SESSION_PROXY_PATH) {
    if (request.method !== 'POST') return adminApiJson({ ok:false, error:'method_not_allowed' }, 405, { Allow:'POST' });
    if (!validOuterSession) return adminApiJson({ ok:false, error:'github_session_required' }, 401);
    if (request.headers.get('Origin') !== `https://${ADMIN_HOST}`) return adminApiJson({ ok:false, error:'origin_denied' }, 403);
    if (url.pathname === ADMIN_AUTH_PROXY_PATH) return await proxyAdminAuth(request);
    return await proxyAdminSession(request);
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed();
  if (!validOuterSession) return loginPage(url, 'session_required', 401);

  const assetPath = adminAssetPath(url.pathname);
  return await serveProtectedAsset(request, env, assetPath);
}

function adminApiJson(body, status=200, extraHeaders={}) {
  const headers = secureHeaders({
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    ...extraHeaders
  });
  return new Response(JSON.stringify(body), { status, headers });
}

async function adminProxyFetch(url, init={}, timeoutMs=ADMIN_PROXY_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function proxyAdminAuth(request) {
  let body = '';
  try { body = await request.text(); } catch { return adminApiJson({ok:false,error:'invalid_request'},400); }
  if (!body || body.length > 4096) return adminApiJson({ok:false,error:'invalid_request'},400);
  try {
    const upstream = await adminProxyFetch(`${SUPABASE_URL}/functions/v1/admin-auth-v845`, {
      method:'POST',
      headers:{
        apikey:SUPABASE_PUBLISHABLE_KEY,
        Authorization:`Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        'Content-Type':'application/json',
        Accept:'application/json'
      },
      body
    });
    const text = await upstream.text();
    const headers = secureHeaders({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    return new Response(text || JSON.stringify({ok:false,error:'authentication_service_unavailable'}), {status:upstream.status,headers});
  } catch {
    return adminApiJson({ok:false,error:'authentication_service_unavailable',retryable:true},503);
  }
}

async function proxyAdminSession(request) {
  let data = null;
  try {
    const raw = await request.text();
    if (!raw || raw.length > 8192) return adminApiJson({ok:false,error:'invalid_request'},400);
    data = JSON.parse(raw);
  } catch {
    return adminApiJson({ok:false,error:'invalid_request'},400);
  }
  const rpcName = String(data?.rpc || '');
  if (!ADMIN_SESSION_RPC_ALLOWLIST.has(rpcName)) return adminApiJson({ok:false,error:'rpc_not_allowed'},403);
  try {
    const upstream = await adminProxyFetch(`${SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
      method:'POST',
      headers:{
        apikey:SUPABASE_PUBLISHABLE_KEY,
        Authorization:`Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        'Content-Type':'application/json',
        Accept:'application/json'
      },
      body:JSON.stringify(data?.payload || {})
    });
    const text = await upstream.text();
    const headers = secureHeaders({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    return new Response(text, {status:upstream.status,headers});
  } catch {
    return adminApiJson({ok:false,error:'admin_session_service_unavailable'},503);
  }
}

function adminAssetPath(pathname) {
  return pathname === '/' ? '/admin.html' : pathname;
}

function canonicalAdminRedirectTarget(url) {
  if (url.hostname !== ADMIN_HOST) return '';
  if (url.pathname !== '/admin' && url.pathname !== '/admin/') return '';
  return `/admin.html${url.search || ''}`;
}

function canonicalizeAdminReturnTo(value) {
  const safe = sanitizeReturnTo(value) || '/admin.html';
  if (safe === '/admin' || safe === '/admin/') return '/admin.html';
  if (safe.startsWith('/admin?')) return `/admin.html${safe.slice('/admin'.length)}`;
  return safe;
}
function isSecurityPath(pathname) { return pathname === '/security' || pathname.startsWith('/security/'); }
function securityPageReturnTo(value) {
  const path = String(value || '').split('?', 1)[0];
  if (path === '/security/unlock' || path === '/security/unlock/') return '/security/unlock/';
  if (path === '/security/new-clips' || path === '/security/new-clips/') return '/security/new-clips/';
  if (path === '/security/s3-clips' || path === '/security/s3-clips/') return '/security/s3-clips/';
  if (path === '/security/new-saved' || path === '/security/new-saved/') return '/security/new-saved/';
  if (path === '/security/s3-saved' || path === '/security/s3-saved/') return '/security/s3-saved/';
  return '/security/';
}
function isSecurityReturnTo(value) {
  const path = String(value || '').split('?', 1)[0];
  return path === '/security' || path === '/security/' ||
    path === '/security/unlock' || path === '/security/unlock/' ||
    path === '/security/new-clips' || path === '/security/new-clips/' ||
    path === '/security/s3-clips' || path === '/security/s3-clips/' ||
    path === '/security/new-saved' || path === '/security/new-saved/' ||
    path === '/security/s3-saved' || path === '/security/s3-saved/';
}

function canonicalRedirect(location) {
  return new Response(null, {
    status: 302,
    headers: secureHeaders({
      Location: location,
      'Cache-Control': 'no-store'
    })
  });
}

async function login(request, env, url) {
  requireEnv(env, ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'COOKIE_SECRET']);
  const attempts = await readAttemptCookie(request, env);
  if (attempts.count >= MAX_LOGIN_ATTEMPTS && attempts.resetAt > now()) {
    return plain('Too many login attempts. Try again later.', 429);
  }

  const returnTo = canonicalizeAdminReturnTo(url.searchParams.get('return_to'));
  const state = randomToken(24);
  const nonce = randomToken(24);
  const oauth = { kind: 'oauth', state, nonce, returnTo, exp: now() + OAUTH_TTL_SECONDS, used: false };
  const callback = `https://${ADMIN_HOST}/oauth/callback`;
  const github = new URL('https://github.com/login/oauth/authorize');
  github.searchParams.set('client_id', getGithubClientId(env));
  github.searchParams.set('redirect_uri', callback);
  github.searchParams.set('scope', 'read:user');
  github.searchParams.set('state', state);
  github.searchParams.set('allow_signup', 'false');

  const headers = secureHeaders({
    Location: github.toString(),
    'Cache-Control': 'no-store'
  });
  headers.append('Set-Cookie', await signedCookie(env, OAUTH_COOKIE, oauth, OAUTH_TTL_SECONDS, 'Lax')); 
  headers.append('Set-Cookie', await signedCookie(env, ATTEMPT_COOKIE, bumpAttempts(attempts), ATTEMPT_WINDOW_SECONDS));
  return new Response(null, { status: 302, headers });
}

async function oauthCallback(request, env, url) {
  requireEnv(env, ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'COOKIE_SECRET']);
  if (url.origin !== `https://${ADMIN_HOST}` || url.pathname !== '/oauth/callback') return notFound();
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const homeOauth = await readSignedCookie(request, env, HOME_OAUTH_COOKIE);
  if (homeOauth && homeOauth.kind === 'home-oauth' && constantTimeEqual(state, homeOauth.state)) {
    return await homeOauthCallback(request, env, homeOauth, state, code);
  }
  const oauth = await readSignedCookie(request, env, OAUTH_COOKIE);
  if (!oauth || oauth.kind !== 'oauth' || oauth.exp <= now() || oauth.used || !constantTimeEqual(state, oauth.state) || !code || code.length > 256) {
    return clearOauthAndDeny('OAuth state mismatch or expired callback.');
  }

  const callback = `https://${ADMIN_HOST}/oauth/callback`;
  const tokenPayload = { code, redirect_uri: callback };
  tokenPayload[['client', 'id'].join('_')] = getGithubClientId(env);
  tokenPayload[['client', 'secret'].join('_')] = getGithubClientSecret(env);
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'kalenel-admin-worker' },
    body: JSON.stringify(tokenPayload)
  });
  const token = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !token.access_token || token.error) return clearOauthAndDeny('GitHub OAuth token exchange failed.');

  const userRes = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kalenel-admin-worker' }
  });
  const github = await userRes.json().catch(() => ({}));
  if (!userRes.ok || !isAllowedGithubAccount(env, github)) return clearOauthAndDeny('GitHub account is not approved for this admin surface.');

  const session = {
    kind: 'session',
    github: { id: String(github.id || ''), login: String(github.login || '') },
    iat: now(),
    exp: now() + SESSION_TTL_SECONDS,
    nonce: oauth.nonce
  };
  const returnTo = canonicalizeAdminReturnTo(oauth.returnTo);
  const headers = secureHeaders({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  headers.append('Set-Cookie', await signedCookie(env, SESSION_COOKIE, session, SESSION_TTL_SECONDS));
  if (isSecurityReturnTo(returnTo)) {
    const securitySession = { ...session, kind: 'security-session' };
    headers.append('Set-Cookie', await signedDomainCookie(env, SECURITY_COOKIE, securitySession, SESSION_TTL_SECONDS, '/security/'));
  }
  if (isStaalReturnTo(returnTo)) {
    const staalSession = { ...session, kind: 'staal-session' };
    headers.append('Set-Cookie', await signedDomainCookie(env, STAAL_COOKIE, staalSession, SESSION_TTL_SECONDS, '/staal/'));
  }
  headers.append('Set-Cookie', expireCookie(OAUTH_COOKIE));
  headers.append('Set-Cookie', expireCookie(ATTEMPT_COOKIE));
  return new Response(oauthCompletePage(returnTo), { status: 200, headers });
}

function logout(url) {
  const headers = secureHeaders({ Location: '/login?return_to=/admin.html', 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', expireCookie(SESSION_COOKIE));
  headers.append('Set-Cookie', expireCookie(OAUTH_COOKIE));
  headers.append('Set-Cookie', expireCookie(ATTEMPT_COOKIE));
  headers.append('Set-Cookie', expireDomainCookie(SECURITY_COOKIE, '/security/'));
  headers.append('Set-Cookie', expireDomainCookie(STAAL_COOKIE, '/staal/'));
  return new Response(null, { status: 302, headers });
}

async function serveSecurityAsset(request, env) {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') return failClosed(new Error('ASSETS binding missing'));
  const assetUrl = new URL(request.url);
  assetUrl.pathname = '/security/index.html';
  assetUrl.search = '';
  const response = await env.ASSETS.fetch(new Request(assetUrl, request));
  if (!response || response.status === 404) return notFound();
  const headers = new Headers(response.headers);
  applySecurityViewerHeaders(headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Kalenel-Security-Gate', 'github+totp');
  headers.set('X-Kalenel-Admin-Build', ADMIN_BUILD);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function securityResponseHeaders(init = {}) {
  const headers = new Headers(init);
  headers.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
  headers.set('Cache-Control', 'private, no-store, max-age=0');
  headers.set('Pragma', 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return headers;
}
function securityJson(data, status = 200, clearMedia = false) {
  const headers = securityResponseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
  if (clearMedia) headers.append('Set-Cookie', expireCookie(SECURITY_MEDIA_COOKIE));
  return new Response(JSON.stringify(data), { status, headers });
}
function securityMethodNotAllowed(allow) {
  return new Response('Method not allowed', { status: 405, headers: securityResponseHeaders({ Allow: allow, 'Content-Type': 'text/plain; charset=utf-8' }) });
}
async function securityFetchWithTimeout(url, init = {}, timeoutMs = SECURITY_LOGIN_UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
function isTransientSecurityUpstreamStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}
async function securityInnerLogin(request, env, outer) {
  let body;
  try { body = await request.json(); } catch { return securityJson({ ok:false, error:'invalid_request' }, 400); }
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  const totp = String(body?.totp || '').replace(/\D/g, '');
  if (!username || username.length > 160 || !password || password.length > 512 || !/^\d{6}$/.test(totp)) {
    return securityJson({ ok:false, error:'invalid_credentials' }, 400);
  }

  let loginRes;
  try {
    loginRes = await securityFetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/admin_login`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ input_username: username, input_password: password, input_totp_code: totp })
    }, SECURITY_LOGIN_UPSTREAM_TIMEOUT_MS);
  } catch {
    return securityJson({ ok:false, error:'authentication_service_unavailable' }, 503);
  }
  if (isTransientSecurityUpstreamStatus(loginRes.status)) {
    return securityJson({ ok:false, error:'authentication_service_unavailable' }, 503);
  }
  const loginText = await loginRes.text();
  let loginData = {};
  try { loginData = loginText ? JSON.parse(loginText) : {}; } catch {}
  if (Array.isArray(loginData)) loginData = loginData[0] || {};
  const adminToken = String(loginData?.admin_session_token || loginData?.token || '').trim();
  if (!loginRes.ok || adminToken.length < 20 || adminToken.length > 500) {
    return securityJson({ ok:false, error:'invalid_credentials' }, 401);
  }

  let mediaRes;
  try {
    mediaRes = await securityFetchWithTimeout(SECURITY_MEDIA_SESSION_URL, {
      method: 'POST',
      headers: { Origin: `https://${PUBLIC_HOST}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ admin_session_token: adminToken })
    }, SECURITY_MEDIA_SESSION_TIMEOUT_MS);
  } catch {
    return securityJson({ ok:false, error:'camera_origin_unavailable' }, 503);
  }
  if (isTransientSecurityUpstreamStatus(mediaRes.status)) {
    return securityJson({ ok:false, error:'camera_origin_unavailable' }, 503);
  }
  const mediaData = await mediaRes.json().catch(() => ({}));
  const cameraOrigin = String(mediaData?.camera_origin || '').trim().replace(/\/+$/, '');
  const cameraToken = String(mediaData?.camera_token || '').trim();
  const mediaToken = String(mediaData?.media_token || '').trim();
  const expiryMs = Date.parse(String(mediaData?.expires_at || ''));
  const cameraExpiryMs = Date.parse(String(mediaData?.camera_token_expires_at || mediaData?.expires_at || ''));
  if (!mediaRes.ok || mediaData?.ok !== true ||
      !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(cameraOrigin) ||
      !/^[A-Za-z0-9_-]{16,1024}\.[A-Za-z0-9_-]{32,256}$/.test(cameraToken) ||
      mediaToken.length < 32 || mediaToken.length > 256 ||
      !Number.isFinite(expiryMs) || expiryMs <= Date.now() ||
      !Number.isFinite(cameraExpiryMs) || cameraExpiryMs <= Date.now()) {
    return securityJson({ ok:false, error:'camera_origin_unavailable' }, 503);
  }

  const exp = Math.min(outer.exp, Math.floor(expiryMs / 1000), Math.floor(cameraExpiryMs / 1000), now() + SECURITY_MEDIA_TTL_SECONDS);
  if (exp <= now()) return securityJson({ ok:false, error:'security_session_expired' }, 401);
  const session = {
    kind: 'security-media',
    github: { id: String(outer.github?.id || ''), login: String(outer.github?.login || '') },
    cameraOrigin, cameraToken, mediaToken, iat: now(), exp
  };
  const headers = securityResponseHeaders({ 'Content-Type': 'application/json; charset=utf-8' });
  headers.append('Set-Cookie', await encryptedCookie(env, SECURITY_MEDIA_COOKIE, session, Math.max(1, exp - now())));
  return new Response(JSON.stringify({ ok:true, expires_at:new Date(exp * 1000).toISOString() }), { status:200, headers });
}
function validSecurityMediaSession(env, media, outer) {
  if (!media || media.kind !== 'security-media' || media.exp <= now()) return false;
  if (!media.github || !isAllowedGithubAccount(env, media.github)) return false;
  if (normalizeGithubId(media.github.id) !== normalizeGithubId(outer.github?.id)) return false;
  if (normalizeGithubLogin(media.github.login) !== normalizeGithubLogin(outer.github?.login)) return false;
  const origin = String(media.cameraOrigin || '');
  const token = String(media.cameraToken || '');
  const relayToken = String(media.mediaToken || '');
  return /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin) &&
    /^[A-Za-z0-9_-]{16,1024}\.[A-Za-z0-9_-]{32,256}$/.test(token) &&
    relayToken.length >= 32 && relayToken.length <= 256;
}
function cleanSecurityFilename(raw, extension = '') {
  let name = '';
  try { name = decodeURIComponent(String(raw || '')); } catch { return ''; }
  if (!/^[A-Za-z0-9._-]{1,180}$/.test(name) || name.includes('..')) return '';
  if (extension && !name.toLowerCase().endsWith(extension)) return '';
  return name;
}
function securityUpstreamPath(pathname) {
  for (const camera of ['s3', 'new']) {
    const prefix = `/security/${camera}`;
    if (pathname === `${prefix}/api/events`) return `/${camera}/api/events`;
    if (pathname === `${prefix}/api/saved`) return `/${camera}/api/saved`;
    if (pathname === `${prefix}/api/drive-saved`) return `/${camera}/api/drive-saved`;
    if (pathname === `${prefix}/api/live-person-watch`) return `/${camera}/api/live-person-watch`;
    if (pathname === `${prefix}/api/status`) return `/${camera}/api/status`;
    if (pathname === `${prefix}/api/controls`) return `/${camera}/api/controls`;
    if (pathname === `${prefix}/api/control`) return `/${camera}/api/control`;
    if (pathname === `${prefix}/live.mjpg`) return `/${camera}/live.mjpg`;
    if (pathname.startsWith(`${prefix}/snap/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/snap/`.length));
      return name ? `/${camera}/snap/${encodeURIComponent(name)}` : '';
    }
    if (pathname.startsWith(`${prefix}/clip/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/clip/`.length), '.mp4');
      return name ? `/${camera}/clip/${encodeURIComponent(name)}` : '';
    }
    if (pathname.startsWith(`${prefix}/drive/saved/snap/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/drive/saved/snap/`.length), '.jpg');
      return name ? `/${camera}/drive/saved/snap/${encodeURIComponent(name)}` : '';
    }
    if (pathname.startsWith(`${prefix}/drive/saved/clip/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/drive/saved/clip/`.length), '.mp4');
      return name ? `/${camera}/drive/saved/clip/${encodeURIComponent(name)}` : '';
    }
    if (pathname.startsWith(`${prefix}/saved/snap/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/saved/snap/`.length), '.jpg');
      return name ? `/${camera}/saved/snap/${encodeURIComponent(name)}` : '';
    }
    if (pathname.startsWith(`${prefix}/saved/clip/`)) {
      const name = cleanSecurityFilename(pathname.slice(`${prefix}/saved/clip/`.length), '.mp4');
      return name ? `/${camera}/saved/clip/${encodeURIComponent(name)}` : '';
    }
  }
  // Backwards compatibility: pre-v766 unprefixed security media remains S3.
  if (pathname === '/security/api/events') return '/api/events';
  if (pathname === '/security/api/status') return '/api/status';
  if (pathname === '/security/live.mjpg') return '/live.mjpg';
  if (pathname.startsWith('/security/snap/')) {
    const name = cleanSecurityFilename(pathname.slice('/security/snap/'.length));
    return name ? `/snap/${encodeURIComponent(name)}` : '';
  }
  if (pathname.startsWith('/security/clip/')) {
    const name = cleanSecurityFilename(pathname.slice('/security/clip/'.length), '.mp4');
    return name ? `/clip/${encodeURIComponent(name)}` : '';
  }
  return '';
}
function securityProxyTarget(media, upstreamPath) {
  const origin = String(media?.cameraOrigin || '').replace(/\/+$/, '');
  const token = String(media?.cameraToken || '');
  if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin) ||
      !/^[A-Za-z0-9_-]{16,1024}\.[A-Za-z0-9_-]{32,256}$/.test(token)) return '';
  if (!/^\/(?:new|s3)\/(?:api\/(?:status|events|saved|drive-saved|live-person-watch|controls|control)|live\.mjpg|snap\/[A-Za-z0-9._%-]+|clip\/[A-Za-z0-9._%-]+|(?:saved|drive\/saved)\/(?:snap|clip)\/[A-Za-z0-9._%-]+)$/.test(String(upstreamPath || ''))) return '';
  const u = new URL(origin + upstreamPath);
  u.searchParams.set('token', token);
  return u.toString();
}
function securityRelayTarget(upstreamPath) {
  const s = String(upstreamPath || '');
  let camera = '', kind = '', name = '';
  let m = s.match(/^\/(new|s3)\/api\/(status|events|saved|drive-saved|live-person-watch|controls|control)$/);
  if (m) { camera=m[1]; kind=m[2]==='drive-saved'?'drivesaved':m[2]==='live-person-watch'?'livewatch':m[2]; }
  if (!m && (m=s.match(/^\/(new|s3)\/live\.mjpg$/))) { camera=m[1]; kind='live'; }
  if (!m && (m=s.match(/^\/(new|s3)\/snap\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='snap'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!m && (m=s.match(/^\/(new|s3)\/clip\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='clip'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!m && (m=s.match(/^\/(new|s3)\/drive\/saved\/snap\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='drivesnap'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!m && (m=s.match(/^\/(new|s3)\/drive\/saved\/clip\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='driveclip'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!m && (m=s.match(/^\/(new|s3)\/saved\/snap\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='savedsnap'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!m && (m=s.match(/^\/(new|s3)\/saved\/clip\/([A-Za-z0-9._%-]+)$/))) { camera=m[1]; kind='savedclip'; try{name=decodeURIComponent(m[2])}catch{return '';} }
  if (!camera || !kind) return '';
  const u = new URL(SECURITY_MEDIA_PROXY_URL);
  u.searchParams.set('camera', camera);
  u.searchParams.set('kind', kind);
  if (name) u.searchParams.set('name', name);
  return u.toString();
}
function securityProxyResponse(response, requestMethod, mediaPath) {
  const headers = securityResponseHeaders();
  for (const name of ['Content-Type','Content-Length','Content-Range','Accept-Ranges','ETag','Last-Modified','Content-Disposition']) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('X-Kalenel-Security-Media-Path', mediaPath);
  return new Response(requestMethod === 'HEAD' ? null : response.body, { status: response.status, statusText: response.statusText, headers });
}
async function proxySecurityOrigin(request, media, upstreamPath) {
  const target = securityProxyTarget(media, upstreamPath);
  if (!target) return notFound();
  const upstreamHeaders = new Headers();
  for (const name of ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since']) {
    const value = request.headers.get(name);
    if (value) upstreamHeaders.set(name, value);
  }
  let body;
  if (request.method === 'POST') {
    const text = await request.text();
    if (!text || text.length > 4096) return securityJson({ok:false,error:'bad_request'},400);
    try { JSON.parse(text); } catch { return securityJson({ok:false,error:'bad_request'},400); }
    upstreamHeaders.set('Content-Type','application/json');
    body = text;
  }
  // Long-lived MJPEG is the one path where Cloudflare Worker -> Quick Tunnel
  // HTTP/2 streams have proven fragile. Route live video intentionally through
  // the authenticated relay; short status/control/clip traffic still prefers
  // the direct tunnel below so normal usage does not consume Supabase egress.
  if (String(upstreamPath || '').endsWith('/live.mjpg')) {
    const relayTarget = securityRelayTarget(upstreamPath);
    const relayToken = String(media?.mediaToken || '');
    if (!relayTarget || relayToken.length < 32 || relayToken.length > 256) {
      return securityJson({ ok:false, error:'camera_origin_unavailable' }, 502);
    }
    const relayHeaders = new Headers({ 'X-Kalenel-Media-Token': relayToken });
    let relayResponse;
    try { relayResponse = await fetch(relayTarget, { method: request.method, headers: relayHeaders, redirect:'follow' }); }
    catch { return securityJson({ ok:false, error:'camera_origin_unavailable' }, 502); }
    if (relayResponse.status === 401 || relayResponse.status === 403) {
      return securityJson({ ok:false, error:'security_unlock_required' }, 401, true);
    }
    return securityProxyResponse(relayResponse, request.method, 'supabase-live');
  }

  let response = null;
  let directFailed = false;
  try {
    // Prefer the direct tunnel so successful traffic does not consume Supabase
    // egress. Refuse redirects so the HMAC query token cannot leak onward.
    response = await fetch(target, { method: request.method, headers: upstreamHeaders, body, redirect: 'error' });
  } catch { directFailed = true; }
  if (!directFailed && response && response.status !== 401 && response.status !== 403 && response.status < 500) {
    return securityProxyResponse(response, request.method, 'direct');
  }
  if (!directFailed && response && (response.status === 401 || response.status === 403)) {
    return securityJson({ ok:false, error:'security_unlock_required' }, 401, true);
  }

  // Cloudflare Quick Tunnels can occasionally be unreachable specifically from
  // another Cloudflare Worker while remaining healthy from normal internet
  // clients. Fall back to the authenticated Supabase relay for that transport
  // failure only. Browser URLs remain same-origin and no tunnel credential is
  // exposed to JavaScript.
  const relayTarget = securityRelayTarget(upstreamPath);
  const relayToken = String(media?.mediaToken || '');
  if (!relayTarget || relayToken.length < 32 || relayToken.length > 256) {
    return securityJson({ ok:false, error:'camera_origin_unavailable' }, 502);
  }
  const relayHeaders = new Headers({ 'X-Kalenel-Media-Token': relayToken });
  for (const name of ['Range','If-Range','If-None-Match','If-Modified-Since']) {
    const value = request.headers.get(name);
    if (value) relayHeaders.set(name, value);
  }
  if (body !== undefined) relayHeaders.set('Content-Type','application/json');
  let relayResponse;
  try { relayResponse = await fetch(relayTarget, { method: request.method, headers: relayHeaders, body, redirect:'follow' }); }
  catch { return securityJson({ ok:false, error:'camera_origin_unavailable' }, 502); }
  if (relayResponse.status === 401 || relayResponse.status === 403) {
    return securityJson({ ok:false, error:'security_unlock_required' }, 401, true);
  }
  return securityProxyResponse(relayResponse, request.method, 'supabase-fallback');
}
function bytesToB64url(bytes) {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function b64urlToBytes(value) {
  const s = String(value);
  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function securityEncryptionKey(env) {
  requireEnv(env, ['COOKIE_SECRET']);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kalenel-security-media-v1:${env.COOKIE_SECRET}`));
  return crypto.subtle.importKey('raw', digest, { name:'AES-GCM' }, false, ['encrypt','decrypt']);
}
async function encryptedCookie(env, name, value, maxAge) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await securityEncryptionKey(env);
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, plaintext));
  return `${name}=${bytesToB64url(iv)}.${bytesToB64url(ciphertext)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}
async function readEncryptedCookie(request, env, name) {
  const raw = parseCookies(request)[name];
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  try {
    const iv = b64urlToBytes(parts[0]);
    const ciphertext = b64urlToBytes(parts[1]);
    if (iv.length !== 12 || ciphertext.length < 17 || ciphertext.length > 4096) return null;
    const key = await securityEncryptionKey(env);
    const plaintext = await crypto.subtle.decrypt({ name:'AES-GCM', iv }, key, ciphertext);
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch { return null; }
}

async function serveProtectedAsset(request, env, pathname) {
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') return failClosed(new Error('ASSETS binding missing'));
  if (!isSafePath(pathname)) return notFound();
  const assetUrl = new URL(request.url);
  assetUrl.pathname = pathname;
  const response = await env.ASSETS.fetch(new Request(assetUrl, request));
  if (!response || response.status === 404) return notFound();
  const headers = new Headers(response.headers);
  applySecurityHeaders(headers);
  const cacheableStatic = /\.(?:js|css|png|jpe?g|webp|svg|ico)$/i.test(pathname);
  headers.set('Cache-Control', cacheableStatic ? 'private, max-age=300, stale-while-revalidate=60' : 'no-store');
  if (cacheableStatic) headers.append('Vary', 'Cookie');
  headers.set('X-Kalenel-Admin-Gate', 'worker');
  headers.set('X-Kalenel-Admin-Build', ADMIN_BUILD);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function loginPage(url, reason, status = 401) {
  const returnTo = canonicalizeAdminReturnTo(url.pathname + url.search);
  const body = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kalenel admin login</title><style>body{font-family:system-ui,sans-serif;background:#0f1115;color:#f7f3e8;display:grid;place-items:center;min-height:100vh;margin:0}.card{max-width:520px;padding:28px;border:1px solid #d4af3744;border-radius:18px;background:#171a22}a{display:inline-block;margin-top:16px;color:#111;background:#d4af37;padding:12px 16px;border-radius:12px;text-decoration:none;font-weight:800}.site-credit-watermark{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);padding:6px 10px;border-radius:999px;background:#0b0e12e8;color:#d7dbe2;font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none}</style></head><body><main class="card"><h1>Admin login vereist</h1><p>Deze beheeromgeving staat achter een Cloudflare Worker GitHub-login en daarna de bestaande Supabase admin/TOTP-controle.</p><p>Reden: ${escapeHtml(reason)}</p><a href="/login?return_to=${encodeURIComponent(returnTo)}">Login met GitHub</a></main><div class="site-credit-watermark" data-version-watermark>${ADMIN_PAGE_VERSION} - Made by Bruis</div></body></html>`;
  return new Response(body, { status, headers: secureHeaders({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Kalenel-Admin-Build': ADMIN_BUILD }) });
}

function oauthCompletePage(returnTo) {
  const safeReturnTo = canonicalizeAdminReturnTo(returnTo);
  const destination = isSecurityReturnTo(safeReturnTo)
    ? `https://${PUBLIC_HOST}${securityPageReturnTo(safeReturnTo)}`
    : isStaalReturnTo(safeReturnTo)
      ? `https://${PUBLIC_HOST}${staalPageReturnTo()}`
      : safeReturnTo;
  const href = escapeHtml(destination);
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${href}"><title>Kalenel admin login voltooid</title><style>body{font-family:system-ui,sans-serif;background:#0f1115;color:#f7f3e8;display:grid;place-items:center;min-height:100vh;margin:0}.card{max-width:520px;padding:28px;border:1px solid #d4af3744;border-radius:18px;background:#171a22}a{display:inline-block;margin-top:16px;color:#111;background:#d4af37;padding:12px 16px;border-radius:12px;text-decoration:none;font-weight:800}.site-credit-watermark{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);padding:6px 10px;border-radius:999px;background:#0b0e12e8;color:#d7dbe2;font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none}</style></head><body><main class="card"><h1>GitHub-login voltooid</h1><p>Je beveiligde sessie is gezet. Ga verder naar de adminomgeving via een same-origin navigatie.</p><a href="${href}">Verder naar admin</a></main><div class="site-credit-watermark" data-version-watermark>${ADMIN_PAGE_VERSION} - Made by Bruis</div></body></html>`;
}

function clearOauthAndDeny(message) {
  const headers = secureHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', expireCookie(OAUTH_COOKIE));
  return new Response(message, { status: 403, headers });
}

function failClosed(error) {
  return new Response('Forbidden', { status: 403, headers: secureHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Kalenel-Fail-Closed': 'true' }) });
}

function notFound() { return new Response('Not found', { status: 404, headers: secureHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }) }); }
function methodNotAllowed() { return new Response('Method not allowed', { status: 405, headers: secureHeaders({ Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }) }); }
function plain(text, status) { return new Response(text, { status, headers: secureHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }) }); }

function isProtectedPublicPath(pathname) { return PROTECTED_PUBLIC_PATTERNS.some((rx) => rx.test(pathname)); }
function isSafeRawUrl(raw) { try { const path = String(raw).split('://')[1]?.replace(/^[^/]+/, '') || '/'; return !/(?:^|\/|%2f)(?:\.|%2e){2}(?:\/|%2f|$)/i.test(path) && !/%5c/i.test(path); } catch { return false; } }
function isSafePath(pathname) { try { const p = decodeURIComponent(pathname); return p.startsWith('/') && !p.includes('\\') && !p.includes('\0') && !p.split('/').includes('..'); } catch { return false; } }
function sanitizeReturnTo(value) { if (!value) return ''; try { value = decodeURIComponent(String(value)); } catch { value = String(value); } value = String(value).trim(); if (/^\/\//.test(value) || /^[a-z][a-z0-9+.-]*:/i.test(value)) return ''; if (!value.startsWith('/')) value = `/${value}`; if (!isSafePath(value.split('?')[0])) return ''; if (value.startsWith('/oauth/') || value.startsWith('/login') || value.startsWith('/logout')) return '/admin.html'; return value.slice(0, 300); }
function now() { return Math.floor(Date.now() / 1000); }
function randomToken(bytes) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' }[m])); }
function escapeHtml(s) { return String(s).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c])); }

function requireEnv(env, keys) {
  for (const key of keys) if (!env[key]) throw new Error(`Missing ${key}`);
  if (String(env.COOKIE_SECRET || '').length < 32) throw new Error('COOKIE_SECRET too short');
  if (env.GITHUB_CLIENT_ID) getGithubClientId(env);
  if (env.GITHUB_CLIENT_SECRET) getGithubClientSecret(env);
}
function trimWrappedSecret(value) {
  return String(value || '').trim().replace(/^["']|["']$/g, '');
}
function getGithubClientId(env) {
  const value = trimWrappedSecret(env.GITHUB_CLIENT_ID);
  if (!/^[A-Za-z0-9_.-]{10,128}$/.test(value)) throw new Error('GITHUB_CLIENT_ID malformed');
  return value;
}
function getGithubClientSecret(env) {
  const raw = trimWrappedSecret(env.GITHUB_CLIENT_SECRET);
  const compact = raw.replace(/[^\x21-\x7e]+/g, '');
  const embeddedHexSecret = compact.match(/[a-f0-9]{40}/i);
  const value = embeddedHexSecret ? embeddedHexSecret[0] : compact;
  if (value.length < 10 || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('GITHUB_CLIENT_SECRET malformed');
  return value;
}
function normalizeGithubId(value) { return String(value || '').trim(); }
function normalizeGithubLogin(value) { return String(value || '').trim().toLowerCase(); }
function allowlistValues(value, normalizer) {
  return [...new Set(String(value || '').split(/[\s,;]+/).map(normalizer).filter(Boolean))].slice(0, 100);
}
function isAllowedGithubAccount(env, github) {
  const id = normalizeGithubId(github?.id);
  const login = normalizeGithubLogin(github?.login);
  const allowedIds = [
    ...allowlistValues(env.APPROVED_GITHUB_IDS, normalizeGithubId),
    normalizeGithubId(env.APPROVED_GITHUB_ID)
  ].filter(Boolean);
  const allowedLogins = [
    ...allowlistValues(env.APPROVED_GITHUB_LOGINS, normalizeGithubLogin),
    normalizeGithubLogin(env.APPROVED_GITHUB_LOGIN)
  ].filter(Boolean);
  return !!(
    (id && allowedIds.some(value => constantTimeEqual(id, value))) ||
    (login && allowedLogins.some(value => constantTimeEqual(login, value)))
  );
}
function constantTimeEqual(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let out = 0; for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i); return out === 0; }

function parseCookies(request) { const raw = request.headers.get('Cookie') || ''; const out = {}; for (const part of raw.split(';')) { const idx = part.indexOf('='); if (idx > -1) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim(); } return out; }
async function readSignedCookie(request, env, name) { const raw = parseCookies(request)[name]; if (!raw) return null; const [payload, sig] = raw.split('.'); if (!payload || !sig) return null; const expected = await hmac(env, payload); if (!constantTimeEqual(sig, expected)) return null; const text = atob(payload.replace(/-/g, '+').replace(/_/g, '/')); return JSON.parse(text); }
async function signedCookie(env, name, value, maxAge, sameSite = 'Strict') { const payload = btoa(JSON.stringify(value)).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' }[m])); const sig = await hmac(env, payload); return `${name}=${payload}.${sig}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=${sameSite}`; }
async function signedDomainCookie(env, name, value, maxAge, path = '/') { const payload = btoa(JSON.stringify(value)).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' }[m])); const sig = await hmac(env, payload); return `${name}=${payload}.${sig}; Max-Age=${maxAge}; Domain=${PUBLIC_HOST}; Path=${path}; HttpOnly; Secure; SameSite=Strict`; }
function expireCookie(name) { return `${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`; }
function expireDomainCookie(name, path = '/') { return `${name}=; Max-Age=0; Domain=${PUBLIC_HOST}; Path=${path}; HttpOnly; Secure; SameSite=Strict`; }
async function hmac(env, payload) { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.COOKIE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)); return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' }[m])); }
async function readAttemptCookie(request, env) { const v = await readSignedCookie(request, env, ATTEMPT_COOKIE); if (!v || v.kind !== 'attempts' || v.resetAt <= now()) return { count: 0, resetAt: now() + ATTEMPT_WINDOW_SECONDS }; return v; }
function bumpAttempts(v) { return { kind: 'attempts', count: Number(v.count || 0) + 1, resetAt: v.resetAt || (now() + ATTEMPT_WINDOW_SECONDS) }; }

function withPublicSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  applyPublicSecurityHeaders(headers);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function applyPublicSecurityHeaders(headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), payment=()');
}

function secureHeaders(init = {}) { const headers = new Headers(init); applySecurityHeaders(headers); return headers; }
function applySecurityViewerHeaders(headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Content-Security-Policy', "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
}

function applySecurityHeaders(headers) {
  headers.set('Strict-Transport-Security', HSTS_HEADER_VALUE);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Content-Security-Policy', "default-src 'self' https://uiqntazgnrxwliaidkmy.supabase.co; connect-src 'self' https://uiqntazgnrxwliaidkmy.supabase.co https://api.github.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://github.com");
}

export const __test = { signedCookie, expireCookie, sanitizeReturnTo, isProtectedPublicPath, isAllowedGithubAccount, adminAssetPath, canonicalAdminRedirectTarget, canonicalizeAdminReturnTo, sanitizeHomeReturnTo, isHomeAllowedGithubAccount, signedTokenValue, readSignedTokenValue, removeCookie, readAttemptCookie, clearHomeOriginCache, isStaalPath, isStaalReturnTo };
