import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const source = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const home = await source('index.html');
const css = await source('public-polish.css');
const script = await source('script.js');
const settings = JSON.parse(await source('site-settings.json'));
const academy = await source('academy-landing.html');
const ids = [...home.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);

test('approved homepage preserves unique integration anchors and valid in-page navigation', () => {
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [
    'hero-section','hero-media','hero-heading','hero-title-main','hero-title-accent',
    'hero-btn-primary','hero-btn-secondary','hero-btn-visit','hero-visit-label',
    'quick-links','quick1-title','quick2-title','quick3-title','quick4-title',
    'site-logo-header','site-logo-footer','primary-nav','open-search',
    'about','about-p1','about-p2','about-mission-summary','about-stat1-title',
    'about-stat2-title','about-stat3-title','foundation','foundation-mission-text',
    'sermons','sermons-feat-title','messages-search','messages-list','live','live-play-btn',
    'events','events-track','events-controls','past-events','gallery','gallery-photos',
    'prayer','prayer-wall','testimonies','connect-form','give','pay-grid','locations','contact','footer',
  ]) assert.ok(ids.includes(id), id);
  for (const [,id] of home.matchAll(/\shref="#([^"]+)"/g))
    assert.ok(ids.includes(id), 'unresolved anchor: ' + id);
  assert.match(home, /<section[^>]+id="prayer"[^>]+hidden/);
});

test('original photography and default hero are available with the approved visual system', async () => {
  assert.equal(settings.hero.bgImage, 'assets/images/FB_IMG_1790281547438.jpg');
  for (const path of new Set([...home.matchAll(/\b(?:src|href)="(assets\/images\/[^"]+)"/g)].map(m => m[1])))
    await access(new URL('../' + path, import.meta.url));
  assert.match(css, /--pai-night:#0a1425/);
  assert.match(css, /#sermons\{background:var\(--pai-paper\)/);
  assert.match(academy, /academy-landing\.css\?v=20261216-prophetic/);
});

test('custom branding, visit CTA and mission remain settings-driven', () => {
  assert.match(script, /\[\$\('#site-logo-header'\), \$\('#site-logo-footer'\)\]/);
  assert.match(script, /brand\.dataset\.logoKind = bundled \? 'crest' : 'custom'/);
  assert.match(script, /visitLabel\.textContent = s\.hero\?\.btnVisitText/);
  assert.match(script, /missionSummary\.textContent = s\.foundation\.missionText/);
  assert.match(script, /matchMedia\('\(max-width: 1279px\)'\)/);
});

test('public information and policy pages use the branded document shell', async () => {
  for (const file of ['privacy.html', 'terms.html']) {
    const html = await source(file);
    assert.match(html, /<body class="public-document">/);
    assert.match(html, /data-public-document-header/);
    assert.match(html, /public-polish\.css\?v=20261216-prophetic/);
    assert.match(html, /assets\/images\/prayer-army-logo\.png/);
  }
  const pages = await source('node-pages.js');
  assert.match(pages, /documentHeader\(f\)/);
  assert.match(pages, /data-logo-kind="\$\{bundled \? "crest" : "custom"\}"/);
  assert.doesNotMatch(pages, /href="\/#prayer"/);
});
