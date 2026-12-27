import {Router} from 'express';
import {check,route} from './node-common.js';
import {resultReleaseEnabled,resultDocument} from './academy-result-document.js';
const id=v=>{const s=String(v??'');check(/^[1-9][0-9]{0,18}$/.test(s),400,'Invalid ID');return s};
const cents=value=>Math.round(Number(value)*100);
const grade=(earned,possible,threshold)=>{
 const e=cents(earned),p=cents(possible);
 return {percentage:p>0?Math.round(e*10000/p)/100:0,passed:p>0&&e*10000>=p*cents(threshold)};
};
const enabled=(req,res,next)=>process.env.PAI_ACADEMY_EXAMS_ENABLED==='true'?next():res.status(404).json({error:'Assessments are unavailable'});
export function createAcademyExamRouter(db){
 const router=Router();router.use(enabled);
 const enrolled=async(conn,courseId,accountId,lock=false)=>{
  const [rows]=await conn.execute("SELECT 1 FROM academy_enrollments e JOIN academy_courses c ON c.id=e.course_id WHERE e.course_id=? AND e.account_id=? AND e.status IN ('active','completed') AND c.status='published' LIMIT 1"+(lock?' FOR UPDATE':''),[courseId,accountId]);
  check(rows.length===1,403,'Enrollment required');
 };
 router.get('/courses/:id/assessments',route(async(req,res)=>{
  const courseId=id(req.params.id);await enrolled(db,courseId,req.publicAccount.id);
  const [rows]=await db.execute("SELECT id,title,kind,opens_at,closes_at,duration_minutes,max_attempts,passing_percent FROM academy_assessments WHERE course_id=? AND status='active' AND opens_at<=UTC_TIMESTAMP() AND closes_at>UTC_TIMESTAMP() ORDER BY id",[courseId]);
  res.json({assessments:rows});
 }));
 router.post('/assessments/:id/start',route(async(req,res)=>{
  const assessmentId=id(req.params.id),accountId=req.publicAccount.id,conn=await db.getConnection();
  try{
   await conn.beginTransaction();
   const [a]=await conn.execute("SELECT id,course_id,max_attempts,duration_minutes,kind FROM academy_assessments WHERE id=? AND status='active' AND opens_at<=UTC_TIMESTAMP() AND closes_at>UTC_TIMESTAMP() FOR UPDATE",[assessmentId]);
   check(a.length===1,404,'Assessment is not open');await enrolled(conn,a[0].course_id,accountId,true);
   const [prior]=await conn.execute("SELECT id,attempt_number,status,deadline_at FROM academy_attempts WHERE assessment_id=? AND account_id=? ORDER BY attempt_number DESC FOR UPDATE",[assessmentId,accountId]);
   const [live]=await conn.execute("SELECT id FROM academy_attempts WHERE assessment_id=? AND account_id=? AND status='in_progress' AND deadline_at>UTC_TIMESTAMP() ORDER BY attempt_number DESC LIMIT 1",[assessmentId,accountId]);
   const current=prior.find(x=>live.some(y=>String(y.id)===String(x.id)));
   if(current){await conn.commit();return res.json({attempt_id:String(current.id),resumed:true})}
   await conn.execute("UPDATE academy_attempts SET status='expired' WHERE assessment_id=? AND account_id=? AND status='in_progress' AND deadline_at<=UTC_TIMESTAMP()",[assessmentId,accountId]);
   check(prior.length<Number(a[0].max_attempts),409,'Attempt limit reached');
   const number=prior.length+1;
   const [result]=await conn.execute("INSERT INTO academy_attempts(assessment_id,account_id,attempt_number,started_at,deadline_at,status) VALUES (?,?,?,UTC_TIMESTAMP(),LEAST(DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? MINUTE),(SELECT closes_at FROM academy_assessments WHERE id=?)),'in_progress')",[assessmentId,accountId,number,a[0].duration_minutes,assessmentId]);
   await conn.commit();res.status(201).json({attempt_id:String(result.insertId),resumed:false});
  }catch(error){await conn.rollback();throw error}finally{conn.release()}
 }));
 // Expire only the signed-in student's overdue attempts; no background job needed.
 router.get('/my-attempts',route(async(req,res)=>{
  const [rows]=await db.execute("SELECT t.id,t.assessment_id,t.attempt_number,CASE WHEN t.status='in_progress' AND t.deadline_at<=UTC_TIMESTAMP() THEN 'expired' ELSE t.status END AS status,t.started_at,t.deadline_at,t.submitted_at,t.earned_points,t.possible_points,a.title,a.passing_percent,a.result_policy FROM academy_attempts t JOIN academy_assessments a ON a.id=t.assessment_id JOIN academy_courses c ON c.id=a.course_id JOIN academy_enrollments e ON e.course_id=c.id AND e.account_id=t.account_id WHERE t.account_id=? AND e.status IN ('active','completed') AND c.status='published' ORDER BY t.id DESC LIMIT 100",[req.publicAccount.id]);
  res.json({result_print_enabled:resultReleaseEnabled(),attempts:rows.map(x=>({id:String(x.id),assessment_id:String(x.assessment_id),title:x.title,attempt_number:x.attempt_number,status:x.status,started_at:x.started_at,deadline_at:x.deadline_at,submitted_at:x.submitted_at,earned_points:x.status==='graded'&&x.result_policy==='immediate'?x.earned_points:null,possible_points:x.status==='graded'&&x.result_policy==='immediate'?x.possible_points:null,percentage:x.status==='graded'&&x.result_policy==='immediate'&&Number(x.possible_points)>0?grade(x.earned_points,x.possible_points,x.passing_percent).percentage:null,passed:x.status==='graded'&&x.result_policy==='immediate'&&Number(x.possible_points)>0?grade(x.earned_points,x.possible_points,x.passing_percent).passed:null}))});
 }));
 router.get('/attempts/:id/result',route(async(req,res)=>{
  check(resultReleaseEnabled(),404,'Result downloads are unavailable');
  const attemptId=id(req.params.id);
  const [rows]=await db.execute("SELECT t.attempt_number,t.earned_points,t.possible_points,DATE_FORMAT(t.submitted_at,'%Y-%m-%d %H:%i') AS submitted_at,a.title,a.passing_percent,c.title AS course_title,u.display_name,DATE_FORMAT(r.released_at,'%Y-%m-%d %H:%i') AS released_at FROM academy_attempts t JOIN academy_assessments a ON a.id=t.assessment_id JOIN academy_courses c ON c.id=a.course_id JOIN academy_enrollments e ON e.course_id=c.id AND e.account_id=t.account_id JOIN public_accounts u ON u.id=t.account_id LEFT JOIN academy_result_releases r ON r.assessment_id=a.id WHERE t.id=? AND t.account_id=? AND t.status='graded' AND t.possible_points>0 AND a.result_policy='immediate' AND e.status IN ('active','completed') AND c.status='published' AND u.status='active' LIMIT 1",[attemptId,req.publicAccount.id]);
  check(rows.length===1,404,'Released result unavailable');
  const x=rows[0],document=resultDocument(x,grade(x.earned_points,x.possible_points,x.passing_percent));
  res.set('Cache-Control','no-store, private').set('Referrer-Policy','no-referrer').set('X-Robots-Tag','noindex, nofollow').set('X-Content-Type-Options','nosniff').set('Content-Security-Policy',"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+document.nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'").type('html').send(document.html);
 }));
 router.get('/attempts/:id',route(async(req,res)=>{
  const attemptId=id(req.params.id);
  const [rows]=await db.execute("SELECT t.id,t.status,t.deadline_at,t.submitted_at,a.title,a.id AS assessment_id,a.course_id FROM academy_attempts t JOIN academy_assessments a ON a.id=t.assessment_id WHERE t.id=? AND t.account_id=?",[attemptId,req.publicAccount.id]);
  check(rows.length===1,404,'Attempt not found');
  const attempt=rows[0];
  await enrolled(db,attempt.course_id,req.publicAccount.id);
  check(attempt.status==='in_progress',409,'Attempt already submitted');
  const [live]=await db.execute("SELECT 1 FROM academy_attempts WHERE id=? AND deadline_at>UTC_TIMESTAMP()",[attemptId]);check(live.length===1,409,'Time expired');
  const [questions]=await db.execute("SELECT id,question_text,question_type,points,position FROM academy_questions WHERE assessment_id=? ORDER BY position,id",[attempt.assessment_id]);
  for(const q of questions){const [opts]=await db.execute('SELECT id,option_text,position FROM academy_options WHERE question_id=? ORDER BY position,id',[q.id]);q.options=opts.map(o=>({id:String(o.id),text:o.option_text})) ;q.id=String(q.id)}
  res.json({attempt:{id:String(attempt.id),title:attempt.title,deadline_at:attempt.deadline_at},questions,server_time:new Date().toISOString()});
 }));
 router.post('/attempts/:id/submit',route(async(req,res)=>{
  const attemptId=id(req.params.id),answers=req.body?.answers;
  check(answers&&typeof answers==='object'&&!Array.isArray(answers)&&Object.keys(answers).length<=300,400,'Invalid answers');
  const conn=await db.getConnection();
  try{
   await conn.beginTransaction();
   const [rows]=await conn.execute("SELECT t.*,a.result_policy,a.passing_percent,a.course_id FROM academy_attempts t JOIN academy_assessments a ON a.id=t.assessment_id WHERE t.id=? AND t.account_id=? FOR UPDATE",[attemptId,req.publicAccount.id]);
   check(rows.length===1,404,'Attempt not found');
   const attempt=rows[0];
   await enrolled(conn,attempt.course_id,req.publicAccount.id,true);
   if(attempt.status==='graded'){
    await conn.commit();
    const earned=Number(attempt.earned_points),possible=Number(attempt.possible_points);
    return res.json(attempt.result_policy==='immediate'?{submitted:true,earned_points:earned,possible_points:possible,...grade(earned,possible,attempt.passing_percent)}:{submitted:true,result_pending:true});
   }
   check(attempt.status==='in_progress',409,'Attempt already submitted');
   const [live]=await conn.execute("SELECT 1 FROM academy_attempts WHERE id=? AND deadline_at>UTC_TIMESTAMP()",[attemptId]);check(live.length===1,409,'Assessment time has expired');
   const [questions]=await conn.execute('SELECT id,question_type,points FROM academy_questions WHERE assessment_id=?',[attempt.assessment_id]);
   const knownQuestions=new Set(questions.map(q=>String(q.id)));
   check(Object.keys(answers).every(key=>knownQuestions.has(key)),400,'Unknown question in submitted answers');
   check(questions.length>0,409,'Assessment has no questions');
   let earnedCents=0,possibleCents=0;
   for(const q of questions){
    check(q.question_type!=='essay',409,'Essay grading is not available');
    const [options]=await conn.execute('SELECT id,is_correct FROM academy_options WHERE question_id=?',[q.id]);
    const allowed=new Set(options.map(o=>String(o.id)));
    const correct=options.filter(o=>o.is_correct).map(o=>String(o.id)).sort();
    const raw=answers[String(q.id)]??[];
    check(Array.isArray(raw)&&raw.length<=options.length&&raw.every(v=>typeof v==='string'&&allowed.has(v))&&new Set(raw).size===raw.length,400,'Invalid answer selection');
    check(q.question_type!=='single_choice'||raw.length<=1,400,'Select only one answer');
    check(correct.length>0,409,'Assessment contains an unconfigured question');
    const award=raw.slice().sort().join(',')===correct.join(',')?Number(q.points):0;
    earnedCents+=cents(award);possibleCents+=cents(q.points);
    await conn.execute('INSERT INTO academy_answers(attempt_id,question_id,answer_json,points_awarded,graded_at) VALUES (?,?,?,?,UTC_TIMESTAMP())',[attemptId,q.id,JSON.stringify(raw),award]);
   }
   const earned=earnedCents/100,possible=possibleCents/100;
   await conn.execute("UPDATE academy_attempts SET status='graded',submitted_at=UTC_TIMESTAMP(),earned_points=?,possible_points=?,graded_at=UTC_TIMESTAMP() WHERE id=?",[earned,possible,attemptId]);
   await conn.commit();
   res.json(attempt.result_policy==='immediate'?{submitted:true,earned_points:earned,possible_points:possible,...grade(earned,possible,attempt.passing_percent)}:{submitted:true,result_pending:true});
  }catch(error){await conn.rollback();throw error}finally{conn.release()}
 }));
 return router;
}
