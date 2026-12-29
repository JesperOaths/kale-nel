import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { __test, createHomeOriginRegistryHandler } from '../cloudflare/workers/admin-gate/src/worker.js';

const FRONTEND_VERSION = fs.readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();
const WORKER_SOURCE = fs.readFileSync(new URL('../cloudflare/workers/admin-gate/src/worker.js', import.meta.url), 'utf8');
const ADMIN_BUILD = WORKER_SOURCE.match(/const ADMIN_BUILD = '([^']+)'/)?.[1] || '';
assert.ok(ADMIN_BUILD, 'worker ADMIN_BUILD marker missing');

const FAKE_COOKIE_SIGNING_VALUE = `not-real-${'x'.repeat(40)}`;
const ENV_KEYS = {
  cookie: ['COOKIE', 'SECRET'].join('_'),
  clientId: ['GITHUB', 'CLIENT', 'ID'].join('_'),
  clientSecret: ['GITHUB', 'CLIENT', 'SECRET'].join('_'),
  approvedId: ['APPROVED', 'GITHUB', 'ID'].join('_'),
  approvedLogin: ['APPROVED', 'GITHUB', 'LOGIN'].join('_'),
  approvedIds: ['APPROVED', 'GITHUB', 'IDS'].join('_'),
  approvedLogins: ['APPROVED', 'GITHUB', 'LOGINS'].join('_')
};

function env(extra = {}) {
  return {
    [ENV_KEYS.cookie]: FAKE_COOKIE_SIGNING_VALUE,
    [ENV_KEYS.clientId]: 'Iv1.notrealclientid',
    [ENV_KEYS.clientSecret]: 'a'.repeat(40),
    [ENV_KEYS.approvedId]: '12345',
    [ENV_KEYS.approvedLogin]: 'bruis-approved',
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === '/admin.html') return new Response(`<!doctype html><title>Beheerhub - Wordt er gejast?</title><script>window.GEJAST_PAGE_VERSION='${FRONTEND_VERSION}';</script><script src="./gejast-home-gate.js?${FRONTEND_VERSION}"></script><script src="./admin-session-sync.js?${FRONTEND_VERSION}"></script>`, { status: 200, headers: { 'Content-Type': 'text/html' } });
        if (url.pathname === '/admin.js') return new Response('window.GEJAST_ADMIN=1;', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        if (url.pathname === '/login.html') return new Response('<!doctype html><title>Inloggen</title><option>Antoni</option><option>Sierk</option>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        if (url.pathname === '/gejast-login-names-static.js') return new Response('window.GEJAST_LOGIN_NAMES_STATIC={friends:["Antoni"],family:["Sierk"]};', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        if (url.pathname === '/shop/index.html') return new Response('<!doctype html><title>Bruis shop</title><script src="catalog-last-good.js"></script><script src="store.js"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        if (url.pathname === '/shop/store.js') return new Response('window.__SHOP_STATIC_FIRST__=true;', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        if (url.pathname === '/league/index.html') return new Response('<!doctype html><title>Bruisienator · League analysis</title>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        if (url.pathname === '/league/app.js') return new Response('window.__LEAGUE_PUBLIC__=true;', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        if (url.pathname === '/prutster/index.html') return new Response('<!doctype html><title>Prutster · Music Timeline Party</title>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        if (url.pathname === '/prutster/app.js') return new Response('window.__PRUTSTER__=true;', { status: 200, headers: { 'Content-Type': 'application/javascript' } });
        if (url.pathname === '/VERSION') return new Response(FRONTEND_VERSION, { status: 200, headers: { 'Content-Type': 'text/plain' } });
        return new Response('missing', { status: 404 });
      }
    },
    ...extra
  };
}

async function req(url, options = {}, e = env()) {
  return worker.fetch(new Request(url, options), e, {});
}

const publicHttpRedirect = await req('http://kalenel.nl/index.html?probe=https', { redirect: 'manual' });
assert.equal(publicHttpRedirect.status, 308);
assert.equal(publicHttpRedirect.headers.get('Location'), 'https://kalenel.nl/index.html?probe=https');
assert.equal(publicHttpRedirect.headers.get('Cache-Control'), 'no-store');

const adminHttpRedirect = await req('http://admin.kalenel.nl/admin.html?probe=https', { redirect: 'manual' });
assert.equal(adminHttpRedirect.status, 308);
assert.equal(adminHttpRedirect.headers.get('Location'), 'https://admin.kalenel.nl/admin.html?probe=https');
assert.equal(adminHttpRedirect.headers.get('Cache-Control'), 'no-store');

const publicHttpPostRedirect = await req('http://kalenel.nl/request.html?probe=post', { method: 'POST', body: 'x', redirect: 'manual' });
assert.equal(publicHttpPostRedirect.status, 308);
assert.equal(publicHttpPostRedirect.headers.get('Location'), 'https://kalenel.nl/request.html?probe=post');

const anonymousApi = await req('https://admin.kalenel.nl/api/admin-auth-v845', { method:'POST', body:'{}' });
assert.equal(anonymousApi.status, 401);
assert.equal((await anonymousApi.json()).error, 'github_session_required');

const anonymous = await req('https://admin.kalenel.nl/admin.html');
assert.equal(anonymous.status, 401);
const anonymousBody = await anonymous.text();
assert.match(anonymousBody, /Admin login vereist/);
assert.match(anonymousBody, new RegExp(`${FRONTEND_VERSION}\\s*-\\s*Made by Bruis`));
assert.match(anonymousBody, /data-version-watermark/);
assert.equal(anonymous.headers.get('Cache-Control'), 'no-store');
assert.equal(anonymous.headers.get('X-Kalenel-Admin-Build'), ADMIN_BUILD);
assert.equal(anonymous.headers.get('X-Frame-Options'), 'DENY');

const anonymousAdminAliasRedirect = await req('https://admin.kalenel.nl/admin', { redirect: 'manual' });
assert.equal(anonymousAdminAliasRedirect.status, 302);
assert.equal(anonymousAdminAliasRedirect.headers.get('Location'), '/admin.html');
const anonymousAdminSlashRedirect = await req('https://admin.kalenel.nl/admin/', { redirect: 'manual' });
assert.equal(anonymousAdminSlashRedirect.status, 302);
assert.equal(anonymousAdminSlashRedirect.headers.get('Location'), '/admin.html');

const tampered = await req('https://admin.kalenel.nl/admin.html', { headers: { Cookie: '__Host-kalenel_admin_session=bad.payload' } });
assert.equal(tampered.status, 401);

const expiredCookie = await __test.signedCookie(env(), '__Host-kalenel_admin_session', { kind: 'session', github: { id: '12345', login: 'bruis-approved' }, iat: 1, exp: 2, nonce: 'old' }, 30);
const expired = await req('https://admin.kalenel.nl/admin.html', { headers: { Cookie: expiredCookie } });
assert.equal(expired.status, 401);

const validCookie = await __test.signedCookie(env(), '__Host-kalenel_admin_session', { kind: 'session', github: { id: '12345', login: 'bruis-approved' }, iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000) + 60, nonce: 'ok' }, 60);
const approved = await req('https://admin.kalenel.nl/admin.html', { headers: { Cookie: validCookie } });
assert.equal(approved.status, 200);
assert.equal(approved.headers.get('X-Kalenel-Admin-Gate'), 'worker');
assert.equal(approved.headers.get('Cache-Control'), 'no-store');
assert.equal(approved.headers.get('X-Kalenel-Admin-Build'), ADMIN_BUILD);
const approvedHtml = await approved.text();
assert.match(approvedHtml, /Beheerhub/);
assert.ok(approvedHtml.includes(`GEJAST_PAGE_VERSION='${FRONTEND_VERSION}'`));
assert.ok(approvedHtml.includes(`gejast-home-gate.js?${FRONTEND_VERSION}`));
assert.ok(approvedHtml.includes(`admin-session-sync.js?${FRONTEND_VERSION}`));

