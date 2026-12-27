import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
const files={
 '/academy/apply':['academy-apply.html','text/html'],
 '/assets/images/prayer-army-logo.png':['assets/images/prayer-army-logo.png','image/png'],
 '/assets/images/FB_IMG_1790280284954.jpg':['assets/images/FB_IMG_1790280284954.jpg','image/jpeg'],
};
let posts=[];
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path in files){const [file,type]=files[path];res.setHeader('Content-Type',type);return res.end(await readFile(new URL('../'+file,import.meta.url)))}
  res.setHeader('Content-Type','application/json');
  if(path==='/api/academy/catalog')return res.end(JSON.stringify({courses:[{id:'3',title:'Sample course'}]}));
  if(path==='/api/academy/admissions/programs')return res.end(JSON.stringify({programs:[{id:'7',title:'Sample programme',course_count:2}]}));
  if(path==='/api/academy/admissions/apply'&&req.method==='POST'){let body='';for await(const chunk of req)body+=chunk;posts.push(JSON.parse(body));res.statusCode=202;return res.end(JSON.stringify({message:'Your application is on record.'}))}
  res.statusCode=404;res.end('{}')
 }catch{res.statusCode=500;res.end('{}')}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({...(process.env.PAI_TEST_CHROMIUM?{executablePath:process.env.PAI_TEST_CHROMIUM}:{}),headless:true,args:['--no-sandbox']});
try{
 for(const width of [390,1440]){
  posts=[];const context=await browser.newContext({viewport:{width,height:950},isMobile:width===390,hasTouch:width===390});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  try{
   await page.goto(base+'/academy/apply?program=7');await page.getByRole('heading',{name:'Your profile'}).waitFor();
   await page.locator('#profile-next').click();assert.equal(await page.locator('[data-step="0"]').isVisible(),true);
   await page.locator('#name').fill('Synthetic Applicant');await page.locator('#email').fill('applicant@example.test');
   await page.locator('#profile-next').click();await page.locator('#course').waitFor();await page.waitForFunction(()=>!document.querySelector('#course').disabled);
   assert.equal(await page.locator('#course').inputValue(),'program:7');await page.locator('#motivation').fill('I am practicing the Academy application workflow.');
   await page.locator('#programme-next').click();await page.getByRole('heading',{name:'Review and submit'}).waitFor();
   assert.equal(posts.length,0);assert.match(await page.locator('#review').innerText(),/Synthetic Applicant/);assert.match(await page.locator('#review').innerText(),/Sample programme/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   if(process.env.PAI_CAPTURE_DIR){await mkdir(process.env.PAI_CAPTURE_DIR,{recursive:true});await page.screenshot({path:process.env.PAI_CAPTURE_DIR+'/application-review-'+width+'.png',fullPage:true})}
   await page.locator('#review-back').click();await page.locator('#phone').fill('');await page.locator('#profile-next').click();await page.locator('#programme-next').click();
   await page.locator('#send').click();await page.locator('#confirmation').waitFor();assert.equal(posts.length,1);
   assert.deepEqual(posts[0],{program_id:'7',full_name:'Synthetic Applicant',email:'applicant@example.test',phone:'',motivation:'I am practicing the Academy application workflow.'});
   assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.deepEqual(errors,[]);
   console.log('Application form synthetic browser passed at '+width+'px')
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
