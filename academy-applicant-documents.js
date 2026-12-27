// Review-only module: not mounted in server.js. Never enable until applicant verification,
// scanning, retention, authorization and operational approvals are all independently verified.
import {Router} from 'express';
import multer from 'multer';
import {createHash} from 'node:crypto';
import {fileTypeFromBuffer} from 'file-type';
import {check,route} from './node-common.js';
import {sameOrigin} from './node-auth.js';
import {intakeDocKind,structuredIntakeEnabled} from './academy-intake-policy.js';
export const maxDocumentBytes=4*1024*1024;
const maxDocuments=3,maxTotalBytes=3*maxDocumentBytes;
const allowed=new Map([['application/pdf','pdf'],['image/jpeg','jpg'],['image/png','png']]);
const id=v=>{const s=String(v??'');check(/^[1-9][0-9]{0,18}$/.test(s),400,'Invalid identifier');return s};
export function documentPolicyReady(policy){
 return process.env.PAI_ACADEMY_APPLICANT_DOCS_ENABLED==='true'&&structuredIntakeEnabled()&&policy?.approved===true&&policy?.retentionWorkerReady===true&&Number.isInteger(policy.retentionDays)&&policy.retentionDays>=1&&policy.retentionDays<=365&&typeof policy.scannerVersion==='string'&&/^[a-zA-Z0-9_.-]{1,80}$/.test(policy.scannerVersion);
}
export async function validateAndScanDocument(bytes,scan,policy){
 check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=maxDocumentBytes,400,'Choose one supported file up to 4 MB');
 const detected=await fileTypeFromBuffer(bytes).catch(()=>null);
 check(detected&&allowed.has(detected.mime),400,'Use a valid PDF, JPEG or PNG document');
 if(detected.mime==='application/pdf')check(/^%PDF-(?:1\.[0-7]|2\.0)(?:\r?\n|\r)/.test(bytes.subarray(0,12).toString('latin1'))&&/%%EOF[\r\n \t]*$/.test(bytes.subarray(-64).toString('latin1')),400,'Invalid PDF');
 check(documentPolicyReady(policy)&&typeof scan==='function',503,'Document scanning is unavailable');
 // Scanner receives only bytes and detected type, never an applicant name or submitted filename.
 const digest=createHash('sha256').update(bytes).digest();
 const result=await scan(bytes,detected.mime).catch(()=>null);
 check(result?.verdict==='clean'&&result.version===policy.scannerVersion&&createHash('sha256').update(bytes).digest().equals(digest),422,'The document could not be accepted after scanning');
 return {mime:detected.mime,digest,version:result.version};
}
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:maxDocumentBytes,files:1,fields:0,parts:2,fieldNameSize:32}}).single('file');
const receive=(req,res,next)=>upload(req,res,error=>error?res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({error:'Upload one supported file up to 4 MB.'}):next());
export function createAcademyApplicantDocumentRouter({db,authorizeApplicant,scan,policy}){
 if(typeof authorizeApplicant!=='function')throw Error('Verified applicant authorization is mandatory');
 const router=Router();
 router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');return documentPolicyReady(policy)&&typeof scan==='function'?next():res.status(503).json({error:'Document submission is unavailable'})});
 router.use(authorizeApplicant); // must validate independent scoped applicant session before reading body
 router.use(route(async(req,_res,next)=>{check(req.academyApplicant?.verified===true&&req.academyApplicant.applicationId,401,'Verify application ownership first');next()}));
 router.post('/:kind',sameOrigin,route(async(req,_res,next)=>{check(intakeDocKind(req.params.kind),400,'Invalid document category');next()}),receive,route(async(req,res)=>{
  const appId=id(req.academyApplicant.applicationId),bytes=req.file?.buffer;
  const validated=await validateAndScanDocument(bytes,scan,policy);
  const conn=await db.getConnection();
  try{
   await conn.beginTransaction();
   const [apps]=await conn.execute('SELECT status FROM academy_applications WHERE id=? FOR UPDATE',[appId]);check(apps[0]?.status==='pending',409,'Application is no longer accepting documents');
   const [[total]]=await conn.execute('SELECT COUNT(*) AS n,COALESCE(SUM(byte_size),0) AS bytes FROM academy_application_documents WHERE application_id=?',[appId]);
   check(Number(total.n)<maxDocuments&&Number(total.bytes)+bytes.length<=maxTotalBytes,409,'Document storage limit reached');
   const [duplicate]=await conn.execute('SELECT id FROM academy_application_documents WHERE application_id=? AND sha256=?',[appId,validated.digest]);check(!duplicate.length,409,'Document already submitted');
   const [created]=await conn.execute('INSERT INTO academy_application_documents(application_id,document_kind,validated_mime,byte_size,sha256,content,scanner_version,expires_at) VALUES (?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? DAY))',[appId,req.params.kind,validated.mime,bytes.length,validated.digest,bytes,validated.version,policy.retentionDays]);
   await conn.commit();res.status(201).json({id:String(created.insertId),status:'submitted'});
  }catch(error){await conn.rollback();throw error}finally{conn.release()}
 }));
 return router;
}
export function mountAcademyStaffApplicantDocuments(router,{db,policy}){
 const guard=route(async(req,res,next)=>{
  check(documentPolicyReady(policy),404,'Documents unavailable');
  check(req.staff?.via==='account'&&req.staff.user_id&&req.staff.permissions?.includes('security'),403,'Named admissions administrator required');
  res.set('Cache-Control','private, no-store');next();
 });
 router.get('/applications/:applicationId/documents',guard,route(async(req,res)=>{
  const appId=id(req.params.applicationId);
  const [rows]=await db.execute('SELECT id,document_kind,validated_mime,byte_size,created_at FROM academy_application_documents WHERE application_id=? AND scanner_version=? AND expires_at>UTC_TIMESTAMP() ORDER BY id',[appId,policy.scannerVersion]);
  res.json({documents:rows.map(x=>({...x,id:String(x.id)}))});
 }));
 router.get('/applications/:applicationId/documents/:documentId/download',guard,route(async(req,res)=>{
  const appId=id(req.params.applicationId),docId=id(req.params.documentId);
  const conn=await db.getConnection();
  let row;
  try{
   await conn.beginTransaction();
   const [rows]=await conn.execute('SELECT validated_mime,byte_size,sha256,content FROM academy_application_documents WHERE application_id=? AND id=? AND scanner_version=? AND expires_at>UTC_TIMESTAMP() FOR UPDATE',[appId,docId,policy.scannerVersion]);
   row=rows[0];check(row&&Buffer.isBuffer(row.content)&&row.content.length===Number(row.byte_size)&&allowed.has(row.validated_mime)&&createHash('sha256').update(row.content).digest().equals(row.sha256),404,'Document unavailable');
   await conn.execute("INSERT INTO academy_application_document_audit(application_id,document_id,actor_staff_id,action) VALUES (?,?,?,'download')",[appId,docId,String(req.staff.user_id)]);
   await conn.commit();
  }catch(error){await conn.rollback();throw error}finally{conn.release()}
  res.set({'Content-Type':row.validated_mime,'Content-Disposition':'attachment; filename="application-document-'+docId+'.'+allowed.get(row.validated_mime)+'"','Content-Security-Policy':"sandbox; default-src 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'}).end(row.content);
 }));
}
