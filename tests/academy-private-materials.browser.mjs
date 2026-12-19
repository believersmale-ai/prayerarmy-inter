import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const base='https://academy-material-fixture.invalid';
const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const pages=Object.fromEntries(await Promise.all([
 ['/academy/admin','academy-admin.html'],['/academy/learn','academy.html'],['/academy-design.css','academy-design.css'],
].map(async([route,file])=>[route,await readFile(file,'utf8')])));
const browser=await chromium.launch({
 ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),
 args:['--no-sandbox'],
});
try{
 let item=null;
 const course={id:'1',title:'Sample Course',enrollment_status:'active'};
 const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;
  if(url.origin!==base)return route.abort();
  if(p in pages)return route.fulfill({contentType:p.endsWith('.css')?'text/css':'text/html',body:pages[p]});
  const json=(data,status=200)=>route.fulfill({status,json:data});
  const m=route.request().method(),staff='/api/academy/staff',learner='/api/public/academy';
  if(p==='/api/public/me')return json({account:{roles:['student']}});
  if(p===staff+'/material-files/availability')return json({available:true});
  if([staff+'/courses',learner+'/courses',learner+'/my-courses'].includes(p))return json({courses:[course]});
  if(p===staff+'/courses/1/material-files'&&m==='POST'){
   assert.match(route.request().headers()['content-type'],/^multipart\/form-data; boundary=/);
   assert.match(route.request().postData(),/Sample guide/);
   item={id:'100',title:'Sample guide',description:'Staging sample only',byte_size:pdf.length,published:false};
   return json({id:'100',published:false},201);
  }
  if(p===staff+'/courses/1/material-files')return json({materials:item?[item]:[]});
  if(p===staff+'/material-files/100/publish'){
   item.published=route.request().postDataJSON().published;
   return json({published:item.published});
  }
  if(p===learner+'/courses/1/material-files')return json({materials:item?.published?[item]:[]});
  if(p===learner+'/courses/1/material-files/100/download'&&item?.published)
    return route.fulfill({headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="sample.pdf"'},body:pdf});
  if(p===learner+'/courses/1/lessons')return json({lessons:[]});
  if(p===learner+'/courses/1/resources')return json({resources:[]});
  return json({error:'Optional module unavailable in this fixture'},404);
 });
 const admin=await context.newPage();
 await admin.goto(base+'/academy/admin');
 await admin.locator('#private-pdf-course option[value="1"]').waitFor({state:'attached'});
 await admin.selectOption('#private-pdf-course','1');
 await admin.fill('#private-pdf-title','Sample guide');
 await admin.locator('#private-pdf-file').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:pdf});
 await admin.getByRole('button',{name:'Save draft PDF'}).click();
 await admin.locator('#private-pdf-list').getByText(/Draft · PDF/).waitFor();
 const learner=await context.newPage();
 await learner.goto(base+'/academy/learn');
 await Promise.all([learner.waitForResponse(r=>r.url().endsWith('/courses/1/material-files')),
   learner.getByRole('button',{name:'View lessons'}).click()]);
 assert.equal(await learner.locator('#student-private-pdfs').isVisible(),false);
 await admin.locator('#private-pdf-list').getByRole('button',{name:'Publish',exact:true}).click();
 await admin.locator('#private-pdf-list').getByText(/Published · PDF/).waitFor();
 await learner.getByRole('button',{name:'View lessons'}).click();
 const link=learner.locator('#student-private-pdfs').getByRole('link',{name:/Download PDF/});
 await link.waitFor();
 const [download]=await Promise.all([learner.waitForEvent('download'),link.click()]);
 assert.equal(download.suggestedFilename(),'sample.pdf');
 await admin.locator('#private-pdf-list').getByRole('button',{name:'Unpublish',exact:true}).click();
 await admin.locator('#private-pdf-list').getByText(/Draft · PDF/).waitFor();
 await learner.getByRole('button',{name:'View lessons'}).click();
 await learner.locator('#student-private-pdfs').waitFor({state:'hidden'});
 await learner.setViewportSize({width:1440,height:900});
 assert.equal(await learner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 console.log('Academy browser passed: staff draft upload, publish, enrolled PDF download, and unpublish.');
} finally {await browser.close()}
