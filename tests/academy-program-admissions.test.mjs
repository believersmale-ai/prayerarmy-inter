import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import express from 'express';
import mysql from 'mysql2/promise';
import {createAcademyAdmissionsRouter} from '../academy-admissions.js';
import {createPublicAccountRouter} from '../public-auth.js';

test('programme admissions snapshot and enroll all courses through a one-time invite', {skip:!process.env.PAI_TEST_DB_PORT},async t=>{
 const options={host:process.env.PAI_TEST_DB_HOST||'127.0.0.1',port:Number(process.env.PAI_TEST_DB_PORT),user:process.env.PAI_TEST_DB_USER||'root',password:process.env.PAI_TEST_DB_PASSWORD||'',multipleStatements:true};
 const name='academy_admit_'+randomUUID().replaceAll('-',''),root=await mysql.createConnection(options);
 await root.query('CREATE DATABASE `'+name+'`');
 const db=mysql.createPool({...options,database:name});
 t.after(async()=>{await db.end();await root.query('DROP DATABASE `'+name+'`');await root.end()});
 for(const file of ['001_public_identity.sql','002_membership_configuration.sql','006_academy_foundation.sql','010_academy_admissions.sql','011_academy_program_resources.sql','025_academy_program_admissions.sql'])await db.query(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const env={NODE_ENV:'test',PAI_ACADEMY_ADMISSIONS_ENABLED:'true',PAI_ACADEMY_PROGRAMS_ENABLED:'true',PAI_ACADEMY_PROGRAM_ADMISSIONS_ENABLED:'true',PAI_PUBLIC_ACCOUNTS_ENABLED:'true',PAI_PUBLIC_BASE_URL:'https://sample.example.test'};
 for(const [key,value] of Object.entries(env)){const before=process.env[key];process.env[key]=value;t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before})}
 await db.execute("INSERT INTO academy_courses(title,slug,status) VALUES ('First','first','published'),('Second','second','published'),('Later','later','draft')");
 await db.execute("INSERT INTO academy_programs(title,status) VALUES ('Leadership','published'),('Incomplete','published'),('Not published','draft')");
 await db.execute("INSERT INTO academy_program_courses(program_id,course_id,position) VALUES (1,1,1),(1,2,2),(2,3,1),(3,1,1)");
 const invites=new Map();
 const admissions=createAcademyAdmissionsRouter({db,staff:{authorize(req,res,next){if(!req.get('x-owner-fixture'))return res.sendStatus(401);req.staff={permissions:['security'],via:'account',user_id:'1'};next()}},sendAdmission:async(email,subject,body)=>{invites.set(email,new URL(body.match(/https:\/\/[^\s]+/)[0]))}});
 const app=express();app.use(express.json());app.use('/admissions',admissions.publicRouter);app.use('/staff',admissions.adminRouter);
 app.use('/api/public',createPublicAccountRouter(db,{academyClaimRouter:admissions.claimRouter}));
 const http=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject)});
 t.after(()=>new Promise(resolve=>http.close(resolve)));
 const base='http://127.0.0.1:'+http.address().port;
 async function call(path,status,{body,cookie,owner=false,full=false}={}){
  const headers={'content-type':'application/json',origin:base};if(cookie)headers.cookie=cookie;if(owner)headers['x-owner-fixture']='1';
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
  const raw=await r.text();assert.equal(r.status,status,path+': '+raw);
  const data=r.headers.get('content-type')?.includes('json')?JSON.parse(raw):null;
  return full?{data,cookie:r.headers.get('set-cookie')?.split(';')[0]}:data;
 }
 const email='fresh@example.test',pass='sample-only-passphrase';
 const application={full_name:'Test Applicant',email,motivation:'A local integration test application.',program_id:'1'};
 const {programs}=await call('/admissions/programs',200);
 assert.deepEqual(programs,[{id:'1',title:'Leadership',course_count:2}]);
 await call('/admissions/apply',400,{body:{...application,course_id:'1'}});
 await call('/admissions/apply',409,{body:{...application,program_id:'2'}});
 await call('/admissions/apply',202,{body:application});
 await call('/admissions/apply',202,{body:application});
 let list=(await call('/staff/applications',200,{owner:true})).applications;
 assert.equal(list.length,1);assert.equal(list[0].course_title,'Programme: Leadership');
 await call('/staff/applications/'+list[0].id+'/decision',200,{owner:true,body:{decision:'admit'}});
 const token=new URLSearchParams(invites.get(email).hash.slice(1)).get('token');
 await db.execute("UPDATE academy_courses SET status='archived' WHERE id=2");
 await call('/admissions/activate',409,{body:{token,password:pass}});
 const [[{enrollments}]]=await db.execute('SELECT COUNT(*) AS enrollments FROM academy_enrollments');assert.equal(Number(enrollments),0);
 await db.execute("UPDATE academy_courses SET status='published' WHERE id=2");
 await call('/admissions/activate',200,{body:{token,password:pass}});
 await call('/admissions/activate',400,{body:{token,password:pass}});
 const [initial]=await db.execute('SELECT course_id,status FROM academy_enrollments ORDER BY course_id');assert.deepEqual(initial.map(r=>[Number(r.course_id),r.status]),[[1,'active'],[2,'active']]);

 await db.execute("UPDATE academy_enrollments SET status='completed' WHERE course_id=1");
 await call('/admissions/apply',202,{body:{...application,program_id:undefined,course_id:'1'}});
 list=(await call('/staff/applications',200,{owner:true})).applications;
 await call('/staff/applications/'+list.find(a=>a.course_title==='First').id+'/decision',200,{owner:true,body:{decision:'admit'}});
 const next=new URLSearchParams(invites.get(email).hash.slice(1)).get('token');
 await call('/api/public/academy/admissions/claim',401,{body:{token:next}});
 const login=await call('/api/public/login',200,{body:{email,password:pass},full:true});
 assert.ok(login.cookie);
 await call('/api/public/academy/admissions/claim',200,{cookie:login.cookie,body:{token:next}});
 let [after]=await db.execute('SELECT status FROM academy_enrollments WHERE course_id=1');
 assert.equal(after[0].status,'completed');assert.equal(after.length,1);
 await call('/api/public/academy/admissions/claim',400,{cookie:login.cookie,body:{token:next}});
});
