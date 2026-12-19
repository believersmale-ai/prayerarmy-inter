import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import express from 'express';
import {createAcademyStaffRouter} from '../academy-staff.js';
import {createAcademyStudentRouter} from '../academy-student.js';
import {looksLikePrivatePdf} from '../academy-materials.js';

const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const statuses={owner:{via:'account',user_id:'1',permissions:['security']},
  legacy:{via:'legacy',permissions:['security']}, usher:{via:'account',user_id:'2',permissions:['attendance']}};
const accounts={active:{id:'1',roles:['student']},completed:{id:'2',roles:['student']},
  withdrawn:{id:'3',roles:['student']},unrelated:{id:'4',roles:['member']}};
const enrollment={1:'active',2:'completed',3:'withdrawn'};
const metadata=({pdf:bytes,...other})=>other;
function database(){
 let publishedCourse=true,missingSchema=false;
 const rows=new Map();
 const valid=(course,account)=>course==='1'&&publishedCourse&&['active','completed'].includes(enrollment[account]);
 const execute=async(sql,params)=>{
  if(sql.includes('academy_private_materials')&&missingSchema)throw Object.assign(Error('fixture'),{code:'ER_NO_SUCH_TABLE'});
  if(sql.startsWith('SELECT id FROM academy_courses'))return [params[0]==='1'?[{id:'1'}]:[]];
  if(sql.startsWith('SELECT COUNT'))return [[{n:rows.size}]];
  if(sql.startsWith('INSERT')) {
   const [course_id,title,description,byte_size,pdf]=params;
   rows.set('100',{id:'100',course_id,title,description,byte_size,pdf,published:0});return [{insertId:100}];
  }
  if(sql.includes('LEFT JOIN academy_private_materials')) {
   if(!valid(params[0],params[1]))return [[]];
   const published=[...rows.values()].filter(r=>r.published===1).map(metadata);
   return [published.length?published:[{id:null}]];
  }
  if(sql.includes('SELECT m.byte_size,m.pdf')) {
   const r=rows.get(params[0]);
   return [r&&r.published===1&&valid(params[1],params[2])?[{byte_size:r.byte_size,pdf:r.pdf}]:[]];
  }
  if(sql.startsWith('SELECT byte_size,pdf')) {
   const r=rows.get(params[0]);return [r?[{byte_size:r.byte_size,pdf:r.pdf}]:[]];
  }
  if(sql.startsWith('SELECT id,title,description'))return [[...rows.values()].map(metadata)];
  if(sql.startsWith('UPDATE')) {
   const r=rows.get(params[1]);if(r)r.published=params[0];
   return [{affectedRows:r?1:0}];
  }
  if(sql.startsWith('DELETE')) {
   const r=rows.get(params[0]);return [{affectedRows:r?.published===0&&rows.delete(params[0])?1:0}];
  }
  throw new Error('Unexpected fixture SQL: '+sql);
 };
 return {execute,getConnection:async()=>({execute,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}}),
  archive(){publishedCourse=false},schemaMissing(){missingSchema=true}};
}

test('private PDF validation needs a supported signature, bounded length and a trailer',()=>{
 assert.equal(looksLikePrivatePdf(pdf),true);
 assert.equal(looksLikePrivatePdf(pdf.subarray(0,20)),false);
 assert.equal(looksLikePrivatePdf(Buffer.from('plain text that is not actually an uploaded PDF')),false);
 assert.equal(looksLikePrivatePdf(Buffer.concat([pdf,Buffer.alloc(4*1024*1024)])),false);
});

