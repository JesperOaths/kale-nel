#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const version=fs.readFileSync('VERSION','utf8').trim();
const current=Number((version.match(/\d+/)||['0'])[0]);
assert.ok(current>=798,'v798 forced-login contract requires VERSION v798 or newer');
const gate=fs.readFileSync('gejast-auth-gate.js','utf8');
for(const required of ["root.style.setProperty('visibility','hidden','important')",'account_public_state_v687',"data-gejast-auth-state','checking'","data-gejast-auth-state','authenticated'",'location.replace(loginTarget())',"session_token_input:token","site_scope_input:requestedScope()"]){assert(gate.includes(required),`auth gate missing required fail-closed owner: ${required}`);}
assert(!gate.includes('/rest/v1/rpc/get_public_state'),'forced-login security boundary must not depend on stale get_public_state alias');
const runtime=fs.readFileSync('gejast-account-runtime.js','utf8');
const target=runtime.match(/function loginReturnTarget\(\)\{[\s\S]*?\n  \}/)?.[0]||'';
assert(target.includes("'./index.html'"),'successful login must land on main index');
assert(target.includes("'./index.html?scope=family'"),'family login must land on scoped main index');
assert(!target.includes('return_to'),'successful login must not deep-link around the main page');
const ignoredDirs=new Set(['.git','node_modules','dist','build','.next','.vercel','coverage','tmp','temp','patch_bundles','repo','mnt','cloudflare']);
const authPublic=new Set(['login.html','request.html','activate.html']);
const intentionalPublic=new Set(['klaverjassen/index.html','klaverjassen/room.html','shop/index.html','music/index.html','music/solo/index.html','music/multi/index.html','prutster/index.html','boobs/index.html','c720p-drive-oauth/index.html','c720p-drive-oauth/privacy.html','oauth/inbox-triage/index.html','oauth/inbox-triage/privacy.html','oauth/inbox-triage/terms.html','oauth/inbox-triage/data-deletion.html','oauth/inbox-triage/support.html','inbox-triage/index.html','inbox-triage/privacy.html']);
function isIntentionalPublic(r){return intentionalPublic.has(r)||r.startsWith('league/');}
const redirectOnly=new Set(['score.html','pikken_spectator.html','klaverjas_live_v596.html','familie/index.html','familie/login.html','familie/scorer.html','familie/leaderboard.html','familie/player.html']);
function walk(dir,out=[]){for(const ent of fs.readdirSync(dir,{withFileTypes:true})){if(ent.isDirectory()){if(!ignoredDirs.has(ent.name))walk(path.join(dir,ent.name),out);}else if(ent.name.toLowerCase().endsWith('.html'))out.push(path.join(dir,ent.name));}return out;}
function rel(file){return path.relative(process.cwd(),file).replaceAll('\\','/');}
function separatelyProtected(r){const base=path.basename(r).toLowerCase();return base==='admin.html'||base.startsWith('admin_')||base.startsWith('admin-')||r.startsWith('admin/')||r.startsWith('security/')||r.startsWith('parfum/');}
const securityIndex='security/index.html';
assert.ok(fs.existsSync(securityIndex),'private security surface missing');
const securityBody=fs.readFileSync(securityIndex,'utf8');
assert(!securityBody.includes('/gejast-auth-gate.js?'),'security perimeter must not depend on player-session gate');
for(const required of ['Private security login','/security/auth/login','/security/auth/logout','/api/status']) assert(securityBody.includes(required),`security perimeter missing independent auth contract: ${required}`);
assert(securityBody.includes("fetch(`/security/${camera}/api/status`"),'security perimeter must status-check the selected protected camera source');
assert(securityBody.includes("api('new','/api/status')"),'security live view must status-check the active S9+ protected camera source');
assert(!securityBody.includes("api('s3','/api/status')"),'retired S3 must not be polled by the live security view');
const perfumeIndex='parfum/index.html';
assert.ok(fs.existsSync(perfumeIndex),'private perfume surface missing');
const perfumeBody=fs.readFileSync(perfumeIndex,'utf8');
assert(!perfumeBody.includes('/gejast-auth-gate.js?'),'perfume admin surface must not depend on player-session gate');
for(const required of ["rpc('admin_login'",'/rest/v1/rpc/${name}','/functions/v1/perfume-dashboard','admin_session_token','Authenticator code']) assert(perfumeBody.includes(required),`perfume perimeter missing independent admin auth contract: ${required}`);
assert(perfumeBody.includes("credentials:'omit'"),'perfume browser requests must not inherit ambient credential cookies');
assert(!/service[_-]?role/i.test(perfumeBody),'perfume browser surface must never contain a service-role credential');
const shopIndex='shop/index.html';
assert.ok(fs.existsSync(shopIndex),'public Bruis shop surface missing');
const shopBody=fs.readFileSync(shopIndex,'utf8');
assert(!shopBody.includes('/gejast-auth-gate.js?'),'public Bruis shop must not inherit the private player-session gate');
assert(!/service[_-]?role/i.test(shopBody),'public Bruis shop must never contain a service-role credential');
assert(!/admin_session_token/i.test(shopBody),'public Bruis shop must never contain an admin-session credential');
const musicIndex='music/index.html';
assert.ok(fs.existsSync(musicIndex),'public music quiz page missing');
const musicBody=fs.readFileSync(musicIndex,'utf8');
const musicApp=fs.readFileSync('music/app.js','utf8');
assert(!musicBody.includes('/gejast-auth-gate.js?')&&!musicBody.includes('/gejast-home-gate.js?'),'public music quiz must not inherit the private player-session gate');
assert(!/service[_-]?role/i.test(musicBody+musicApp),'public music client must never contain server-only secrets');
assert(musicApp.includes('/rest/v1/rpc/musicquiz_v1') && musicApp.includes('capabilityHash') && musicApp.includes('PUBLISHABLE_KEY'),'public music game must use its isolated SHA-256 guest-token RPC backend');
// The S21 Tune Rush multiplayer room is intentionally account-free, exactly
// like Solo. Room/player capabilities authorize actions on the phone.
const multiIndex=fs.readFileSync('music/multi/index.html','utf8');
const multiApp=fs.readFileSync('music/multi/app.js','utf8');
assert(!multiIndex.includes('/gejast-auth-gate.js?')&&!multiIndex.includes('/gejast-home-gate.js?'),
  'public cached-music multiplayer must not inherit unrelated site-session gate');