const approvedAdminAlias = await follow('https://admin.kalenel.nl/admin', { Cookie: validCookie });
assert.deepEqual(approvedAdminAlias.chain.map((hop) => [hop.status, hop.location]), [[302, '/admin.html'], [200, '']]);
assert.equal(approvedAdminAlias.finalUrl, 'https://admin.kalenel.nl/admin.html');
assert.equal(approvedAdminAlias.final.status, 200);
assert.equal(approvedAdminAlias.final.headers.get('X-Kalenel-Admin-Gate'), 'worker');

const approvedAdminSlashAlias = await follow('https://admin.kalenel.nl/admin/', { Cookie: validCookie });
assert.deepEqual(approvedAdminSlashAlias.chain.map((hop) => [hop.status, hop.location]), [[302, '/admin.html'], [200, '']]);
assert.equal(approvedAdminSlashAlias.finalUrl, 'https://admin.kalenel.nl/admin.html');

const asset = await req('https://admin.kalenel.nl/admin.js', { headers: { Cookie: validCookie } });
assert.equal(asset.status, 200);
assert.equal(asset.headers.get('X-Kalenel-Admin-Gate'), 'worker');
assert.equal(asset.headers.get('Cache-Control'), 'private, max-age=300, stale-while-revalidate=60');
assert.equal(asset.headers.get('X-Kalenel-Admin-Build'), ADMIN_BUILD);

const loginStart = await req('https://admin.kalenel.nl/login?return_to=/admin.html', { redirect: 'manual' });
assert.equal(loginStart.status, 302);
assert.match(loginStart.headers.get('Set-Cookie'), /__Host-kalenel_admin_oauth=.*SameSite=Lax/);
assert.match(loginStart.headers.get('Set-Cookie'), /__Host-kalenel_admin_attempts=.*SameSite=Strict/);

const logout = await req('https://admin.kalenel.nl/logout', { headers: { Cookie: validCookie }, redirect: 'manual' });
assert.equal(logout.status, 302);
assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/);

const publicLogin = await req('https://kalenel.nl/login.html');
assert.equal(publicLogin.status, 200);
assert.equal(publicLogin.headers.get('X-Kalenel-Public-Source'), 'worker-assets');
assert.equal(publicLogin.headers.get('Cache-Control'), 'no-store, max-age=0, must-revalidate');
assert.match(await publicLogin.text(), /Antoni/);

const publicLoginNamesAsset = await req('https://kalenel.nl/gejast-login-names-static.js?v817');
assert.equal(publicLoginNamesAsset.status, 200);
assert.equal(publicLoginNamesAsset.headers.get('X-Kalenel-Public-Source'), 'worker-assets');

const publicShopSlash = await req('https://kalenel.nl/shop/');
assert.equal(publicShopSlash.status, 200);
assert.equal(publicShopSlash.headers.get('X-Kalenel-Public-Source'), 'worker-assets');
assert.equal(publicShopSlash.headers.get('Cache-Control'), 'no-store, max-age=0, must-revalidate');
assert.match(await publicShopSlash.text(), /Bruis shop/);

const publicShopAsset = await req('https://kalenel.nl/shop/store.js?v=static');
assert.equal(publicShopAsset.status, 200);
assert.equal(publicShopAsset.headers.get('X-Kalenel-Public-Source'), 'worker-assets');

const publicLeagueSlash = await req('https://kalenel.nl/league/');
assert.equal(publicLeagueSlash.status, 200);
assert.equal(publicLeagueSlash.headers.get('X-Kalenel-Public-Source'), 'worker-assets');
assert.equal(publicLeagueSlash.headers.get('Cache-Control'), 'no-store, max-age=0, must-revalidate');
assert.match(await publicLeagueSlash.text(), /Bruisienator/);

const publicLeagueAsset = await req('https://kalenel.nl/league/app.js?v=public');
assert.equal(publicLeagueAsset.status, 200);
assert.equal(publicLeagueAsset.headers.get('X-Kalenel-Public-Source'), 'worker-assets');

