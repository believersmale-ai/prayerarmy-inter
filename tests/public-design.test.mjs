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


test('support section preserves administrator-controlled giving hooks and uses the existing enquiry form', () => {
  for (const id of ['give','give-heading','give-info-text','give-link-btn','give-link-label','give-options','give-methods-link','give-status','pay-grid','pay-note','give-momo-box','give-momo-text','give-momo-badge','give-options-intro','give-recipient-reminder','give-help-link','connect-form'])
    assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('give-momo-copy'));
  assert.doesNotMatch(script,/configureGivingCopy/);
  assert.match(home, /data-support-inquiry="partnership"/);
  assert.match(home, /data-support-inquiry="volunteer"/);
  assert.match(script, /renderGivingOptions\(s\.giving\)/);
  assert.match(script, /renderPayMethods\(giving\.methods, link\)/);
  assert.match(script, /safeHref\(giving\.link\)/);
  assert.match(script, /syncSupportInquiryLinks\(\)/);
  assert.match(script, /getElementById\(id\)/);
  assert.match(css, /#give \.support-pathways/);
});

test('giving actions reflect configured payment options and never fabricate checkout details', () => {
  const start = script.indexOf('const renderGivingOptions =');
  const end = script.indexOf('const syncSupportInquiryLinks =', start);
  assert.ok(start >= 0 && end > start);
  const elements = {};
  const element = id => elements[id] ??= {
    hidden: false, href: '', textContent: '', dataset: {},
    removeAttribute(name) { delete this[name]; },
  };
  const context = {
    $: selector => element(selector.slice(1)),
    renderPayMethods: methods => Array.isArray(methods) ? methods.length : 0,
    safeHref: value => typeof value === 'string' && !value.startsWith('javascript:') ? value : '',
    givingWebUrl: value => /^https?:\/\//i.test(value) ? new URL(value) : null,
    URL, location: { href: 'https://pai.test/' },
    document: { getElementById: id => id === 'give' || id === 'give-options' ? element(id) : null },
    config: {},
  };
  const apply = config => {
    context.config = config;
    runInNewContext('(() => {' + script.slice(start,end) + '\nrenderGivingOptions(config); })();', context);
  };
  apply({});
  assert.equal(element('give-link-btn').href, '#connect');
  assert.equal(element('give-link-label').textContent, 'Contact us about giving');
  assert.equal(element('give-options').hidden, false);
  assert.equal(element('give-options-intro').hidden, true);
  assert.equal(element('give-recipient-reminder').hidden, true);
  assert.equal(element('give-status').hidden, false);
  apply({ momo: 'Published details', note: 'Ministry note' });
  assert.equal(element('give-link-btn').href, '#give-options');
  assert.equal(element('give-momo-text').textContent, 'Published details');
  assert.equal(element('give-momo-box').hidden, false);
  assert.equal(element('pay-note').hidden, false);
  assert.equal(element('give-options').hidden, false);
  assert.equal(element('give-status').hidden, true);
  apply({ link: 'https://payments.example.test/church', methods: [{ rows: [{ value: '123' }] }] });
  assert.equal(element('give-link-btn').href, 'https://payments.example.test/church');
  assert.equal(element('give-link-btn').target, '_blank');
  assert.equal(element('give-methods-link').hidden, false);
  assert.equal(element('give-link-label').textContent, 'Give online');
  assert.equal(element('give-recipient-reminder').hidden, false);
  apply({ link: 'https://payments.example.test/church' });
  assert.equal(element('give-options').hidden, false);
  assert.equal(element('give-methods-link').hidden, true);
  assert.equal(element('give-status').hidden, true);
  apply({ note: 'Please contact the office.' });
  assert.equal(element('pay-note').hidden, false);
  assert.equal(element('give-link-btn').href, '#connect');
  apply({ link: 'javascript:alert(1)' });
  assert.equal(element('give-link-btn').href, '#connect');
  assert.equal(element('give-link-btn').target, undefined);
  assert.equal(element('give-methods-link').hidden, true);
  assert.equal(element('give-momo-box').hidden, true);
});

