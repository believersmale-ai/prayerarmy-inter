import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { blogPages } from '../node-blog.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const settings=JSON.parse(await readFile(join(root,'site-settings.json'),'utf8'));
const browser=await chromium.launch({headless:true, executablePath:process.env.PAI_TEST_CHROMIUM||undefined});
const start='2027-01-01T00:00:00Z',end='2027-01-08T00:00:00Z';
const routes={'/':'index.html','/academy':'academy-landing.html','/academy/login/student':'academy-login-student.html','/member':'member-portal.html','/admin':'admin.html','/church':'church-management.html','/finance':'finance.html','/academy/learn':'academy.html','/academy/admin':'academy-admin.html','/academy/instructor':'academy-instructor.html','/academy/apply':'academy-apply.html'};
async function open(path,width,time=start,{clock=false,timezoneId='Africa/Accra'}={}) {
  const context=await browser.newContext({viewport:{width,height:width<500?844:960},timezoneId,reducedMotion:'reduce'});
  const page=await context.newPage();
  if(clock) await page.clock.install({time:new Date(time)}); else await page.clock.setFixedTime(new Date(time));
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', async route=>{
    const u=new URL(route.request().url());
    if(u.origin!=='https://pai.test')return route.abort();
    if(u.pathname==='/api/settings')return route.fulfill({json:{...settings,announcement:{enabled:false}}});
    if(u.pathname==='/api/academy/catalog')return route.fulfill({json:{courses:[]}});
    if(u.pathname==='/api/public/media-posts')return route.fulfill({json:{posts:[]}});
    if(u.pathname==='/api/public/map-config')return route.fulfill({json:{embedKey:''}});
    if(u.pathname==='/api/runtime')return route.fulfill({json:{backend:'node',ready:true}});
    if(u.pathname==='/api/admin/session'||u.pathname==='/api/public/me')return route.fulfill({status:401,json:{error:'Sign in required'}});
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:401,json:{error:'Sign in required'}});
    if(blogPages.has(u.pathname))return route.fulfill({contentType:'text/html',body:blogPages.get(u.pathname)});
    const f=resolve(root,routes[u.pathname]||u.pathname.slice(1));
    if(!f.startsWith(root.endsWith(sep)?root:root+sep))return route.fulfill({status:404});
    if(!routes[u.pathname]&&!/^\/assets\/(seasonal|images|vendor)\//.test(u.pathname)&&!/^\/[\w.-]+\.(js|css|json)$/.test(u.pathname))return route.fulfill({status:404});
    try{return await route.fulfill({path:f});}catch{return route.fulfill({status:404});}
  });
  await page.goto('https://pai.test'+path,{waitUntil:'load'});
  return {context,page,errors};
}
const visibleGreeting=async p=>p.locator('.pai-new-year:visible').count();
const controls=async p=>p.locator('a,button,input,select,textarea').count();
try {
  for(const width of [320,390,768,1440]){
    for(const path of ['/','/academy','/academy/login/student','/member','/admin']){
      const {page,context}=await open(path,width,'2027-01-03T12:00:00Z');
      assert.equal(await page.locator('html').getAttribute('data-pai-new-year'),'2027',path);
      assert.ok(await visibleGreeting(page)>0,'Visible greeting: '+path);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow: '+path+' '+width);
      const n=await controls(page);
      // All visible controls are preserved across the exact expiry via reload.
      await page.clock.setFixedTime(new Date(end));await page.reload();
      assert.equal(await visibleGreeting(page),0,path);
      assert.equal(await page.locator('html').getAttribute('data-pai-new-year'),null,path);
      assert.equal(await controls(page),n,'Control count unchanged '+path);
      await context.close();
    }
  }
  for (const path of ['/church','/finance','/academy/learn','/academy/admin','/academy/instructor','/blog/']){
    const {page,context}=await open(path,1440,start);
    assert.equal(await page.locator('html').getAttribute('data-pai-new-year'),'2027',path);
    assert.ok(await page.locator('.pai-new-year').count()>0,path);
    await context.close();
  }
  // Boundary in non-Ghana timezone and actual expiry during an open page.
  const live=await open('/',390,'2027-01-07T23:59:59Z',{clock:true,timezoneId:'America/New_York'});
  assert.equal(await visibleGreeting(live.page),1);
  await live.page.clock.fastForward(1500);
  assert.equal(await visibleGreeting(live.page),0);
  await live.context.close();
  const future=await open('/',390,'2026-12-31T23:59:59Z',{clock:true,timezoneId:'Asia/Tokyo'});
  assert.equal(await visibleGreeting(future.page),0);
  await future.page.clock.fastForward(1500);
  assert.equal(await visibleGreeting(future.page),1);
  await future.context.close();
  if(process.env.PAI_NEW_YEAR_SCREENSHOTS){
    for(const [path,name] of [['/','Home'],['/academy','Academy'],['/academy/login/student','Student-Sign-In'],['/member','Member'],['/admin','Admin-Sign-In']]){
      for(const [width,label] of [[390,'Phone'],[1440,'Laptop']]){
        const {page,context}=await open(path,width,'2027-01-01T12:00:00Z');
        await page.screenshot({path:join(process.env.PAI_NEW_YEAR_SCREENSHOTS,'Prayer-Army-'+name+'-'+label+'.png'),animations:'disabled'});
        await context.close();
      }
    }
  }
  console.log('New Year seasonal surfaces, responsive layout, preserved controls and exact UTC boundaries passed.');
}finally{await browser.close();}
