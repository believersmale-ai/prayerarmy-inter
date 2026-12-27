import {Router} from 'express';
import {randomBytes,createHash,scrypt as scryptCb} from 'node:crypto';
import {promisify} from 'node:util';
import {academyMailLink,sendAcademyMail} from './academy-mail.js';
import {sameOrigin} from './node-auth.js';
import {check,route} from './node-common.js';
import {academyNumbersEnabled,allocateAcademyNumber} from './academy-numbers.js';
const scrypt=promisify(scryptCb),hash=t=>createHash('sha256').update(t).digest('hex');
const id=v=>/^[1-9][0-9]{0,18}$/.test(String(v||''))?String(v):null;
const enabled=()=>process.env.PAI_ACADEMY_ADMISSIONS_ENABLED==='true';
const programEnabled=()=>process.env.PAI_ACADEMY_PROGRAMS_ENABLED==='true'&&process.env.PAI_ACADEMY_PROGRAM_ADMISSIONS_ENABLED==='true';
async function inTransaction(db,run){
 const conn=await db.getConnection();
 try{await conn.beginTransaction();const result=await run(conn);await conn.commit();return result}
 catch(err){await conn.rollback().catch(()=>{});throw err}
 finally{conn.release()}
}
async function snapshotCourses(conn,application){
 if(application.course_id!==null&&application.course_id!==undefined){
  const [rows]=await conn.execute('SELECT id,status FROM academy_courses WHERE id=? FOR UPDATE',[application.course_id]);
  check(rows[0]?.status==='published',409,'This course is no longer available');
  return rows.map(c=>c.id);
 }
 check(programEnabled()&&application.program_id,409,'Programme admissions are unavailable');
 const [programs]=await conn.execute('SELECT status FROM academy_programs WHERE id=? FOR UPDATE',[application.program_id]);
 check(programs[0]?.status==='published',409,'This programme is no longer available');
 const [rows]=await conn.execute('SELECT c.id,c.status FROM academy_application_courses ac JOIN academy_courses c ON c.id=ac.course_id WHERE ac.application_id=? ORDER BY c.id FOR UPDATE',[application.application_id||application.id]);
 check(rows.length>0&&rows.every(c=>c.status==='published'),409,'A programme course is no longer available; contact the Academy');
 return rows.map(c=>c.id);
}
async function enrollmentClaim(conn,application,accountId,courses){
 const student_number=await allocateAcademyNumber(conn,'STU',accountId);
 for(const course of courses){
  const [prior]=await conn.execute('SELECT status FROM academy_enrollments WHERE course_id=? AND account_id=? FOR UPDATE',[course,accountId]);
  check(prior[0]?.status!=='withdrawn',409,'A previous withdrawal requires Academy review');
  if(!prior.length)await conn.execute("INSERT INTO academy_enrollments(course_id,account_id,status) VALUES (?,?,'active')",[course,accountId]);
 }
 await conn.execute('UPDATE academy_applications SET account_id=? WHERE id=?',[accountId,application.application_id]);
 await conn.execute('UPDATE academy_admission_invites SET used_at=UTC_TIMESTAMP() WHERE id=?',[application.invite_id]);
 return student_number;
}
export function createAcademyAdmissionsRouter({db,staff,sendAdmission=sendAcademyMail}){
 const publicRouter=Router(),adminRouter=Router(),claimRouter=Router();
 for(const router of [publicRouter,adminRouter,claimRouter])router.use((req,res,next)=>{res.set('Cache-Control','no-store');return enabled()?next():res.status(404).json({error:'Admissions unavailable'})});
 publicRouter.use((req,res,next)=>['GET','HEAD','OPTIONS'].includes(req.method)?next():sameOrigin(req,res,next));
 const buckets=new Map();
 publicRouter.get('/programs',route(async(req,res)=>{
  check(programEnabled(),404,'Programme admissions unavailable');
  const [rows]=await db.execute("SELECT p.id,p.title,COUNT(pc.course_id) AS course_count FROM academy_programs p JOIN academy_program_courses pc ON pc.program_id=p.id JOIN academy_courses c ON c.id=pc.course_id WHERE p.status='published' GROUP BY p.id,p.title HAVING COUNT(*)=SUM(c.status='published') ORDER BY p.title,p.id LIMIT 100");
  res.json({programs:rows.map(x=>({id:String(x.id),title:x.title,course_count:Number(x.course_count)}))});
 }));
 publicRouter.post('/apply',route(async(req,res)=>{
  const now=Date.now(),key=String(req.ip||'unknown'),hits=(buckets.get(key)||[]).filter(t=>now-t<3600000);
  if(hits.length>=6)return res.status(429).json({error:'Too many applications. Try again later.'});
  if(!buckets.has(key)&&buckets.size>=10000)for(const [k,v] of buckets)if(!v.some(t=>now-t<3600000))buckets.delete(k);
  if(!buckets.has(key)&&buckets.size>=10000)return res.status(429).json({error:'Please try again later.'});
  hits.push(now);buckets.set(key,hits);
  const course=id(req.body?.course_id),program=id(req.body?.program_id),name=String(req.body?.full_name||'').trim(),email=String(req.body?.email||'').trim().toLowerCase(),phone=String(req.body?.phone||'').trim(),motivation=String(req.body?.motivation||'').trim();
  check((course&&!Object.hasOwn(req.body,'program_id'))||(program&&!Object.hasOwn(req.body,'course_id')),400,'Choose one course or programme');
  check(name.length>=2&&name.length<=150&&email.length<=254&&/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)&&phone.length<=35&&motivation.length>=20&&motivation.length<=3000,400,'Please provide valid application details and at least 20 characters about your interest.');
  try{
   await inTransaction(db,async conn=>{
    if(course){
     const [rows]=await conn.execute("SELECT id FROM academy_courses WHERE id=? AND status='published' FOR UPDATE",[course]);
     check(rows.length,404,'Course unavailable');
     const [result]=await conn.execute('INSERT INTO academy_applications(course_id,full_name,email,phone,motivation) VALUES (?,?,?,?,?)',[course,name,email,phone||null,motivation]);
     await allocateAcademyNumber(conn,'APP',result.insertId);
     return;
    }
    check(programEnabled(),404,'Programme admissions unavailable');
    const [programs]=await conn.execute("SELECT id FROM academy_programs WHERE id=? AND status='published' FOR UPDATE",[program]);
    check(programs.length,404,'Programme unavailable');
    const [rows]=await conn.execute('SELECT c.id,c.status,pc.position FROM academy_program_courses pc JOIN academy_courses c ON c.id=pc.course_id WHERE pc.program_id=? ORDER BY c.id LIMIT 101 FOR UPDATE',[program]);
    check(rows.length>0&&rows.length<=100&&rows.every(c=>c.status==='published'),409,'This programme is not accepting applications');
    const [result]=await conn.execute('INSERT INTO academy_applications(program_id,full_name,email,phone,motivation) VALUES (?,?,?,?,?)',[program,name,email,phone||null,motivation]);
    await allocateAcademyNumber(conn,'APP',result.insertId);
    for(const c of rows)await conn.execute('INSERT INTO academy_application_courses(application_id,course_id,position) VALUES (?,?,?)',[result.insertId,c.id,c.position]);
   });
  }catch(err){if(err.code!=='ER_DUP_ENTRY')throw err}
  res.status(202).json({message:'Your application is on record. The Academy will contact you by email after review.'});
 }));
 async function lockInvitation(conn,token){
  const [rows]=await conn.execute("SELECT i.id AS invite_id,i.application_id,a.course_id,"+(programEnabled()?"a.program_id,":"")+"a.email,a.full_name,a.status FROM academy_admission_invites i JOIN academy_applications a ON a.id=i.application_id WHERE i.token_hash=? AND i.used_at IS NULL AND i.expires_at>UTC_TIMESTAMP() FOR UPDATE",[hash(token)]);
  check(rows[0]?.status==='admitted',400,'Invitation invalid or expired');
  return rows[0];
 }
 publicRouter.post('/activate',route(async(req,res)=>{
  const token=String(req.body?.token||''),password=req.body?.password;
  check(/^[0-9a-f]{64}$/.test(token)&&typeof password==='string'&&password.length>=12&&password.length<=128,400,'Invalid invitation or password (minimum 12 characters)');
  const issued=await inTransaction(db,async conn=>{
   const a=await lockInvitation(conn,token);
   const [existing]=await conn.execute('SELECT id FROM public_accounts WHERE email=? FOR UPDATE',[a.email]);
   check(!existing.length,409,'This email already has an account. Use the existing-account option.');
   const courses=await snapshotCourses(conn,a);
   const salt=randomBytes(16).toString('hex'),encoded='scrypt:'+salt+':'+(await scrypt(password,salt,64)).toString('hex');
   const [account]=await conn.execute("INSERT INTO public_accounts(email,password_hash,display_name,status,email_verified_at) VALUES (?,?,?,'active',UTC_TIMESTAMP())",[a.email,encoded,a.full_name]);
   await conn.execute("INSERT INTO public_account_roles(account_id,role) VALUES (?,'student')",[account.insertId]);
   return enrollmentClaim(conn,a,account.insertId,courses);
  });
  res.json({message:'Account activated. You can now sign in.',login:'/academy/login/student',...(issued?{student_number:issued}:{})});
 }));
 claimRouter.post('/claim',sameOrigin,route(async(req,res)=>{
  const token=String(req.body?.token||'');
  check(req.publicAccount?.id&&/^[0-9a-f]{64}$/.test(token),400,'Sign in with the account that received the invitation');
  const issued=await inTransaction(db,async conn=>{
   const a=await lockInvitation(conn,token);
   const [accounts]=await conn.execute("SELECT id FROM public_accounts WHERE id=? AND email=? AND status='active' AND email_verified_at IS NOT NULL FOR UPDATE",[req.publicAccount.id,a.email]);
   check(accounts.length,403,'Sign in with the verified account that received the invitation');
   const [roles]=await conn.execute("SELECT role FROM public_account_roles WHERE account_id=? AND role IN ('member','student') FOR UPDATE",[accounts[0].id]);
   check(roles.length,403,'The existing account must be an approved student or member');
   return enrollmentClaim(conn,a,accounts[0].id,await snapshotCourses(conn,a));
  });
  res.json({message:'Your admission is confirmed. Open your student portal.',login:'/academy/learn',...(issued?{student_number:issued}:{})});
 }));
 adminRouter.use(staff.authorize);
 adminRouter.use((req,res,next)=>req.staff?.permissions?.includes('security')&&req.staff?.via==='account'&&req.staff?.user_id?next():res.status(403).json({error:'Personal administrator account required'}));
 adminRouter.use((req,res,next)=>['GET','HEAD','OPTIONS'].includes(req.method)?next():sameOrigin(req,res,next));
 const targetColumns=()=>programEnabled()?"a.program_id,CASE WHEN a.program_id IS NULL THEN c.title ELSE CONCAT('Programme: ',p.title) END AS course_title":"c.title AS course_title";
 const targetJoin=()=>programEnabled()?" LEFT JOIN academy_courses c ON c.id=a.course_id LEFT JOIN academy_programs p ON p.id=a.program_id":" JOIN academy_courses c ON c.id=a.course_id";
 const referenceColumns=()=>academyNumbersEnabled()?',ar.reference AS application_reference':'';
 const referenceJoin=()=>academyNumbersEnabled()?' LEFT JOIN academy_application_references ar ON ar.application_id=a.id':'';
 adminRouter.get('/applications',route(async(req,res)=>{
  const [rows]=await db.execute("SELECT a.id,a.full_name,a.email,a.phone,a.motivation,a.status,a.created_at,"+targetColumns()+referenceColumns()+" FROM academy_applications a"+targetJoin()+referenceJoin()+" ORDER BY a.created_at DESC LIMIT 150");
  res.json({applications:rows.map(x=>({...x,id:String(x.id)}))});
 }));
 adminRouter.post('/applications/:id/decision',async(req,res)=>{
  const applicationId=id(req.params.id),decision=String(req.body?.decision||'');if(!applicationId||!['admit','reject'].includes(decision))return res.status(400).json({error:'Invalid decision'});
  try{
   const [rows]=await db.execute("SELECT a.id,a.email,a.full_name,a.status,a.course_id,"+targetColumns()+referenceColumns()+" FROM academy_applications a"+targetJoin()+referenceJoin()+" WHERE a.id=?",[applicationId]);
   if(!rows.length)return res.status(404).json({error:'Application not found'});const a=rows[0];if(a.status!=='pending')return res.status(409).json({error:'Application already reviewed'});
   if(decision==='reject'){const [changed]=await db.execute("UPDATE academy_applications SET status='rejected',reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=? AND status='pending'",[String(req.staff.user_id),applicationId]);if(!changed.affectedRows)return res.status(409).json({error:'Already reviewed'});return res.json({status:'rejected'})}
   const [accounts]=await db.execute("SELECT u.id,u.status,u.email_verified_at,EXISTS(SELECT 1 FROM public_account_roles r WHERE r.account_id=u.id AND r.role IN ('member','student')) AS eligible FROM public_accounts u WHERE u.email=? LIMIT 1",[a.email]);
   if(accounts.length&&(!accounts[0].email_verified_at||accounts[0].status!=='active'||!Number(accounts[0].eligible)))return res.status(409).json({error:'An existing account needs verification or staff review. Its login and roles were not changed.'});
   const token=randomBytes(32).toString('hex'),link=academyMailLink('/academy/activate',{token,...(accounts.length?{mode:'existing'}:{})});
   const connection=await db.getConnection();try{await connection.beginTransaction();const [changed]=await connection.execute("UPDATE academy_applications SET status='admitted',reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=? AND status='pending'",[String(req.staff.user_id),applicationId]);if(!changed.affectedRows){await connection.rollback();return res.status(409).json({error:'Already reviewed'})}
    await snapshotCourses(connection,a);
    await connection.execute("INSERT INTO academy_admission_invites(application_id,token_hash,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 72 HOUR))",[applicationId,hash(token)]);
    const next=accounts.length?'Sign in with your existing Academy or member account and accept your place':'Set your own secure password and activate your student account';
    await sendAdmission(a.email,'Prayer Army Academy — Admission offer',`Congratulations ${a.full_name}. You have been admitted to ${a.course_title}.${a.application_reference?`\nApplication reference: ${a.application_reference}`:'' }\n\n${next} within 72 hours:\n${link.href}\n\nPrayer Army International Academy will never ask you to email your password. Do not forward this link. If you did not apply, ignore this email.`);
    await connection.commit();res.json({status:'admitted',message:'Admission email sent with instructions for the applicant.'});
   }catch(err){await connection.rollback();throw err}finally{connection.release()}
  }catch(err){if(err.status&&err.status<500)return res.status(err.status).json({error:err.message});console.error('Academy admission email or decision failed:',{code:/^[A-Z0-9_]+$/.test(err.code||'')?err.code:'UNAVAILABLE'});res.status(503).json({error:'Could not complete admission and email delivery'})}
 });
 return {publicRouter,adminRouter,claimRouter};
}