test('staff-only drafts and enrolled-only downloads through protected Academy HTTP routers',async t=>{
 const switches=['PAI_ACADEMY_STAFF_ENABLED','PAI_ACADEMY_STUDENTS_ENABLED','PAI_ACADEMY_RESOURCES_ENABLED','PAI_ACADEMY_MATERIAL_UPLOADS_ENABLED'];
 const saved=Object.fromEntries(switches.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value}});
 for(const key of switches)process.env[key]='true';
 t.mock.method(console,'error',()=>{});
 const db=database();
 const app=express();
 app.use(express.json());
 app.use('/staff',createAcademyStaffRouter({db,staff:{authorize(req,_res,next){req.staff=statuses[req.get('fixture-staff')];next()}}}));
 app.use('/learner',(req,_res,next)=>{req.publicAccount=accounts[req.get('fixture-user')];next()},createAcademyStudentRouter(db));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close()});
 const origin='http://127.0.0.1:'+server.address().port;
 const call=(pathname,{staff='owner',user='',method='GET',body,wrongOrigin=false}={})=>fetch(origin+pathname,{
  method,body,headers:{'fixture-staff':staff,'fixture-user':user,origin:wrongOrigin?'https://invalid.example':origin,
  ...(typeof body==='string'?{'content-type':'application/json'}:{})},signal:AbortSignal.timeout(8000),
 });
 const form=(bytes=pdf,mime='application/pdf')=>{const f=new FormData();f.append('title','Sample private handbook');
  f.append('description','A staging fixture');f.append('file',new Blob([bytes],{type:mime}),'fixture.pdf');return f};
 const staffPath='/staff/courses/1/material-files', learnerPath='/learner/courses/1/material-files';
 const studentDownload=learnerPath+'/100/download';
 process.env.PAI_ACADEMY_MATERIAL_UPLOADS_ENABLED='false';
 assert.equal((await call(staffPath)).status,404);
 assert.equal((await call(learnerPath,{user:'active'})).status,404);
 process.env.PAI_ACADEMY_MATERIAL_UPLOADS_ENABLED='true';
 assert.equal((await call(staffPath,{staff:'legacy',method:'POST',body:form()})).status,403);
 assert.equal((await call(staffPath,{staff:'usher',method:'POST',body:form()})).status,403);
 assert.equal((await call(staffPath,{wrongOrigin:true,method:'POST',body:form()})).status,403);
 assert.equal((await call(staffPath,{method:'POST',body:form(pdf,'text/plain')})).status,400);
 assert.equal((await call(staffPath,{method:'POST',body:form(Buffer.alloc(4*1024*1024+1))})).status,413);
 const created=await call(staffPath,{method:'POST',body:form()});
 assert.equal(created.status,201);
 assert.deepEqual(await created.json(),{id:'100',published:false});
 const draft=await(await call(staffPath)).json();
 assert.equal(draft.materials[0].title,'Sample private handbook');
 assert.equal('pdf' in draft.materials[0],false);
 const downloadStaff=await call('/staff/material-files/100/download');
 assert.equal(downloadStaff.status,200);
 assert.deepEqual(Buffer.from(await downloadStaff.arrayBuffer()),pdf);
 assert.deepEqual((await(await call(learnerPath,{user:'active'})).json()).materials,[]);
 assert.equal((await call(studentDownload,{user:'active'})).status,404);
 const publish=await call('/staff/material-files/100/publish',{method:'POST',body:'{"published":true}'});
 assert.equal(publish.status,200);
 assert.equal((await call('/staff/material-files/100',{method:'DELETE'})).status,409);
 assert.equal((await call(learnerPath)).status,403);
 assert.equal((await call(learnerPath,{user:'withdrawn'})).status,403);
 assert.equal((await call(studentDownload,{user:'unrelated'})).status,404);
 assert.equal((await call('/learner/courses/2/material-files/100/download',{user:'active'})).status,404);
 const listing=await(await call(learnerPath,{user:'active'})).json();
 assert.equal(listing.materials[0].published,true);
 assert.equal('pdf' in listing.materials[0],false);
 const dl=await call(studentDownload,{user:'completed'});
 assert.equal(dl.status,200);
 assert.match(dl.headers.get('content-disposition'),/^attachment/);
 assert.match(dl.headers.get('cache-control'),/no-store/);
 assert.equal(dl.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.equal(dl.headers.get('x-content-type-options'),'nosniff');
 assert.deepEqual(Buffer.from(await dl.arrayBuffer()),pdf);
 db.archive();
 assert.equal((await call(studentDownload,{user:'active'})).status,404);
 assert.equal((await call('/staff/material-files/100/publish',{method:'POST',body:'{"published":false}'})).status,200);
 assert.equal((await call('/staff/material-files/100',{method:'DELETE'})).status,204);
 db.schemaMissing();
 assert.equal((await call(staffPath)).status,503);
});