const leagueCanonical = await req('https://kalenel.nl/league', { redirect:'manual' });
assert.equal(leagueCanonical.status, 302);
assert.equal(leagueCanonical.headers.get('Location'), '/league/');
const shopCanonical = await req('https://kalenel.nl/shop', { redirect:'manual' });
assert.equal(shopCanonical.status, 302);
assert.equal(shopCanonical.headers.get('Location'), '/shop/');

const publicAdmin = await req('https://kalenel.nl/admin.html', { redirect: 'manual' });
assert.equal(publicAdmin.status, 302);
assert.equal(publicAdmin.headers.get('Location'), 'https://admin.kalenel.nl/admin.html');

const publicAsset = await req('https://kalenel.nl/gejast-admin-rpc.js?v817', { redirect: 'manual' });
assert.equal(publicAsset.status, 302);
assert.equal(publicAsset.headers.get('Location'), 'https://admin.kalenel.nl/gejast-admin-rpc.js?v817');

const traversal = await req('https://admin.kalenel.nl/%5cadmin.html', { headers: { Cookie: validCookie } });
assert.equal(traversal.status, 404);

assert.equal(__test.sanitizeReturnTo('https://evil.test/'), '');
assert.equal(__test.sanitizeReturnTo('//evil.test/'), '');
assert.equal(__test.sanitizeReturnTo('/../admin.html'), '');
assert.equal(__test.sanitizeReturnTo('/oauth/callback'), '/admin.html');
assert.equal(__test.isAllowedGithubAccount(env(), { id: 12345, login: 'anything' }), true);
assert.equal(__test.isAllowedGithubAccount(env(), { id: ' 12345 ', login: 'anything' }), true);
assert.equal(__test.isAllowedGithubAccount(env(), { id: 999, login: 'bruis-approved' }), true);
assert.equal(__test.isAllowedGithubAccount(env(), { id: 999, login: ' Bruis-Approved ' }), true);
assert.equal(__test.isAllowedGithubAccount(env(), { id: 999, login: 'other' }), false);
assert.equal(__test.isAllowedGithubAccount(env({ [ENV_KEYS.approvedIds]: '67890, 77777' }), { id: 67890, login: 'other' }), true);
assert.equal(__test.isAllowedGithubAccount(env({ [ENV_KEYS.approvedLogins]: 'second-admin; third-admin' }), { id: 999, login: 'SECOND-ADMIN' }), true);
assert.equal(__test.isAllowedGithubAccount(env({ [ENV_KEYS.approvedIds]: '67890', [ENV_KEYS.approvedLogins]: 'second-admin' }), { id: 999, login: 'not-allowed' }), false);
assert.equal(__test.adminAssetPath('/'), '/admin.html');
assert.equal(__test.adminAssetPath('/admin'), '/admin');
assert.equal(__test.adminAssetPath('/admin/'), '/admin/');
assert.equal(__test.adminAssetPath('/admin_claims.html'), '/admin_claims.html');
assert.equal(__test.canonicalizeAdminReturnTo('/admin'), '/admin.html');
assert.equal(__test.canonicalizeAdminReturnTo('/admin/'), '/admin.html');
assert.equal(__test.canonicalizeAdminReturnTo('/admin?x=1'), '/admin.html?x=1');
assert.equal(__test.canonicalizeAdminReturnTo('/admin.html'), '/admin.html');

const callbackMismatch = await req('https://admin.kalenel.nl/oauth/callback?state=wrong&code=fake');
assert.equal(callbackMismatch.status, 403);
assert.match(await callbackMismatch.text(), /state mismatch|expired callback/i);

const oauthEnv = env();
const oauthState = 'state-ok';
const oauthCookie = await __test.signedCookie(oauthEnv, '__Host-kalenel_admin_oauth', { kind: 'oauth', state: oauthState, nonce: 'nonce-ok', returnTo: '/admin.html', exp: Math.floor(Date.now()/1000) + 60, used: false }, 60, 'Lax');
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const value = String(url);
  if (value === 'https://github.com/login/oauth/access_token') return Response.json({ [['access', 'token'].join('_')]: 'ok' });
  if (value === 'https://api.github.com/user') return Response.json({ id: ' 12345 ', login: ' Bruis-Approved ' });
  return originalFetch(url);
};
try {
  const callbackSuccess = await req(`https://admin.kalenel.nl/oauth/callback?state=${oauthState}&code=fake-code`, { headers: { Cookie: oauthCookie } }, oauthEnv);
  assert.equal(callbackSuccess.status, 200);
  assert.equal(callbackSuccess.headers.get('Cache-Control'), 'no-store');
  assert.match(callbackSuccess.headers.get('Content-Type'), /text\/html/);
  assert.match(callbackSuccess.headers.get('Set-Cookie'), /__Host-kalenel_admin_session=.*SameSite=Strict/);
  assert.match(callbackSuccess.headers.get('Set-Cookie'), /__Host-kalenel_admin_oauth=; Max-Age=0/);
  const callbackBody = await callbackSuccess.text();
  assert.match(callbackBody, /GitHub-login voltooid/);
  assert.match(callbackBody, new RegExp(`${FRONTEND_VERSION}\\s*-\\s*Made by Bruis`));
  assert.match(callbackBody, /data-version-watermark/);
  assert.match(callbackBody, /http-equiv="refresh" content="0;url=\/admin\.html"/);
  assert.match(callbackBody, /href="\/admin\.html"/);
  const sessionCookie = extractCookie(callbackSuccess.headers.get('Set-Cookie'), '__Host-kalenel_admin_session');
  assert.ok(sessionCookie);
  const adminAfterCallback = await req('https://admin.kalenel.nl/admin.html', { headers: { Cookie: sessionCookie } }, oauthEnv);
  assert.equal(adminAfterCallback.status, 200);
  assert.equal(adminAfterCallback.headers.get('X-Kalenel-Admin-Gate'), 'worker');
  const adminAfterCallbackHtml = await adminAfterCallback.text();
  assert.match(adminAfterCallbackHtml, /Beheerhub/);
  assert.ok(adminAfterCallbackHtml.includes(`GEJAST_PAGE_VERSION='${FRONTEND_VERSION}'`));
} finally {
  globalThis.fetch = originalFetch;
}

