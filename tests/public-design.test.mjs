import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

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
  assert.match(academy, /academy-landing\.css\?v=20261216-seal/);
});

test('custom branding, visit CTA and mission remain settings-driven', () => {
  assert.match(script, /\[\$\('#site-logo-header'\), \$\('#site-logo-footer'\)\]/);
  assert.match(script, /window\.PAIPublicBrand\.setLogo\(logo, logoSource\)/);
  assert.match(script, /visitLabel\.textContent = s\.hero\?\.btnVisitText/);
  assert.match(script, /missionSummary\.textContent = s\.foundation\.missionText/);
  assert.match(script, /matchMedia\('\(max-width: 1279px\)'\)/);
});

test('public information and policy pages use the branded document shell', async () => {
  for (const file of ['privacy.html', 'terms.html']) {
    const html = await source(file);
    assert.match(html, /<body class="public-document">/);
    assert.match(html, /data-public-document-header/);
    assert.match(html, /public-polish\.css\?v=20261216-seal/);
    assert.match(html, /assets\/images\/prayer-army-logo\.png/);
  }
  const pages = await source('node-pages.js');
  assert.match(pages, /documentHeader\(f\)/);
  assert.match(pages, /data-logo-kind="\$\{bundled \? "crest" : "custom"\}"/);
  assert.doesNotMatch(pages, /href="\/#prayer"/);
});


// Test the exact mask-safety heuristic without depending on a browser install.
test('circular display mask is allowed only for blank corners on a square seal', async () => {
  const window = {};
  runInNewContext(await source('public-brand.js'), {
    window, document: { readyState: 'loading', addEventListener() {} },
  });
  const { hasBlankSealCorners, isNearSquare } = window.PAIPublicBrand;
  assert.equal(isNearSquare(400, 400), true);
  assert.equal(isNearSquare(600, 100), false);
  const size = 64;
  const seal = new Uint8ClampedArray(size * size * 4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const i = (y*size+x)*4;
    const outside = ((x+.5)/size-.5)**2+((y+.5)/size-.5)**2 > .25;
    seal.set(outside ? [255,255,255,255] : [0,0,0,255],i);
  }
  assert.equal(hasBlankSealCorners(seal,size), true, 'white-corner circular logo');
  const transparent = seal.map((v,i) => i%4===3 && seal[i-1]===255 ? 0 : v);
  assert.equal(hasBlankSealCorners(transparent,size), true, 'transparent-corner circular logo');
  const fullSquare = new Uint8ClampedArray(size*size*4);
  for(let i=3;i<fullSquare.length;i+=4)fullSquare[i]=255;
  assert.equal(hasBlankSealCorners(fullSquare,size), false, 'corner artwork must not be cropped');
  assert.match(await source('server.js'), /'public-brand\.js'/);
  assert.match(home, /src="\/public-brand\.js/);
  assert.match(academy, /data-pai-brand-settings/);
});