test('giving cards preserve exact values, show actual destinations, and avoid duplicate or unsafe checkout links', () => {
  const start = script.indexOf('const givingWebUrl =');
  const end = script.indexOf('// CTA behaviour', start);
  assert.ok(start >= 0 && end > start);
  const makeElement = tag => ({
    tag, children: [], dataset: {}, attributes: {}, hidden: false,
    classList: { add() {}, toggle() {} },
    appendChild(child) { this.children.push(child); return child; },
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; },
    setAttribute(name, value) { this.attributes[name] = value; },
    querySelector(tag) {
      return this.children.find(child => child.tag === tag) || this.appendChild(makeElement(tag));
    },
  });
  const grid = makeElement('div');
  const elements = root => [root, ...root.children.flatMap(elements)];
  const context = {
    $: () => grid, document: { createElement: makeElement },
    safeHref: value => /^(?:javascript:|data:|\/\/)/i.test(String(value ?? '')) ? '' : String(value ?? ''),
    URL, PAY_ICONS: { momo: '', bank: '', online: '', other: '' },
    PAY_TYPE_LABEL: { momo: 'Mobile Money', bank: 'Bank Transfer', online: 'Online', other: 'Other' },
    COPY_SVG: '', CHECK_SVG: '', showToast() {},
    copyText: async () => true, setTimeout, clearTimeout,
    methods: [], link: '',
  };
  const render = (methods, link) => {
    Object.assign(context, { methods, link });
    return runInNewContext('(() => {' + script.slice(start,end) + '\nreturn renderPayMethods(methods, link); })();', context);
  };
  assert.equal(render([], ''), 0);
  assert.equal(grid.hidden, true);
  assert.equal(render([], 'https://payments.example.test/church'), 0);
  assert.equal(grid.hidden, false);
  assert.equal(grid.children.length, 1);
  assert.ok(elements(grid).some(el => el.className === 'pay-host' && el.textContent === 'payments.example.test'));
  assert.ok(elements(grid).some(el => el.tag === 'a' && el.href === 'https://payments.example.test/church' && el.rel === 'noopener noreferrer'));
  const channels = [
    { type: 'bank', title: 'Published bank', rows: [{ label: 'Account number', value: '00000123' }] },
    { type: 'online', rows: [{ label: 'Payment page', value: 'https://payments.example.test/church' }] },
    { type: 'other', directLink: 'javascript:alert(1)', rows: [{ label: 'Details', value: 'javascript:alert(1)' }] },
  ];
  assert.equal(render(channels, 'https://payments.example.test/church'), 3);
  assert.equal(grid.children.length, 3, 'Do not duplicate the same configured checkout URL');
  assert.ok(elements(grid).some(el => el.className === 'pay-value' && el.textContent === '00000123'));
  assert.equal(elements(grid).filter(el => el.tag === 'a').length, 1, 'Untrusted row text or method properties must not become links');
  assert.ok(elements(grid).some(el => el.className === 'pay-value' && el.textContent === 'javascript:alert(1)'));
  assert.equal(render([{ type: 'bank', rows: [{ value: '  ' }] }], ''), 0);
  assert.equal(grid.hidden, true);
});

test('public scroll experience is accessible, content-first and settings-aware', () => {
  assert.match(home, /<body class="public-home">/);
  assert.match(home, /class="page-scroll-progress" aria-hidden="true"/);
  assert.match(home, /id="return-to-top"[^>]+aria-label="Back to top"[^>]+hidden/);
  assert.match(css, /\.js body\.public-home \.reveal\{opacity:1;transform:none;transition:none\}/);
  assert.match(css, /@keyframes pai-content-enter/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\s*\.public-home \.pai-scroll-enter\{animation:none!important/);
  assert.match(script, /addEventListener\('scroll', scheduleScrollChrome, \{ passive: true \}\)/);
  assert.match(script, /requestAnimationFrame\(updateScrollChrome\)/);
  assert.match(script, /motionPreference.matches \|\| typeof IntersectionObserver === 'undefined'/);
  assert.match(script, /enteredScrollBlocks = new WeakSet\(\)/);
  assert.match(script, /document.addEventListener\('pai:settings',[\s\S]*?refreshScrollEntrances\(\)/);
  assert.match(script, /window.scrollTo\(\{ top: 0, behavior: preferredScrollBehavior\(\) \}\)/);
});
test('reading progress is clamped and active navigation follows CMS section position', () => {
  const start = script.indexOf('const scrollFraction =');
  const end = script.indexOf('const updateScrollChrome =', start);
  assert.ok(start >= 0 && end > start);
  const { scrollFraction, activeScrollSection } = runInNewContext(script.slice(start,end) + '\n({ scrollFraction, activeScrollSection })');
  assert.equal(scrollFraction(-50, 1600, 600), 0);
  assert.equal(scrollFraction(500, 1600, 600), .5);
  assert.equal(scrollFraction(1200, 1600, 600), 1);
  assert.equal(scrollFraction(5, 500, 600), 0);
  assert.equal(scrollFraction(0, 600, 600), 0);
  const sections = [{ id: 'give', top: 1200 }, { id: 'custom', top: -100 }, { id: 'about', top: 1000 }, { id: 'contact', top: 45 }];
  assert.equal(activeScrollSection(sections, 200), 'contact');
  assert.equal(activeScrollSection(sections, -200), 'custom');
  assert.equal(activeScrollSection(sections, 1500), 'give');
  assert.equal(activeScrollSection([], 200), '');
});