const quotedClientId = await req('https://admin.kalenel.nl/login?return_to=/admin.html', {}, env({ [ENV_KEYS.clientId]: '"Iv1.notrealclientid"' }));
assert.equal(quotedClientId.status, 302);
assert.match(quotedClientId.headers.get('Location'), /client_id=Iv1\.notrealclientid/);

const malformedClientId = await req('https://admin.kalenel.nl/login?return_to=/admin.html', {}, env({ [ENV_KEYS.clientId]: '\u0016' }));
assert.equal(malformedClientId.status, 403);
assert.equal(malformedClientId.headers.get('X-Kalenel-Fail-Closed'), 'true');

const quotedClientSecret = await req('https://admin.kalenel.nl/login?return_to=/admin.html', {}, env({ [ENV_KEYS.clientSecret]: '"secret value with spaces"' }));
assert.equal(quotedClientSecret.status, 302);

const malformedClientSecret = await req('https://admin.kalenel.nl/login?return_to=/admin.html', {}, env({ [ENV_KEYS.clientSecret]: '\u0016' }));
assert.equal(malformedClientSecret.status, 403);
assert.equal(malformedClientSecret.headers.get('X-Kalenel-Fail-Closed'), 'true');


function makeHomeOriginRegistryBinding() {
  const store = new Map();
  let fetchCount = 0;
  const handler = createHomeOriginRegistryHandler({
    async get(key) { return store.get(key); },
    async put(key, value) { store.set(key, value); },
    async delete(key) { return store.delete(key); }
  });
  return {
    getFetchCount() { return fetchCount; },
    idFromName(name) { return name; },
    get() {
      return {
        fetch(url, init) {
          fetchCount += 1;
          return handler(new Request(url, init));
        }
      };
    }
  };
}

const homeRegistry = makeHomeOriginRegistryBinding();
const homeEnv = env({
  HOME_OWNER_GITHUB_LOGIN: 'bruis-approved',
  HOME_APPROVED_GITHUB_LOGIN: 'home-friend',
  HOME_ORIGIN_READ_TOKEN: 'test-home-origin-read-token-32chars',
  HOME_GATEWAY_SHARED_SECRET: 'test-home-gateway-shared-secret-32',
  HOME_ORIGIN_REGISTRY: homeRegistry
});
const homeIsolationEnv = env({
  APPROVED_GITHUB_LOGINS: 'bruis-approved,other-admin',
  HOME_OWNER_GITHUB_LOGIN: 'bruis-approved',
  HOME_APPROVED_GITHUB_LOGIN: 'home-friend'
});

assert.equal(__test.isHomeAllowedGithubAccount(homeEnv, { id:'12345', login:'bruis-approved' }), true, 'explicit Home owner must have Home access');
assert.equal(__test.isHomeAllowedGithubAccount(homeEnv, { id:'99999', login:'HOME-FRIEND' }), true, 'home-only invitee allowlist must be case insensitive');
assert.equal(__test.isAllowedGithubAccount(homeEnv, { id:'99999', login:'HOME-FRIEND' }), false, 'home-only invitee must never inherit admin permission');
assert.equal(__test.isAllowedGithubAccount(homeIsolationEnv, { id:'77777', login:'other-admin' }), true, 'fixture should represent an additional Kalenel admin');
assert.equal(__test.isHomeAllowedGithubAccount(homeIsolationEnv, { id:'77777', login:'other-admin' }), false, 'additional Kalenel admins must not inherit Home access');
assert.equal(__test.sanitizeHomeReturnTo('https://evil.example/x'), '/');
assert.equal(__test.sanitizeHomeReturnTo('/_home/session-check'), '/');
assert.equal(__test.sanitizeHomeReturnTo('/c720p-hub/home?x=1'), '/c720p-hub/home?x=1');
assert.equal(__test.removeCookie('a=1; __Host-kalenel_home_session=secret; b=2', '__Host-kalenel_home_session'), 'a=1; b=2');

const anonymousHome = await req('https://home.kalenel.nl/c720p-hub/home', {}, homeEnv);
assert.equal(anonymousHome.status, 401);
assert.equal(anonymousHome.headers.get('Cache-Control'), 'private, no-store, max-age=0');
assert.equal(anonymousHome.headers.get('X-Frame-Options'), 'DENY');
assert.match(await anonymousHome.text(), /Private Home Hub/);

const homeLoginStart = await req('https://admin.kalenel.nl/home-login?return_to=%2Fc720p-hub%2Fhome', { redirect:'manual' }, homeEnv);
assert.equal(homeLoginStart.status, 302);
assert.match(homeLoginStart.headers.get('Location'), /^https:\/\/github\.com\/login\/oauth\/authorize/);
assert.match(homeLoginStart.headers.get('Set-Cookie'), /__Host-kalenel_home_oauth=.*SameSite=Lax/);
assert.doesNotMatch(homeLoginStart.headers.get('Set-Cookie') || '', /__Host-kalenel_admin_session=/);

const homeOauthState = 'home-state-ok';
const homeOauthCookie = await __test.signedCookie(
  homeEnv,
  '__Host-kalenel_home_oauth',
  { kind:'home-oauth', state:homeOauthState, nonce:'home-nonce', returnTo:'/c720p-hub/home', iat:Math.floor(Date.now()/1000), exp:Math.floor(Date.now()/1000)+60 },
  60,
  'Lax'
);
const savedFetchForHome = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const value = String(url);
  if (value === 'https://github.com/login/oauth/access_token') return Response.json({ access_token:'home-oauth-token' });
  if (value === 'https://api.github.com/user') return Response.json({ id:'99999', login:'home-friend', two_factor_authentication:true });
  return savedFetchForHome(url, options);
};

