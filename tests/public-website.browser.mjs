import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundled = JSON.parse(await readFile(join(root, 'site-settings.json'), 'utf8'));
const base = {
  ...bundled,
  announcement: { enabled: false },
  event: { ...bundled.event, start: '2020-01-01T10:00:00Z', end: '2020-01-01T12:00:00Z' },
  events: [],
  weekly: [],
  layout: { items: [], custom: [] },
};
const future = {
  ...base,
  events: [
    { title: 'Future programme', start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z', image: 'assets/images/FB_IMG_1790280306826.jpg' },
    { title: 'Future programme without poster', start: '2099-02-01T10:00:00Z', end: '2099-02-01T12:00:00Z' },
    { title: 'Private programme', start: '2099-01-02T10:00:00Z', published: false },
  ],
};
const publicFiles = new Set([
  'index.html', 'academy-landing.html', 'academy-landing.css', 'script.js',
  'styles.css', 'template.css', 'public-polish.css', 'footer-fix.css',
  'hero-slides.css', 'media-posts.css', 'site-extras.js', 'public-hero-slides.js',
  'public-media-posts.js', 'agent-tools.js', 'public-brand.js',
]);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PAI_TEST_CHROMIUM || undefined });
async function pageWith(width, settings = base, reducedMotion = 'reduce', fixedTime, mapKey = '', gpsPermission = false, compact = false, initialPath = '/', noJs = false) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion, javaScriptEnabled: !noJs });
  if (fixedTime) await page.clock.setFixedTime(new Date(fixedTime));
  if(gpsPermission){await page.context().grantPermissions(['geolocation']);await page.context().setGeolocation({latitude:10.11001,longitude:-2.53002});}
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== 'https://pai.test') {
      if(u.origin==='https://tile.openstreetmap.org') return route.fulfill({path:join(root,'assets/vendor/leaflet/images/marker-icon.png')});
      if(['https://www.openstreetmap.org','https://www.google.com'].includes(u.origin)) return route.fulfill({contentType:'text/html',body:'<p>Map provider test fixture</p>'});
      return route.abort();
    }
    if (u.pathname.startsWith('/api/')) {
      if (u.pathname === '/api/public/map-config') return route.fulfill({ json:{embedKey:mapKey} });
      if (u.pathname === '/api/settings') return route.fulfill({ json: settings });
      if (u.pathname === '/api/academy/catalog') return route.fulfill({ json: { courses: [] } });
      if (u.pathname === '/api/public/media-posts') return route.fulfill({ json: { posts: [] } });
      if (u.pathname === '/api/search') return route.fulfill({ json: { results: [] } });
      return route.fulfill({ json: [] });
    }
    if (u.pathname === '/assets/images/test-uploaded-seal.svg') return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" fill="white"/><circle cx="64" cy="64" r="62" fill="black"/><circle cx="64" cy="64" r="46" fill="none" stroke="#dfbd77" stroke-width="3"/></svg>',
    });
    if (u.pathname === '/assets/images/test-square-art.svg') return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="black"/></svg>',
    });
    const path = u.pathname === '/'  ? 'index.html' : u.pathname === '/academy' ? 'academy-landing.html' : u.pathname.slice(1);
    if (!publicFiles.has(path) && !['assets/seasonal/new-year-2027.css', 'assets/seasonal/new-year-2027.js'].includes(path) && !path.startsWith('assets/vendor/leaflet/') && !/^assets\/images\/[\w.-]+\.(?:jpg|png)$/i.test(path))
      return route.fulfill({ status: 404, body: 'Not found' });
    return route.fulfill({ path: join(root, path) });
  });
  await page.goto('https://pai.test' + initialPath);
  if (noJs) return { page, errors };
  await page.locator('#events-track .event-empty, #events-track .event-slide[aria-roledescription]').first().waitFor({state:'attached'});
  await page.locator('body.home-editorial-ready').waitFor();
  if (!compact) {
    await page.locator('#home-expand-all').click();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('#return-to-top').waitFor({state:'hidden'});
  }
  return { page, errors };
}
try {
  // The new default is the shorter gateway. Original functional checks below
  // run through the public "View all ministry information" control.
  for (const width of [320,390,768,1440]) {
    const settings = {...base,weekly:bundled.weekly,contact:{...base.contact,address:'HQ Wa XO-4613-8414'},
      announcements:[{title:'Active announcement',body:'Full announcement text',published:true,date:'2026-12-23'}],
      verses:[{text:'Verse text for testing',ref:'Test verse'}]};
    const {page, errors} = await pageWith(width,settings,'reduce','2026-12-25T19:00:00Z','',false,true);
    const gateway=page.locator('#homepage-gateway');
    assert.equal(await gateway.locator('.home-pathway').count(),4);
    assert.match(await page.locator('#home-service-title').innerText(), /Sunday Morning Diplomatic Service[\s\S]*8:00 AM/i);
    assert.match(await page.locator('#home-service-when').innerText(), /December|Dec/);
    assert.match(await page.locator('#home-service-when').innerText(), /Ghana time \(GMT\)/);
    assert.equal(await page.locator('#home-directions').getAttribute('href'), '#visit-map');
    assert.equal(await page.locator('#home-expand-all').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#sermons').isVisible(),false);
    assert.equal(await page.locator('#foundation').isVisible(),false);
    assert.equal(await page.locator('#weekly .weekly-card').count(),4);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
    const compactHeight=await page.evaluate(()=>document.documentElement.scrollHeight);
    if (process.env.PAI_PREVIEW_DIRECTORY && (width === 390 || width === 1440)) {
      await gateway.locator('.home-pathway img').evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode()})));
      await page.screenshot({path:join(process.env.PAI_PREVIEW_DIRECTORY,'Prayer-Army-Editorial-'+width+'.png'),fullPage:true,animations:'disabled'});
    }
    await gateway.locator('a[href="#sermons"]').click();
    await page.locator('#sermons').waitFor();
    assert.equal(await page.locator('#live').isVisible(),true);
    assert.equal(await page.locator('#foundation').isVisible(),false);
    assert.equal(new URL(page.url()).hash,'#sermons');
    await gateway.locator('a[href="#foundation"]').click();
    assert.equal(await page.locator('#foundation').isVisible(),true);
    assert.equal(await page.locator('#about').isVisible(),true);
    assert.equal(await page.locator('#foundation-mission-text').textContent(),base.foundation.missionText);
    await gateway.locator('#home-notices-link').click();
    assert.equal(await page.getByText('Full announcement text',{exact:true}).isVisible(),true);
    assert.equal(await page.locator('#verse').isVisible(),true);
    await gateway.locator('a[href="#testimonies"]').click();
    assert.equal(await page.locator('#testimonies').isVisible(),true);
    assert.equal(await page.locator('#prayer').isVisible(),false);
    assert.equal(await page.locator('#prayer-wall').isVisible(),false);
    await page.locator('#share-testimony summary').click();
    assert.equal(await page.locator('#testimony-form').isVisible(),true);
    await page.locator('#home-directions').click();
    await page.locator('#hq-raster-map .leaflet-marker-icon').waitFor();
    assert.equal(await page.locator('#visit-map').isVisible(),true);
    await page.locator('#home-expand-all').click();
    assert.equal(await page.locator('#home-expand-all').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#weekly').isVisible(),true);
    assert.equal(await page.locator('#give').isVisible(),true);
    assert.equal(await page.locator('#gallery').isVisible(),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight)>compactHeight*2);
    await page.locator('#home-expand-all').click();
    assert.equal(await page.locator('#give').isVisible(),false);
    assert.equal(await page.locator('#prayer').isVisible(),false);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    const settings={...base,weekly:[...bundled.weekly,{day:'Friday',time:'11 PM',title:'Private next service',private:true},{day:'Saturday',time:'7 AM',title:'Unpublished next service',published:false}]};
    const {page,errors}=await pageWith(390,settings,'reduce','2026-12-25T19:00:00Z','',false,true,'/#messages-archive');
    assert.match(await page.locator('#home-service-title').textContent(),/Sunday Morning Diplomatic Service/);
    assert.equal(await page.locator('#messages-archive').isVisible(),true);
    await page.evaluate(()=>location.hash='#give-options');
    await page.locator('#give-options').waitFor();
    await page.goBack(); await page.locator('#messages-archive').waitFor();
    assert.equal(new URL(page.url()).hash,'#messages-archive');
    assert.deepEqual(errors,[]);await page.close();
  }
  {
    const {page,errors}=await pageWith(390,{...base,layout:{items:[{id:'give',visible:false,published:false}],custom:[]}},'reduce',undefined,'',false,true);
    assert.equal(await page.locator('#home-service-title').textContent(),'Weekly services');
    // Giving is not published: do not promote it in the directory.
    assert.equal(await page.locator('#homepage-gateway a[data-home-destinations="give connect"]').isVisible(),false);
    assert.equal(await page.locator('#give').isVisible(),false);
    await page.locator('#home-expand-all').click();
    assert.equal(await page.locator('#give').isVisible(),false);
    assert.deepEqual(errors,[]);await page.close();
  }
  {
    const {page}=await pageWith(390,base,'reduce',undefined,'',false,true,'/#foundation',true);
    assert.equal(await page.locator('#foundation').isVisible(),true);
    assert.equal(await page.locator('#sermons').isVisible(),true);
    assert.equal(await page.locator('#home-expand-all').isVisible(),false);
    assert.equal(await page.locator('#prayer').isVisible(),false);
    await page.close();
  }
  for (const width of [390,1440]) {
    const {page,errors}=await pageWith(width,{...base,weekly:bundled.weekly},'reduce','2026-12-23T16:00:00Z');
    const agenda=page.locator('#calendar-agenda');
    await page.locator('#weekly .weekly-card').first().waitFor();
    assert.equal(await page.locator('#weekly .weekly-card').count(),4);
    assert.equal(await page.locator('#weekly .weekly-art-photo').count(),4);
    if (process.env.PAI_WEEKLY_PREVIEW_DIR) {
      await page.locator('#weekly').scrollIntoViewIfNeeded();
      await page.locator('#weekly .weekly-art-photo').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
      await page.locator('#weekly').screenshot({path:join(process.env.PAI_WEEKLY_PREVIEW_DIR, 'Weekly-Services-'+width+'.png')});
    }
    assert.equal(await agenda.locator('li').count(),4);
    assert.match(await agenda.innerText(),/Sunday Morning Diplomatic Service/);
    assert.match(await agenda.innerText(),/Sunday Evening Prophetic Service/);
    assert.match(await agenda.innerText(),/Friday Prophetic Service/);
    assert.match(await agenda.innerText(),/Tuesday Teaching Service/);
    const onSunday=await page.locator('#calendar-days td.has-public-event').filter({hasText:'27'}).innerText();
    assert.match(onSunday,/2 events/);
    await page.locator('#calendar-next').click();
    assert.equal(await agenda.locator('li').count(),19);
    assert.equal(await agenda.locator('.calendar-service-photo').count(),19);
    await page.locator('#calendar-prev').click();
    await page.locator('#calendar-prev').click();
    assert.equal(await agenda.locator('li').count(),0);
    assert.equal(await page.locator('#calendar-empty').isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    const {page,errors}=await pageWith(390,{...base,
      events:[{title:'Friday Prophetic Service',start:'2026-12-25T18:00:00Z'}],
      weekly:[...bundled.weekly,{day:'Tuesday',time:'6 PM',title:'Private meeting',private:true},
        {day:'Wednesday',time:'6 PM',title:'Unpublished service',published:false},
        {day:'Monday',time:'6 PM',title:'Unsafe artwork',image:'javascript:alert(1)',startsOn:'2027-12-23'}]
    },'reduce','2026-12-23T16:00:00Z');
    await page.locator('#weekly .weekly-card').first().waitFor();
    assert.equal(await page.locator('#calendar-agenda li').count(),4);
    assert.equal(await page.locator('#weekly .weekly-card').count(),5);
    assert.equal(await page.locator('#weekly .weekly-art-photo').count(),4);
    assert.equal(await page.getByText('Private meeting',{exact:true}).count(),0);
    assert.equal(await page.getByText('Unpublished service',{exact:true}).count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    const {page,errors}=await pageWith(390,{...base,
      weekly:bundled.weekly,contact:{...base.contact,address:'Headquarters: DVLA-Upper West Region, Ghana, XO-4613-8414'}
    },'reduce','2026-12-23T16:00:00Z');
    await page.locator('#weekly .weekly-card').first().waitFor();
    assert.equal(await page.locator('#weekly .weekly-gps a[target=_blank]').count(),4);
    assert.equal(await page.locator('#weekly .weekly-gps a[target=_blank]').first().getAttribute('href'),'https://ghanapostgps.com/map/#XO46138414');
    assert.equal(await page.locator('[data-hq-gps-code]').innerText(),'XO-4613-8414');
    assert.equal(await page.locator('#events-calendar [data-hq-gps]').isVisible(),true);
    assert.deepEqual(errors,[]);await page.close();
  }
  for (const width of [320,1440]) {
    const {page,errors}=await pageWith(width,{...base,weekly:bundled.weekly,contact:{...base.contact,address:'HQ Wa XO-4613-8414'}},'reduce',undefined,'test-restricted-public-key-12345',true);
    await page.locator('#hq-route-form').waitFor();
    assert.equal(await page.locator('#hq-map-frame').getAttribute('src'),null);
    assert.equal(await page.locator('#weekly a[href="#visit-map"]').count(),4);
    const external=new URL(await page.locator('#hq-external-directions').getAttribute('href'));
    assert.equal(external.searchParams.get('destination'),'10.10481701,-2.52945337');
    assert.equal(external.searchParams.has('origin'),false);
    await page.locator('#weekly a[href="#visit-map"]').first().click();
    await page.locator('#hq-raster-map .leaflet-marker-icon').waitFor();
    assert.equal(await page.locator('#hq-map-frame').isVisible(),false);
    assert.match(await page.locator('#hq-raster-map').innerText(),/OpenStreetMap/);
    await page.locator('#hq-current-location').click();
    await page.waitForFunction(()=>document.querySelector('#hq-map-frame').src.includes('/directions?'));
    const gpsRoute=new URL(await page.locator('#hq-map-frame').getAttribute('src'));
    assert.equal(gpsRoute.searchParams.get('origin'),'10.11001,-2.53002');
    assert.equal(gpsRoute.searchParams.get('destination'),'10.10481701,-2.52945337');
    await page.locator('#hq-route-mode').selectOption('walking');
    assert.equal(new URL(await page.locator('#hq-map-frame').getAttribute('src')).searchParams.get('mode'),'walking');
    await page.locator('#hq-route-origin').fill('Wa central market');
    await page.locator('#hq-route-form button[type=submit]').click();
    assert.equal(new URL(await page.locator('#hq-map-frame').getAttribute('src')).searchParams.get('origin'),'Wa central market');
    await page.locator('#hq-clear-route').click();
    assert.equal(await page.locator('#hq-route-origin').inputValue(),'');
    assert.equal(new URL(await page.locator('#hq-external-directions').getAttribute('href')).searchParams.has('origin'),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
    assert.deepEqual(errors,[]);await page.close();
  }
  {
    const settings={...base,contact:{...base.contact,address:'HQ Wa XO-4613-8414'}};
    const {page,errors}=await pageWith(390,settings);
    await page.locator('#visit-map').waitFor();
    assert.equal(await page.locator('#hq-route-form').isVisible(),false);
    assert.equal(await page.locator('#hq-map-frame').getAttribute('src'),null);
    await page.locator('#hq-load-map').click();
    await page.locator('#hq-raster-map .leaflet-marker-icon').waitFor();
    assert.equal(await page.locator('#hq-map-frame').isVisible(),false);
    assert.match(await page.locator('#hq-raster-map').innerText(),/OpenStreetMap/);
    assert.equal(new URL(await page.locator('#hq-external-directions').getAttribute('href')).searchParams.has('origin'),false);
    assert.deepEqual(errors,[]);await page.close();
  }
  {
    const {page,errors}=await pageWith(390,{...base,contact:{...base.contact,address:'Other branch XO-1234-5678'}});
    assert.equal(await page.locator('#visit-map').isVisible(),false);
    assert.deepEqual(errors,[]);await page.close();
  }
  for (const width of [320, 390, 430, 768, 1024, 1200, 1280, 1440]) {
    const { page, errors } = await pageWith(width);
    const viewport = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      contentWidth: document.documentElement.scrollWidth,
      hero: document.querySelector('#hero-section .hero-content').getBoundingClientRect().toJSON(),
    }));
    assert.ok(viewport.contentWidth <= viewport.width + 1, 'Horizontal document overflow at ' + width);
    assert.ok(viewport.hero.left >= 0 && viewport.hero.right <= viewport.width + 1, 'Hero overflow at ' + width);
    assert.equal(await page.locator('.foundation-grid .foundation-card').count(), 4);
    assert.equal(await page.locator('#foundation-mission-text').textContent(), base.foundation.missionText);
    assert.equal(await page.locator('#foundation-vision-text').textContent(), base.foundation.visionText);
    assert.equal(await page.locator('#foundation-confession-text').textContent(), base.foundation.confessionText);
    assert.ok(await page.locator('.foundation-card').evaluateAll(cards=>cards.every(c=>c.getBoundingClientRect().right<=document.documentElement.clientWidth+1)), 'Foundation card overflow at '+width);
    const brand = page.locator('#top .brand');
    assert.equal(await brand.getAttribute('data-logo-kind'), 'crest');
    assert.equal(await brand.locator('.brand-wordmark').isVisible(), true);
    const logoBounds = await brand.evaluate(el => {
      const brandRect = el.getBoundingClientRect();
      const searchRect = document.querySelector('#open-search').getBoundingClientRect();
      const emblem = el.querySelector('.brand-emblem').getBoundingClientRect();
      return { right: brandRect.right, searchLeft: searchRect.left, width: emblem.width, height: emblem.height };
    });
    assert.ok(logoBounds.right <= logoBounds.searchLeft, 'Brand overlaps header actions at ' + width);
    assert.equal(logoBounds.width, logoBounds.height, 'Header crest should remain circular');
    const nav = page.locator('#primary-nav');
    const toggle = page.locator('.menu-toggle');
    if (width <= 1279) {
      assert.equal(await nav.isVisible(), false);
      await toggle.click();
      await nav.waitFor({ state: 'visible' });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#primary-nav a').first().evaluate(el => el === document.activeElement), true);
      await page.keyboard.press('Escape');
      await nav.waitFor({ state: 'hidden' });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
      await toggle.click();
      await nav.locator('a[href="#events"]').click();
      await nav.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.body.classList.contains('nav-open')), false);
    } else {
      assert.equal(await nav.isVisible(), true);
      assert.equal(await toggle.isVisible(), false);
    }
    if (width <= 1279) {
      await toggle.click();
      await nav.waitFor({ state: 'visible' });
    }
    const watch = page.locator('#nav-watch');
    const watchButton = watch.locator('summary');
    assert.equal(await watchButton.innerText(), 'Watch');
    assert.equal(await watch.locator('a:visible').count(), 0);
    await watchButton.press('Enter');
    await watch.locator('a[href="#live"]').waitFor();
    assert.equal(await watch.locator('a[href="#sermons"]').isVisible(), true);
    assert.equal(await nav.locator(':scope > a[href="#live"], :scope > a[href="#sermons"]').count(), 0);
    assert.equal(await watch.locator('a[href="#sermons"]').innerText(), 'Recorded sermons');
    const visibleAtCenter = await watch.locator('a[href="#sermons"]').evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return el.contains(hit);
    });
    assert.ok(visibleAtCenter, 'Watch submenu is not clipped at ' + width);
    if (process.env.PAI_PREVIEW_DIRECTORY && (width === 390 || width === 1440)) {
      await page.screenshot({
        path: join(process.env.PAI_PREVIEW_DIRECTORY, `Prayer-Army-Watch-${width === 390 ? 'Phone' : 'Desktop'}.png`),
        animations: 'disabled',
        ...(width === 1440 ? { clip: { x: 0, y: 0, width, height: 490 } } : {}),
      });
    }
    await watch.locator('a[href="#sermons"]').focus();
    await page.keyboard.press('Escape');
    assert.equal(await watch.evaluate(el => el.open), false);
    assert.equal(await watchButton.evaluate(el => el === document.activeElement), true);
    const more = page.locator('#nav-more'), moreButton=more.locator('summary');
    await moreButton.press('Enter');
    assert.equal(await more.locator('a[href="/blog/"]').isVisible(),true);
    assert.equal(await more.locator('a[href="#gallery"]').isVisible(),true);
    await more.locator('a[href="#gallery"]').focus();
    await page.keyboard.press('Escape');
    assert.equal(await more.evaluate(el=>el.open),false);
    assert.equal(await moreButton.evaluate(el=>el===document.activeElement),true);
    if (width <= 1279) await page.keyboard.press('Escape');
    const visitStart = page.getByRole('link', { name: 'Plan your first visit' });
    assert.equal(await visitStart.getAttribute('href'), '#plan-your-visit');
    const visit = page.getByRole('region', { name: 'You’re welcome here.' });
    assert.ok(await visit.isVisible());
    assert.equal(await visit.getByRole('link', {name: 'Church calendar'}).getAttribute('href'), '#events-calendar');
    assert.equal(await visit.getByRole('link', {name: 'Contact the church'}).getAttribute('href'), '/contact');
    assert.equal(await visit.getByRole('link', {name: 'Browse messages'}).getAttribute('href'), '#sermons');
    assert.equal(await visit.getByRole('link', {name: 'Watch live'}).getAttribute('href'), '#live');
    assert.match(await visit.innerText(), /Ghana time \(GMT\)/);
    assert.equal(await page.locator('#hero-heading').evaluate(el => getComputedStyle(el).animationName), 'none');
    assert.equal(await visit.locator('.visitor-welcome-paths').evaluate(el => getComputedStyle(el).animationName), 'none');
    const sectionPadding = await page.locator('#main > :is(#plan-your-visit,#sermons,#live,#testimonies,#connect)').evaluateAll(sections => sections.map(section => Number.parseFloat(getComputedStyle(section).paddingBlockStart)));
    assert.equal(sectionPadding.length, 5);
    assert.ok(sectionPadding.every(padding => padding <= (width <= 760 ? 30 : 50)), 'public sections follow the compact spacing scale at ' + width + ': ' + sectionPadding.join(', '));
    assert.equal(await page.locator('#quick-links a[href="/academy"]').isVisible(), true);
    assert.equal(await page.locator('#quick-links .quick-grid > a:visible').count(), 4);
    assert.equal(await page.locator('#quick-links #hero-btn-visit').getAttribute('href'), '#connect');
    assert.equal(await page.locator('#hero-section .hero-media').evaluate(el => getComputedStyle(el).backgroundImage.includes('FB_IMG_1790281547438.jpg')), true);
    assert.equal(await page.locator('#about').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(10, 20, 37)');
    assert.equal(await page.locator('#sermons').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(242, 238, 228)');
    assert.equal(await page.locator('#footer').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(8, 17, 31)');
    assert.equal(await page.locator('#footer .footer-brand').getAttribute('data-logo-kind'), 'crest');
    assert.equal(await page.locator('#footer .brand-wordmark').isVisible(), true);
    assert.equal(await page.locator('#prayer').isVisible(), false);
    assert.equal(await page.locator('#events-track .event-empty').isVisible(), true);
    await page.locator('#past-events').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#events-track .event-slide').count(), 0);
    assert.equal(await page.locator('#past-grid').getByText(base.event.title).count(), 1);
    assert.deepEqual(errors, [], 'Uncaught homepage errors at ' + width);
    await page.close();
  }
  const welcomeMotion = await pageWith(390, base, 'no-preference');
  assert.equal(await welcomeMotion.page.locator('#hero-heading').evaluate(el => getComputedStyle(el).animationName), 'pai-welcome-in');
  await welcomeMotion.page.getByRole('link', { name: 'Plan your first visit' }).click();
  assert.equal(new URL(welcomeMotion.page.url()).hash, '#plan-your-visit');
  const visitMotion = await welcomeMotion.page.locator('.visitor-welcome-paths').evaluate(el => ({
    supported: CSS.supports('animation-timeline', 'view()'),
    name: getComputedStyle(el).animationName,
  }));
  assert.equal(visitMotion.name, visitMotion.supported ? 'pai-visit-arrival' : 'none');
  if (process.env.PAI_PREVIEW_DIRECTORY) {
    await welcomeMotion.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await welcomeMotion.page.screenshot({ path: join(process.env.PAI_PREVIEW_DIRECTORY, 'Prayer-Army-Homepage-Preview.png'), animations: 'disabled' });
    await welcomeMotion.page.locator('#plan-your-visit').screenshot({ path: join(process.env.PAI_PREVIEW_DIRECTORY, 'Prayer-Army-First-Visit-Preview.png'), animations: 'disabled' });
  }
  await welcomeMotion.page.close();
  const { page, errors } = await pageWith(390, future);
  assert.equal(await page.locator('#events-track .event-slide').count(), 2);
  assert.equal(await page.locator('#events-track .event-no-poster').count(), 1);
  assert.equal(await page.locator('#events-track').getByText('Private programme').count(), 0);
  const poster = page.locator('#events-track .event-poster img').first();
  assert.equal(await poster.evaluate(el => getComputedStyle(el).objectFit), 'contain');
  await page.locator('#events-next').click();
  assert.equal(await page.locator('#events-track .event-no-poster').getAttribute('aria-hidden'), 'false');
  await page.locator('#quick-links a[href="/academy"]').click();
  assert.equal(new URL(page.url()).pathname, '/academy');
  assert.equal(await page.locator('.nav-links a[href="/"]').count(), 1);
  assert.equal(await page.locator('.hero a[href="#catalog"]').count(), 1);
  assert.deepEqual(errors, [], 'Uncaught public site errors');
  await page.close();
  const custom = await pageWith(390, {
    ...base, general: { ...base.general, logoUrl: '/assets/images/statement-of-faith.jpg' },
    hero: { ...base.hero, bgImage: 'assets/images/FB_IMG_1790281482379.jpg', btnVisitText: 'Meet our church', btnVisitLink: '#contact' },
    foundation: { ...base.foundation, missionText: 'An administrator-edited mission statement.', confessionText: 'An administrator-edited confession statement.' },
  });
  const customBrand = custom.page.locator('#top .brand');
  assert.equal(await customBrand.getAttribute('data-logo-kind'), 'custom');
  assert.equal(await customBrand.locator('.brand-wordmark').isVisible(), false);
  assert.equal(await customBrand.locator('#site-logo-header').evaluate(el => getComputedStyle(el).objectFit), 'contain');
  assert.equal(await custom.page.locator('#footer .footer-brand').getAttribute('data-logo-kind'), 'custom');
  assert.equal(await custom.page.locator('#footer .brand-wordmark').isVisible(), false);
  assert.equal(await custom.page.locator('#quick-links #hero-btn-visit').getAttribute('href'), '#contact');
  assert.equal(await custom.page.locator('#hero-visit-label').textContent(), 'Meet our church');
  assert.equal(await custom.page.locator('#about-mission-summary').textContent(), 'An administrator-edited mission statement.');
  assert.equal(await custom.page.locator('#foundation-confession-text').textContent(), 'An administrator-edited confession statement.');
  assert.ok((await custom.page.locator('#hero-section .hero-media').evaluate(el => getComputedStyle(el).backgroundImage)).includes('FB_IMG_1790281482379.jpg'));
  assert.deepEqual(custom.errors, []);
  await custom.page.close();
  for (const [file, kind] of [['test-uploaded-seal.svg', 'uploaded-crest'], ['test-square-art.svg', 'custom-square']]) {
    const upload = await pageWith(390, { ...base, general: { ...base.general, logoUrl: '/assets/images/' + file } });
    const brand = upload.page.locator('#top .brand');
    await upload.page.locator('#top .brand[data-logo-kind="' + kind + '"]').waitFor();
    assert.equal(await brand.locator('.brand-wordmark').isVisible(), true);
    const emblem = brand.locator('.brand-emblem');
    if (kind === 'uploaded-crest') assert.equal(await emblem.evaluate(el => getComputedStyle(el).borderRadius), '50%');
    else assert.notEqual(await emblem.evaluate(el => getComputedStyle(el).borderRadius), '50%');
    const fits = await brand.evaluate(el => el.getBoundingClientRect().right <= document.querySelector('#open-search').getBoundingClientRect().left);
    assert.ok(fits, 'uploaded crest must not overlap header controls');
    await upload.page.locator('#footer .footer-brand').scrollIntoViewIfNeeded();
    await upload.page.locator('#footer .footer-brand[data-logo-kind="' + kind + '"]').waitFor();
    assert.equal(await upload.page.locator('#footer .brand-wordmark').isVisible(), true);
    await upload.page.goto('https://pai.test/academy');
    await upload.page.locator('.nav .brand[data-logo-kind="' + kind + '"]').waitFor();
    assert.equal(await upload.page.locator('.nav .brand strong').isVisible(), true);
    assert.deepEqual(upload.errors, []);
    await upload.page.close();
  }
  // Scroll controls use real scroll distance, preserve all content, and
  // honour the device's reduced-motion preference.
  const scrollTest = await pageWith(390);
  assert.equal(await scrollTest.page.locator('#return-to-top').isVisible(), false);
  assert.equal(await scrollTest.page.locator('#give > .container.reveal').evaluate(el => getComputedStyle(el).opacity), '1');
  await scrollTest.page.evaluate(() => document.querySelector('#give').scrollIntoView({ behavior: 'instant', block: 'start' }));
  await scrollTest.page.waitForFunction(() => document.querySelector('#primary-nav a[href="#give"]').getAttribute('aria-current') === 'location');
  assert.equal(await scrollTest.page.locator('#return-to-top').isVisible(), true);
  assert.ok(await scrollTest.page.locator('#page-scroll-fill').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a > 0));
  assert.ok(await scrollTest.page.evaluate(() => document.querySelector('#give').getBoundingClientRect().top >= document.querySelector('#top').getBoundingClientRect().bottom - 2));
  assert.equal(await scrollTest.page.locator('.pai-scroll-enter').count(), 0);
  const returnToTop = scrollTest.page.locator('#return-to-top');
  await returnToTop.click();
  await scrollTest.page.waitForFunction(() => scrollY < 2);
  // Button visibility is updated in a scroll-driven animation frame.
  await returnToTop.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await scrollTest.page.locator('#top .brand').evaluate(el => document.activeElement === el), true);
  assert.deepEqual(scrollTest.errors, []);
  await scrollTest.page.close();

  const motion = await pageWith(390, base, 'no-preference');
  await motion.page.evaluate(() => {
    const target = document.querySelector('#give .give-intro');
    window.giveEntrances = 0;
    new MutationObserver(() => {
      if (target.classList.contains('pai-scroll-enter')) window.giveEntrances++;
    }).observe(target, { attributes: true, attributeFilter: ['class'] });
    target.scrollIntoView({ behavior: 'instant', block: 'center' });
  });
  await motion.page.waitForFunction(() => window.giveEntrances >= 1);
  await motion.page.locator('#give .give-intro.pai-scroll-enter').waitFor({ state: 'detached' });
  await motion.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await motion.page.evaluate(() => document.querySelector('#give .give-intro').scrollIntoView({ behavior: 'instant', block: 'center' }));
  await motion.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await motion.page.evaluate(() => window.giveEntrances), 1);
  assert.equal(await motion.page.locator('#give > .container.reveal').evaluate(el => getComputedStyle(el).opacity), '1');
  assert.deepEqual(motion.errors, []);
  await motion.page.close();

  const noGiving = await pageWith(320, { ...base, giving: { ...base.giving, methods: [], momo: '', link: '', note: '' } });
  assert.equal(await noGiving.page.locator('#give-link-btn').getAttribute('href'), '#connect');
  assert.equal(await noGiving.page.locator('#give-options').isVisible(), true);
  assert.equal(await noGiving.page.locator('#pay-grid').isVisible(), false);
  assert.equal(await noGiving.page.locator('#give-help-link').getAttribute('href'), '#connect');
  assert.equal(await noGiving.page.locator('#give-status').isVisible(), true);
  await noGiving.page.locator('[data-support-inquiry="partnership"]').click();
  assert.equal(await noGiving.page.locator('#connect-form select[name="kind"]').inputValue(), 'question');
  assert.match(await noGiving.page.locator('#connect-form textarea[name="note"]').inputValue(), /partnering with Prayer Army International/);
  await noGiving.page.locator('#connect-form textarea[name="note"]').fill('Keep my existing enquiry');
  await noGiving.page.locator('[data-support-inquiry="volunteer"]').click();
  assert.equal(await noGiving.page.locator('#connect-form select[name="kind"]').inputValue(), 'volunteer');
  assert.equal(await noGiving.page.locator('#connect-form textarea[name="note"]').inputValue(), 'Keep my existing enquiry');
  assert.deepEqual(noGiving.errors, []);
  await noGiving.page.close();

  const methods = [{ type: 'momo', title: 'Test Mobile Money', rows: [
    { label: 'Account number', value: '0000000000' },
    { label: 'Account name', value: 'Test account' },
  ] }, { type: 'online', title: 'Test payment link', rows: [
    { label: 'Payment page', value: 'https://payment.example.test/checkout' },
  ] }];
  const manual = await pageWith(320, { ...base, giving: { ...base.giving, link: '', methods, momo: 'Test legacy instructions', note: 'Test payment note' } });
  assert.equal(await manual.page.locator('#give-link-btn').getAttribute('href'), '#give-options');
  assert.equal(await manual.page.locator('#give-options').isVisible(), true);
  assert.equal(await manual.page.locator('#give .pay-card').count(), 2);
  assert.equal(await manual.page.locator('#give .pay-value').first().textContent(), '0000000000');
  assert.equal(await manual.page.locator('#give .pay-copy, #give-momo-copy').count(), 0);
  assert.equal(await manual.page.locator('#give .pay-value').first().evaluate(el => getComputedStyle(el).userSelect), 'text');
  assert.equal(await manual.page.locator('#give-momo-text').textContent(), 'Test legacy instructions');
  assert.equal(await manual.page.locator('#pay-note').textContent(), 'Test payment note');
  assert.equal(await manual.page.locator('#give-momo-text').isVisible(), true);
  assert.equal(await manual.page.locator('#give .pay-host').first().textContent(), 'payment.example.test');
  assert.ok(await manual.page.locator('#give').evaluate(el => [...el.querySelectorAll('.pay-card,.support-pathway,.give-options')].every(card => card.getBoundingClientRect().right <= document.documentElement.clientWidth + 1)));
  assert.equal(await manual.page.locator('#give .pay-link').first().getAttribute('href'), 'https://payment.example.test/checkout');
  assert.deepEqual(manual.errors, []);
  await manual.page.close();

  const online = await pageWith(390, { ...base, giving: { ...base.giving, link: 'https://payment.example.test/give', methods } });
  assert.equal(await online.page.locator('#give-link-btn').getAttribute('href'), 'https://payment.example.test/give');
  assert.equal(await online.page.locator('#give-link-label').textContent(), 'Give online');
  assert.equal(await online.page.locator('#give-link-btn').getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await online.page.locator('#give-methods-link').isVisible(), true);
  assert.equal(await online.page.locator('#give-status').isVisible(), false);
  assert.equal(await online.page.locator('.pay-direct .pay-link').getAttribute('href'), 'https://payment.example.test/give');
  assert.equal(await online.page.locator('#give .pay-card').count(), 3);
  assert.deepEqual(online.errors, []);
  await online.page.close();

  const directOnly = await pageWith(320, { ...base, giving: { ...base.giving, methods: [], momo: '', note: '', link: 'https://payment.example.test/give' } });
  assert.equal(await directOnly.page.locator('#give-options').isVisible(), true);
  assert.equal(await directOnly.page.locator('#give .pay-card').count(), 1);
  assert.equal(await directOnly.page.locator('#give .pay-host').textContent(), 'payment.example.test');
  assert.equal(await directOnly.page.locator('#give-recipient-reminder').isVisible(), true);
  assert.deepEqual(directOnly.errors, []);
  await directOnly.page.close();

  const duplicate = await pageWith(1024, { ...base, giving: { ...base.giving, methods, momo: '', link: 'https://payment.example.test/checkout' } });
  assert.equal(await duplicate.page.locator('#give .pay-card').count(), 2);
  assert.equal(await duplicate.page.locator('#give .pay-direct').count(), 0);
  assert.deepEqual(duplicate.errors, []);
  await duplicate.page.close();

  const hiddenConnect = await pageWith(390, { ...base, layout: { items: [{ id: 'connect', visible: false, published: false }], custom: [] } });
  assert.equal(await hiddenConnect.page.locator('#give-link-btn').getAttribute('href'), '#contact');
  assert.equal(await hiddenConnect.page.locator('#give-help-link').getAttribute('href'), '#contact');
  assert.equal(await hiddenConnect.page.locator('[data-support-inquiry="partnership"]').getAttribute('href'), '#contact');
  assert.deepEqual(hiddenConnect.errors, []);
  await hiddenConnect.page.close();
  console.log('Public website checks passed at mobile, tablet and desktop widths.');
} finally {
  await browser.close();
}