assert(!/service[_-]?role|admin_session_token/i.test(multiIndex+multiApp),
  'cached multiplayer may never expose server-only credentials');
assert(multiApp.includes('tunerush_s21_mp_submit_v1')&&multiApp.includes('PUBLISHABLE_KEY')&&
  multiApp.includes('tunerush_s21_status_v1'),
  'cached multiplayer must use its restricted phone-owned guest-capability queue');
const leagueIndex='league/index.html';
assert.ok(fs.existsSync(leagueIndex),'public League surface missing');
const leagueBody=fs.readFileSync(leagueIndex,'utf8');
assert(!leagueBody.includes('/gejast-auth-gate.js?')&&!leagueBody.includes('/gejast-home-gate.js?')&&!leagueBody.includes('requireMatchEntrySession'),'public League surface must not inherit Kalenel player-session gating');
assert(leagueBody.includes('index,follow'),'public League surface must remain indexable/followable');
const boobsIndex='boobs/index.html';
assert.ok(fs.existsSync(boobsIndex),'public /boobs quiz surface missing');
const boobsBody=fs.readFileSync(boobsIndex,'utf8');
const boobsAppPath='boobs/app.js';
assert.ok(fs.existsSync(boobsAppPath),'public /boobs quiz runtime missing');
const boobsApp=fs.readFileSync(boobsAppPath,'utf8');
assert(!boobsBody.includes('/gejast-auth-gate.js?')&&!boobsBody.includes('/gejast-home-gate.js?'),'public /boobs quiz must not inherit Kalenel player-session gating');
assert(boobsApp.includes('boobs_quiz_api_v1'),'public /boobs quiz must use its dedicated one-attempt backend boundary');
assert(!/service[_-]?role/i.test(boobsBody+boobsApp),'public /boobs quiz browser surface must never contain a service-role credential');
const worker=fs.readFileSync('cloudflare/workers/admin-gate/src/worker.js','utf8');
// The Worker already serves this one S21 party game publicly. Guest phones
// use their own bearer credentials instead of a Kalenel account.
const prutsterPage=fs.readFileSync('prutster/index.html','utf8');
const prutsterClient=prutsterPage+fs.readFileSync('prutster/app.js','utf8')+fs.readFileSync('prutster/bingo.js','utf8');
assert(worker.includes("if (url.pathname.startsWith('/prutster/'))") &&
       worker.includes("if (url.pathname.startsWith('/prutster/api/')) return await handlePrutsterClientApi"),
  'Prutster must use its dedicated public game and S21 API routes');