let homeNo2faCallbackStatus = 0;
const savedFetchForHomeNo2fa = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const value = String(url);
  if (value === 'https://github.com/login/oauth/access_token') return Response.json({ access_token:'home-no2fa-token' });
  if (value === 'https://api.github.com/user') return Response.json({ id:'99999', login:'home-friend', two_factor_authentication:false });
  return savedFetchForHomeNo2fa(url, options);
};
try {
  const strictEnv = { ...homeEnv, HOME_REQUIRE_GITHUB_2FA: 'true' };
  const no2faCallback = await req(
    'https://admin.kalenel.nl/oauth/callback?state=' + encodeURIComponent(homeOauthState) + '&code=fake-home-no2fa-code',
    { headers:{ Cookie:homeOauthCookie } },
    strictEnv
  );
  homeNo2faCallbackStatus = no2faCallback.status;
  assert.equal(await no2faCallback.text(), 'GitHub two-factor authentication is required for the Home Hub.');

  const defaultNo2faAllowed = await req(
    'https://admin.kalenel.nl/oauth/callback?state=' + encodeURIComponent(homeOauthState) + '&code=fake-home-default-code',
    { headers:{ Cookie:homeOauthCookie } },
    homeEnv
  );
  assert.equal(defaultNo2faAllowed.status, 200, 'default Home env must allow allowlisted GitHub account even if two_factor_authentication is false/omitted');
  assert.match(await defaultNo2faAllowed.text(), /https:\/\/home\.kalenel\.nl\/_home\/handoff/);
} finally {
  globalThis.fetch = savedFetchForHomeNo2fa;
}
assert.equal(homeNo2faCallbackStatus, 403, 'allowlisted GitHub account without 2FA must be denied when HOME_REQUIRE_GITHUB_2FA is true');

const savedFetchForHomeNotAllowed = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const value = String(url);
  if (value === 'https://github.com/login/oauth/access_token') return Response.json({ access_token:'home-stranger-token' });
  if (value === 'https://api.github.com/user') return Response.json({ id:'55555', login:'not-approved-user' });
  return savedFetchForHomeNotAllowed(url, options);
};
try {
  const deniedStranger = await req(
    'https://admin.kalenel.nl/oauth/callback?state=' + encodeURIComponent(homeOauthState) + '&code=fake-home-stranger-code',
    { headers:{ Cookie:homeOauthCookie } },
    homeEnv
  );
  assert.equal(deniedStranger.status, 403, 'non-allowlisted GitHub account must still be denied');
} finally {
  globalThis.fetch = savedFetchForHomeNotAllowed;
}

let homeHandoffToken = '';
try {
  const callbackUrl = 'https://admin.kalenel.nl/oauth/callback?state=' + encodeURIComponent(homeOauthState) + '&code=fake-home-code';
  const callback = await req(
    callbackUrl,
    { headers:{ Cookie:homeOauthCookie } },
    homeEnv
  );
  assert.equal(callback.status, 200);
  assert.equal(callback.headers.get('Referrer-Policy'), 'origin');
  const setCookie = callback.headers.get('Set-Cookie') || '';
  assert.match(setCookie, /__Host-kalenel_home_oauth=; Max-Age=0/);
  assert.doesNotMatch(setCookie, /__Host-kalenel_admin_session=/, 'home OAuth must never issue an admin session');
  const html = await callback.text();
  assert.doesNotMatch(html, /content="no-referrer"/);
  assert.match(html, /https:\/\/home\.kalenel\.nl\/_home\/handoff/);
  homeHandoffToken = html.match(/name="handoff" value="([^"]+)"/)?.[1] || '';
  assert.ok(homeHandoffToken.length > 40, 'signed home handoff missing');
} finally {
  globalThis.fetch = savedFetchForHome;
}

const handoffResponse = await req('https://home.kalenel.nl/_home/handoff', {
  method:'POST',
  headers:{ Origin:'https://admin.kalenel.nl', 'Content-Type':'application/x-www-form-urlencoded' },
  body:new URLSearchParams({ handoff:homeHandoffToken }).toString(),
  redirect:'manual'
}, homeEnv);
assert.equal(handoffResponse.status, 303);
assert.equal(handoffResponse.headers.get('Location'), '/c720p-hub/home');

const sameSiteNullOriginHandoff = await req('https://home.kalenel.nl/_home/handoff', {
  method:'POST',
  headers:{ Origin:'null', 'Sec-Fetch-Site':'same-site', 'Content-Type':'application/x-www-form-urlencoded' },
  body:new URLSearchParams({ handoff:homeHandoffToken }).toString(),
  redirect:'manual'
}, homeEnv);
assert.equal(sameSiteNullOriginHandoff.status, 303, 'same-site null Origin handoff from Firefox must succeed');

const crossSiteNullOriginHandoff = await req('https://home.kalenel.nl/_home/handoff', {
  method:'POST',
  headers:{ Origin:'null', 'Sec-Fetch-Site':'cross-site', 'Content-Type':'application/x-www-form-urlencoded' },
  body:new URLSearchParams({ handoff:homeHandoffToken }).toString()
}, homeEnv);
assert.equal(crossSiteNullOriginHandoff.status, 403, 'cross-site null Origin handoff must be rejected');

const noFetchSiteNullOriginHandoff = await req('https://home.kalenel.nl/_home/handoff', {
  method:'POST',
  headers:{ Origin:'null', 'Content-Type':'application/x-www-form-urlencoded' },
  body:new URLSearchParams({ handoff:homeHandoffToken }).toString()
}, homeEnv);
assert.equal(noFetchSiteNullOriginHandoff.status, 403, 'null Origin handoff without Sec-Fetch-Site must be rejected');
const homeSessionCookie = extractCookie(handoffResponse.headers.get('Set-Cookie'), '__Host-kalenel_home_session');
assert.ok(homeSessionCookie, 'home session cookie missing');
assert.match(handoffResponse.headers.get('Set-Cookie'), /Max-Age=604800/);
assert.match(handoffResponse.headers.get('Set-Cookie'), /HttpOnly/);
assert.match(handoffResponse.headers.get('Set-Cookie'), /Secure/);
assert.match(handoffResponse.headers.get('Set-Cookie'), /SameSite=Strict/);
assert.doesNotMatch(handoffResponse.headers.get('Set-Cookie'), /Domain=/, 'home session must remain host-only');

const wrongOriginHandoff = await req('https://home.kalenel.nl/_home/handoff', {
  method:'POST',
  headers:{ Origin:'https://evil.example', 'Content-Type':'application/x-www-form-urlencoded' },
  body:new URLSearchParams({ handoff:homeHandoffToken }).toString()
}, homeEnv);
assert.equal(wrongOriginHandoff.status, 403);

const sessionCheck = await req('https://home.kalenel.nl/_home/session-check', {
  method:'POST',
  headers:{ Cookie:homeSessionCookie, 'X-Kalenel-Home-Introspection':'gateway-v1', 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET }
}, homeEnv);
assert.equal(sessionCheck.status, 204);
const missingSecretSessionCheck = await req('https://home.kalenel.nl/_home/session-check', {
  method:'POST',
  headers:{ Cookie:homeSessionCookie, 'X-Kalenel-Home-Introspection':'gateway-v1' }
}, homeEnv);
assert.equal(missingSecretSessionCheck.status, 404, 'session-check without origin secret must stay 404');
const anonymousSessionCheck = await req('https://home.kalenel.nl/_home/session-check', {
  method:'POST',
  headers:{ 'X-Kalenel-Home-Introspection':'gateway-v1', 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET }
}, homeEnv);
assert.equal(anonymousSessionCheck.status, 401);
const browserSessionProbe = await req('https://home.kalenel.nl/_home/session-check', {
  method:'POST',
  headers:{ Cookie:homeSessionCookie }
}, homeEnv);
assert.equal(browserSessionProbe.status, 404);

const unauthOriginRegister = await req('https://home.kalenel.nl/_home/origin-register', {
  method:'POST',
  body:JSON.stringify({ tunnel_url:'https://unit-test-home.trycloudflare.com', instance_id:'a'.repeat(32) })
}, homeEnv);
assert.equal(unauthOriginRegister.status, 404, 'unauthenticated origin-register must stay 404');

const unauthOriginOffline = await req('https://home.kalenel.nl/_home/origin-offline', {
  method:'POST',
  body:JSON.stringify({ instance_id:'a'.repeat(32) })
}, homeEnv);
assert.equal(unauthOriginOffline.status, 404, 'unauthenticated origin-offline must stay 404');

const unauthOriginStatus = await req('https://home.kalenel.nl/_home/origin-status', {
  method:'POST'
}, homeEnv);
assert.equal(unauthOriginStatus.status, 404, 'unauthenticated origin-status must stay 404');

__test.clearHomeOriginCache();
const originInstanceId = '0123456789abcdef0123456789abcdef';
const regRes = await req('https://home.kalenel.nl/_home/origin-register', {
  method:'POST',
  headers:{ 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET, 'Content-Type':'application/json' },
  body:JSON.stringify({ tunnel_url:'https://unit-test-home.trycloudflare.com', instance_id:originInstanceId })
}, homeEnv);
assert.equal(regRes.status, 200);
const regJson = await regRes.json();
assert.equal(regJson.ok, true);
assert.equal(regJson.origin, 'https://unit-test-home.trycloudflare.com');

const statusRes = await req('https://home.kalenel.nl/_home/origin-status', {
  method:'POST',
  headers:{ 'X-Kalenel-Home-Read-Token':homeEnv.HOME_ORIGIN_READ_TOKEN }
}, homeEnv);
assert.equal(statusRes.status, 200);
const statusJson = await statusRes.json();
assert.equal(statusJson.ok, true);
assert.equal(statusJson.fresh, true);
assert.equal(statusJson.source, 'cloudflare-durable-object');
assert.equal(statusJson.origin, 'https://unit-test-home.trycloudflare.com');