assert(!/gejast-(?:auth|home)-gate\.js|service[_-]?role|admin_session_token|prutster[_-]worker[_-]secret/i.test(prutsterClient),
  'the Prutster guest client must be isolated from account gates and privileged credentials');
assert(prutsterClient.includes('op: "bingo_join"') && prutsterClient.includes('Authorization: "Bearer " + session'),
  'Bingo controllers must authenticate with their own S21 seat credentials');
assert(worker.includes("function isLeaguePublicPath(pathname)"),'Cloudflare perimeter must explicitly recognize League as public');
assert(worker.includes("if (isLeaguePublicPath(url.pathname))"),'League public bypass must execute before generic protected/public routing');
assert(worker.indexOf("if (isLeaguePublicPath(url.pathname))") < worker.indexOf("if (!isProtectedPublicPath(url.pathname))"),'League public bypass must precede generic protected/public routing');
assert(worker.includes("PUBLIC_AUTH_ENTRY_DOCUMENTS"),'login/home/request/activate documents must have explicit fresh public bootstrap handling');
assert(worker.includes("'Cache-Control', 'no-store, max-age=0, must-revalidate'"),'fresh public bootstrap documents must bypass stale edge/browser HTML caches');
assert(worker.includes("new Request(originUrl.toString(), { method, headers: request.headers, redirect: 'manual' })"),'public GET/HEAD origin requests must be rebuilt bodyless instead of cloning an incoming request stream');
assert(!worker.includes("const originRequest = new Request(originUrl.toString(), request);"),'public bootstrap helper must not reuse the incoming Request ReadableStream');
assert(worker.includes("const method = String(request.method || 'GET').toUpperCase()"),'public origin proxy must normalize request method before forwarding');
assert(worker.includes("method === 'GET' || method === 'HEAD'"),'all public GET/HEAD origin requests must be rebuilt bodyless');
assert(!worker.includes("if (!noStore) return withPublicSecurityHeaders(await fetch(request));"),'normal public GET/HEAD assets must not reuse the incoming Request stream');
assert(worker.includes("method === 'HEAD' ? null : response.body"),'HEAD public responses must stay bodyless while GET forwards the origin stream once');
assert(worker.includes("const PUBLIC_AUTH_ORIGIN_BUILD = '20261002-login-static-r17'"),'login bootstrap must have an independent public cache identity');
assert(worker.includes("const PUBLIC_SHOP_ORIGIN_BUILD = '20261002-shop-static-r13'"),'shop bootstrap must retain its independent public cache identity');
assert(worker.includes("const PUBLIC_LEAGUE_ORIGIN_BUILD = '20261002-league-public-r4'"),'League bootstrap must have an independent public cache identity');
assert(worker.includes("const PUBLIC_CRITICAL_ASSET_BUILD = '20261002-worker-bundle-first-r2'"),'critical public login/shop/League bundle must have an explicit deployment identity');
assert(worker.includes("headers.set('X-Kalenel-Public-Source','worker-assets')"),'critical public bundle responses must identify Worker-asset delivery');
assert(worker.includes("if(p.startsWith('/shop/') || p.startsWith('/league/')) return p;"),'all shop and League subsidiary assets must remain eligible for public Worker-bundle delivery');
assert(worker.includes("const bundled=await publicBundledFirstResponse(request,env,url)"),'critical public bundle path must run before protected redirect logic');
assert(worker.includes("cacheBustValue = ADMIN_BUILD"),'public origin helper must accept an explicit cache-bust value');
assert(worker.includes("cacheBustValue: PUBLIC_LEAGUE_ORIGIN_BUILD"),'League document refresh must not inherit the admin build identity');
assert(worker.includes("function isBoobsPublicPath(pathname)"),'Cloudflare perimeter must explicitly recognize /boobs as public');
assert(worker.includes("if (isBoobsPublicPath(url.pathname))"),'/boobs public bypass must execute before generic protected/public routing');
assert(worker.indexOf("if (isBoobsPublicPath(url.pathname))") < worker.indexOf("if (!isProtectedPublicPath(url.pathname))"),'/boobs public bypass must precede generic protected/public routing');
assert(worker.includes("cacheBustValue: PUBLIC_BOOBS_ORIGIN_BUILD"),'/boobs document refresh must use an independent public cache identity');
assert(worker.includes("cacheBustValue: isShopDocument ? PUBLIC_SHOP_ORIGIN_BUILD : PUBLIC_AUTH_ORIGIN_BUILD"),'shop/login document refreshes must use their own public build identities');
assert(worker.includes("return new Response(method === 'HEAD' ? null : response.body"),'public responses must forward the origin stream at most once and keep HEAD bodyless');
const missing=[]; const leaked=[]; const publicGateLeaks=[]; let protectedCount=0;
for(const file of walk(process.cwd())){
  const r=rel(file);const body=fs.readFileSync(file,'utf8');
  if(authPublic.has(r)){if(body.includes('/gejast-auth-gate.js?'))leaked.push(r);continue;}
  if(isIntentionalPublic(r)){if(body.includes('/gejast-auth-gate.js?'))publicGateLeaks.push(r);continue;}
  if(redirectOnly.has(r)){
    if(body.includes('/gejast-auth-gate.js?')) leaked.push(r);
    assert(/location\.replace\(/.test(body),`runtime-light alias must immediately hand off to a canonical protected/auth page: ${r}`);
    continue;
  }
  if(separatelyProtected(r))continue;
  protectedCount++;
  if(!/<head(?:\s[^>]*)?>\s*<script src="\/gejast-auth-gate\.js\?v\d+"><\/script>/i.test(body))missing.push(r);
}
assert(protectedCount>=40,`protected publication inventory unexpectedly small: ${protectedCount}`);
assert.deepEqual(missing,[],`published pages missing forced-login gate:\n${missing.join('\n')}`);
assert.deepEqual(leaked,[],`auth-entry/redirect-only pages must not bootstrap the player gate:\n${leaked.join('\n')}`);
assert.deepEqual(publicGateLeaks,[],`intentional public pages must remain outside the private player-session gate:\n${publicGateLeaks.join('\n')}`);
for(const r of ['index.html','home.html','toepen.html','boerenbridge.html','beerpong.html','pikken.html','paardenrace.html','klaverjas_online.html','rad.html'])assert(fs.readFileSync(r,'utf8').includes('/gejast-auth-gate.js?'),`representative protected page lacks gate: ${r}`);
console.log('v798 forced-login publication boundary ok; gated app pages=',protectedCount,'runtime-light aliases=',redirectOnly.size,'intentional_public=',intentionalPublic.size,'separate_security_perimeter=1','separate_perfume_admin_perimeter=1');