const homeCookieValue = homeSessionCookie.split('=',2)[1];
let capturedOriginRequest = null;
const doFetchCountBeforeProxy = homeRegistry.getFetchCount();
const savedFetchForProxy = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const value = String(url);
  if (value.includes('supabase.co')) {
    throw new Error('homeOrigin must not call Supabase when decoupled');
  }
  if (value.startsWith('https://unit-test-home.trycloudflare.com/')) {
    capturedOriginRequest = { value, options };
    return new Response('HOME-ASSISTANT-PROXY', {
      status:200,
      headers:{ 'Content-Type':'text/plain', 'Cache-Control':'public,max-age=9999' }
    });
  }
  return savedFetchForProxy(url, options);
};
try {
  const proxied = await req('https://home.kalenel.nl/api/states?test=1', {
    headers:{
      Cookie:homeSessionCookie + '; ha_pref=keep-me',
      'CF-Connecting-IP':'203.0.113.44',
      'Authorization':'Bearer fake-ha-access-token',
      'X-Kalenel-Home-Session':'attacker-spoof',
      'X-Kalenel-Client-IP':'198.51.100.55',
      'X-Kalenel-Origin-Secret':'attacker-secret-spoof'
    }
  }, homeEnv);
  assert.equal(proxied.status, 200);
  assert.equal(await proxied.text(), 'HOME-ASSISTANT-PROXY');
  assert.equal(proxied.headers.get('X-Kalenel-Home-Gate'), 'github+home-assistant');
  assert.equal(proxied.headers.get('Cache-Control'), 'private, no-store, max-age=0');
  assert.match(proxied.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);
  assert.equal(proxied.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(proxied.headers.get('Referrer-Policy'), 'same-origin');
  assert.equal(homeRegistry.getFetchCount(), doFetchCountBeforeProxy, 'register populated cache so proxy hit cache without calling DO');
  assert.ok(capturedOriginRequest);
  assert.equal(capturedOriginRequest.value, 'https://unit-test-home.trycloudflare.com/api/states?test=1');
  const forwarded = new Headers(capturedOriginRequest.options.headers);
  assert.equal(forwarded.get('X-Kalenel-Home-Session'), homeCookieValue);
  assert.equal(forwarded.get('X-Kalenel-Client-IP'), '203.0.113.44');
  assert.equal(forwarded.get('X-Kalenel-Origin-Secret'), homeEnv.HOME_GATEWAY_SHARED_SECRET);
  assert.equal(forwarded.get('Authorization'), 'Bearer fake-ha-access-token');
  assert.equal(forwarded.get('Cookie'), 'ha_pref=keep-me');

  // Clear isolate cache and verify DO status fallback + second-request cache hit
  __test.clearHomeOriginCache();
  const doCountAfterClear = homeRegistry.getFetchCount();
  const proxied2 = await req('https://home.kalenel.nl/api/states?test=2', {
    headers:{ Cookie:homeSessionCookie, 'CF-Connecting-IP':'203.0.113.44' }
  }, homeEnv);
  assert.equal(proxied2.status, 200);
  assert.equal(homeRegistry.getFetchCount(), doCountAfterClear + 1, 'cold cache must query DO once');

  const proxied3 = await req('https://home.kalenel.nl/api/states?test=3', {
    headers:{ Cookie:homeSessionCookie, 'CF-Connecting-IP':'203.0.113.44' }
  }, homeEnv);
  assert.equal(proxied3.status, 200);
  assert.equal(homeRegistry.getFetchCount(), doCountAfterClear + 1, 'warm cache must avoid repeated DO hits');

  const wrongOffline = await req('https://home.kalenel.nl/_home/origin-offline', {
    method:'POST',
    headers:{ 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET, 'Content-Type':'application/json' },
    body:JSON.stringify({ instance_id:'f'.repeat(32) })
  }, homeEnv);
  assert.equal(wrongOffline.status, 200);
  const stillRegistered = await req('https://home.kalenel.nl/_home/origin-status', {
    method:'POST',
    headers:{ 'X-Kalenel-Home-Read-Token':homeEnv.HOME_ORIGIN_READ_TOKEN }
  }, homeEnv);
  assert.equal(stillRegistered.status, 200, 'offline with wrong instance_id must not clear active origin');

  const rightOffline = await req('https://home.kalenel.nl/_home/origin-offline', {
    method:'POST',
    headers:{ 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET, 'Content-Type':'application/json' },
    body:JSON.stringify({ instance_id:originInstanceId })
  }, homeEnv);
  assert.equal(rightOffline.status, 200);
  const offlineProxied = await req('https://home.kalenel.nl/api/states?test=4', {
    headers:{ Cookie:homeSessionCookie, 'CF-Connecting-IP':'203.0.113.44' }
  }, homeEnv);
  assert.equal(offlineProxied.status, 503, 'cleared origin must return 503');
  __test.clearHomeOriginCache();
} finally {
  globalThis.fetch = savedFetchForProxy;
}

// Re-register active origin for downstream WebSocket checks
await req('https://home.kalenel.nl/_home/origin-register', {
  method:'POST',
  headers:{ 'X-Kalenel-Origin-Secret':homeEnv.HOME_GATEWAY_SHARED_SECRET, 'Content-Type':'application/json' },
  body:JSON.stringify({ tunnel_url:'https://unit-test-home.trycloudflare.com', instance_id:originInstanceId })
}, homeEnv);

const crossOriginWs = await req('https://home.kalenel.nl/api/websocket', {
  headers:{ Cookie:homeSessionCookie, Upgrade:'websocket', Origin:'https://evil.example', 'CF-Connecting-IP':'203.0.113.44' }
}, homeEnv);
assert.equal(crossOriginWs.status, 403, 'cross-origin WebSocket upgrade must be rejected');

const missingOriginWs = await req('https://home.kalenel.nl/api/websocket', {
  headers:{ Cookie:homeSessionCookie, Upgrade:'websocket', 'CF-Connecting-IP':'203.0.113.44' }
}, homeEnv);
assert.equal(missingOriginWs.status, 403, 'WebSocket upgrade without Home Origin must be rejected');

const crossOriginAdminApi = await req('https://admin.kalenel.nl/api/admin-auth-v845', {
  method:'POST',
  headers:{ Cookie:validCookie, Origin:'https://evil.example', 'Content-Type':'application/json' },
  body:'{}'
});
assert.equal(crossOriginAdminApi.status, 403);
assert.equal((await crossOriginAdminApi.json()).error, 'origin_denied');

const crossOriginSessionApi = await req('https://admin.kalenel.nl/api/admin-session', {
  method:'POST',
  headers:{ Cookie:validCookie, Origin:'https://evil.example', 'Content-Type':'application/json' },
  body:'{"rpc":"admin_check_session"}'
});
assert.equal(crossOriginSessionApi.status, 403);
assert.equal((await crossOriginSessionApi.json()).error, 'origin_denied');

const bogusAttemptCookie = await __test.signedCookie(env(), '__Host-kalenel_admin_attempts', { kind:'session', count:999, resetAt:Math.floor(Date.now()/1000)+600 });
const parsedAttempts = await __test.readAttemptCookie(new Request('https://admin.kalenel.nl/login', { headers:{ Cookie:bogusAttemptCookie } }), env());
assert.equal(parsedAttempts.count, 0, 'non-attempts signed cookie must never be accepted as attempts');

assert.match(anonymousHome.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);
assert.match(anonymous.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);

const homeOnlyCannotAdmin = await req('https://admin.kalenel.nl/admin.html', { headers:{ Cookie:homeSessionCookie } }, homeEnv);
assert.equal(homeOnlyCannotAdmin.status, 401);

const expiredHomeCookie = await __test.signedCookie(
  homeEnv, '__Host-kalenel_home_session',
  { kind:'home-session', github:{id:'99999',login:'home-friend'}, iat:1, exp:2, nonce:'expired' },
  30
);
const expiredHome = await req('https://home.kalenel.nl/', { headers:{ Cookie:expiredHomeCookie } }, homeEnv);
assert.equal(expiredHome.status, 401);

console.log('home worker gate tests passed');

// --- Prutster S21 Bridge & Static Route Tests ---
const prutsterCanonical = await req('https://kalenel.nl/prutster', { redirect: 'manual' });
assert.equal(prutsterCanonical.status, 302);
assert.equal(prutsterCanonical.headers.get('Location'), '/prutster/');

const prutsterIndex = await req('https://kalenel.nl/prutster/');
assert.equal(prutsterIndex.status, 200);
assert.equal(prutsterIndex.headers.get('X-Kalenel-Public-Source'), 'worker-assets');
assert.match(await prutsterIndex.text(), /Prutster/);

const prutsterEnv = {
  ...homeEnv,
  HOME_ORIGIN_REGISTRY: makeHomeOriginRegistryBinding(),
  PRUTSTER_WORKER_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
};

const unauthPoll = await req('https://kalenel.nl/_prutster/worker/poll', {}, prutsterEnv);
assert.equal(unauthPoll.status, 404, 'worker poll without secret must return 404');
const badSecretPoll = await req('https://kalenel.nl/_prutster/worker/poll', {
  headers: { 'X-Prutster-Worker-Secret': 'wrong' }
}, prutsterEnv);
assert.equal(badSecretPoll.status, 404, 'worker poll with wrong secret must return 404');

const crossOriginPrutster = await req('https://kalenel.nl/prutster/api/session', {
  method: 'POST',
  headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
  body: '{}'
}, prutsterEnv);
assert.equal(crossOriginPrutster.status, 403, 'cross-origin Prutster POST must be blocked');

// Idle poll returns 204 with X-Prutster-Mode: idle
const idlePoll = await req('https://kalenel.nl/_prutster/worker/poll', {
  headers: { 'X-Prutster-Worker-Secret': prutsterEnv.PRUTSTER_WORKER_SECRET }
}, prutsterEnv);
assert.equal(idlePoll.status, 204);
assert.equal(idlePoll.headers.get('X-Prutster-Mode'), 'idle');

// Round-trip 1 (queued): client requests session -> queued -> worker picks it up -> replies JSON
const clientSessionPromise = req('https://kalenel.nl/prutster/api/session', {
  method: 'POST',
  headers: { Origin: 'https://kalenel.nl', 'Content-Type': 'application/json' },
  body: JSON.stringify({ players: [{ name: 'A' }, { name: 'B' }] })
}, prutsterEnv);
await new Promise((r) => setTimeout(r, 15));
const workerJobRes = await req('https://kalenel.nl/_prutster/worker/poll', {
  headers: { 'X-Prutster-Worker-Secret': prutsterEnv.PRUTSTER_WORKER_SECRET }
}, prutsterEnv);
assert.equal(workerJobRes.status, 200);
const workerJob = await workerJobRes.json();
assert.equal(workerJob.method, 'POST');
assert.equal(workerJob.path, '/api/session');

const workerReplyRes = await req('https://kalenel.nl/_prutster/worker/reply', {
  method: 'POST',
  headers: {
    'X-Prutster-Worker-Secret': prutsterEnv.PRUTSTER_WORKER_SECRET,
    'X-Prutster-Job-Id': workerJob.id,
    'X-Prutster-Status': '200',
    'X-Prutster-Content-Type': 'application/json; charset=utf-8'
  },
  body: JSON.stringify({ token: 'tok123', state: { phase: 'listening' } })
}, prutsterEnv);
assert.equal(workerReplyRes.status, 200);
const clientSessionRes = await clientSessionPromise;
assert.equal(clientSessionRes.status, 200);
assert.equal((await clientSessionRes.json()).token, 'tok123');

// Round-trip 2 (active long-poll wakeup + binary audio/mpeg reply)
const ticket = 'AbCdEfGhIjKlMnOpQrStUvWxYz123456';
const waitingPollPromise = req('https://kalenel.nl/_prutster/worker/poll', {
  headers: { 'X-Prutster-Worker-Secret': prutsterEnv.PRUTSTER_WORKER_SECRET }
}, prutsterEnv);
const clientAudioPromise = req(`https://kalenel.nl/prutster/api/audio/${ticket}?part=2`, {}, prutsterEnv);
const audioJobRes = await waitingPollPromise;
assert.equal(audioJobRes.status, 200);
assert.equal(audioJobRes.headers.get('X-Prutster-Mode'), 'active');
const audioJob = await audioJobRes.json();
assert.equal(audioJob.path, `/api/audio/${ticket}?part=2`);
const fakeMp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x11, 0x22]);
await req('https://kalenel.nl/_prutster/worker/reply', {
  method: 'POST',
  headers: {
    'X-Prutster-Worker-Secret': prutsterEnv.PRUTSTER_WORKER_SECRET,
    'X-Prutster-Job-Id': audioJob.id,
    'X-Prutster-Status': '200',
    'X-Prutster-Content-Type': 'audio/mpeg',
    'X-Prutster-Accept-Ranges': 'bytes'
  },
  body: fakeMp3
}, prutsterEnv);
const clientAudioRes = await clientAudioPromise;
assert.equal(clientAudioRes.status, 200);
assert.equal(clientAudioRes.headers.get('Content-Type'), 'audio/mpeg');
assert.deepEqual(new Uint8Array(await clientAudioRes.arrayBuffer()), fakeMp3);

console.log('prutster bridge worker tests passed');
console.log('admin worker gate tests passed');

async function follow(url, cookieHeaders = {}, max = 5) {
  const chain = [];
  let current = url;
  const seen = new Set();
  for (let i = 0; i < max; i += 1) {
    if (seen.has(current)) throw new Error(`redirect cycle at ${current}`);
    seen.add(current);
    const res = await req(current, { redirect: 'manual', headers: cookieHeaders });
    const location = res.headers.get('Location') || '';
    chain.push({ status: res.status, location, url: current });
    if (![301, 302, 303, 307, 308].includes(res.status)) return { chain, final: res, finalUrl: current };
    current = new URL(location, current).toString();
  }
  throw new Error(`too many redirects from ${url}`);
}

function extractCookie(setCookie, name) {
  const match = String(setCookie || '').match(new RegExp(`(?:^|,\\s*)(${name}=[^;,]+)`));
  return match ? match[1] : '';
}
