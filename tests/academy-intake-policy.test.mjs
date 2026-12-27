import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateIntakeAnswers,validateIntakeRequirements,missingIntakeRequirements} from '../academy-intake-policy.js';
import {documentPolicyReady,validateAndScanDocument,createAcademyApplicantDocumentRouter,mountAcademyStaffApplicantDocuments} from '../academy-applicant-documents.js';
test('bounded configurable requirements reject extra private fields',()=>{
 assert.throws(()=>validateIntakeRequirements([{key:'home_address',required:true}]));
 assert.throws(()=>validateIntakeRequirements([{key:'education_level',required:true},{key:'education_level',required:false}]));
 assert.throws(()=>validateIntakeAnswers({education_level:'secondary',national_id:'private'}));
 assert.throws(()=>validateIntakeAnswers({relevant_training:'x'.repeat(301)}));
 assert.deepEqual(validateIntakeAnswers({}),{education_level:null,relevant_training:null});
 assert.deepEqual(missingIntakeRequirements([{key:'supporting_document',required:true},{key:'education_level',required:true}],{education_level:'secondary'},{cleanDocuments:0}),['supporting_document']);
 assert.deepEqual(missingIntakeRequirements([{key:'supporting_document',required:true}],{},{cleanDocuments:1}),[]);
});
test('document gates fail closed; scanner must be approved and version-current',async t=>{
 const keys=['PAI_ACADEMY_APPLICANT_DOCS_ENABLED','PAI_ACADEMY_STRUCTURED_INTAKE_ENABLED'],old=keys.map(k=>process.env[k]);t.after(()=>keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]));
 for(const k of keys)delete process.env[k];
 const policy={approved:true,retentionWorkerReady:true,retentionDays:30,scannerVersion:'fixture-v1'};
 assert.equal(documentPolicyReady(policy),false);
 assert.throws(()=>createAcademyApplicantDocumentRouter({db:{},scan:async()=>{},policy}));
 for(const k of keys)process.env[k]='true';
 assert.equal(documentPolicyReady(policy),true);assert.equal(documentPolicyReady({...policy,retentionWorkerReady:false}),false);
 const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
 await assert.rejects(validateAndScanDocument(Buffer.from('not a document'),async()=>({verdict:'clean',version:'fixture-v1'}),policy));
 await assert.rejects(validateAndScanDocument(pdf,async()=>({verdict:'infected',version:'fixture-v1'}),policy));
 await assert.rejects(validateAndScanDocument(pdf,async()=>({verdict:'clean',version:'old'}),policy));
 const clean=await validateAndScanDocument(pdf,async()=>({verdict:'clean',version:'fixture-v1'}),policy);assert.equal(clean.mime,'application/pdf');assert.equal(clean.digest.length,32);
});

test('upload is verified-scope-only, requires scanner, and never trusts uploaded filename or caller application ID',async t=>{
 const express=(await import('express')).default;
 const keys=['PAI_ACADEMY_APPLICANT_DOCS_ENABLED','PAI_ACADEMY_STRUCTURED_INTAKE_ENABLED','NODE_ENV'],old=keys.map(k=>process.env[k]);t.after(()=>keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]));
 process.env.PAI_ACADEMY_APPLICANT_DOCS_ENABLED='true';process.env.PAI_ACADEMY_STRUCTURED_INTAKE_ENABLED='true';process.env.NODE_ENV='test';
 const policy={approved:true,retentionWorkerReady:true,retentionDays:30,scannerVersion:'fixture-v1'};
 let stored=null,scans=0,authorized=0;
 const conn={beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{},execute:async(sql,params)=>{
  if(sql.startsWith('SELECT status')){assert.deepEqual(params,['17']);return [[{status:'pending'}]]}
  if(sql.startsWith('SELECT COUNT'))return [[{n:0,bytes:0}]];
  if(sql.startsWith('SELECT id'))return [[]];
  if(sql.startsWith('INSERT')){stored=params;return [{insertId:1}]}
  throw Error('Unexpected SQL')
 }};
 const db={getConnection:async()=>conn},auth=(req,res,next)=>{authorized++;if(req.get('x-fixture-session')==='verified')req.academyApplicant={verified:true,applicationId:'17'};next()};
 const app=express();
 app.use('/disabled',createAcademyApplicantDocumentRouter({db,authorizeApplicant:auth,scan:null,policy}));
 app.use('/documents',createAcademyApplicantDocumentRouter({db,authorizeApplicant:auth,scan:async()=>{scans++;return{verdict:'clean',version:'fixture-v1'}},policy}));
 app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.status?err.message:'Error'}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
 const send=async(path,verified=false,spoof=false)=>{const form=new FormData();form.append('file',new Blob([pdf],{type:'application/pdf'}),'Sensitive Original Name.pdf');if(spoof)form.append('application_id','999');return fetch(origin+path,{method:'POST',headers:{origin,...(verified?{'x-fixture-session':'verified'}:{})},body:form})};
 assert.equal((await send('/disabled/education_evidence',true)).status,503);assert.equal(authorized,0);
 assert.equal((await send('/documents/education_evidence')).status,401);assert.equal(scans,0);
 assert.equal((await send('/documents/education_evidence',true,true)).status,400);assert.equal(scans,0);
 const successful=await send('/documents/education_evidence',true);const actual=await successful.text();assert.equal(successful.status,201,actual);
 assert.equal(stored[0],'17');assert.equal(stored[1],'education_evidence');assert.equal(stored[2],'application/pdf');assert.ok(!stored.includes('Sensitive Original Name.pdf'));assert.equal(scans,1);
});
test('staff document attachment requires named security role, exact app and file scope, and committed audit',async t=>{
 const express=(await import('express')).default,{createHash}=await import('node:crypto');
 const keys=['PAI_ACADEMY_APPLICANT_DOCS_ENABLED','PAI_ACADEMY_STRUCTURED_INTAKE_ENABLED'],old=keys.map(k=>process.env[k]);t.after(()=>keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]));
 for(const k of keys)process.env[k]='true';
 const policy={approved:true,retentionWorkerReady:true,retentionDays:30,scannerVersion:'fixture-v1'},bytes=Buffer.from('Synthetic fixture');
 let audited=false,committed=false;
 const conn={beginTransaction:async()=>{},commit:async()=>{committed=true},rollback:async()=>{},release:()=>{},execute:async(sql,params)=>{
  if(sql.startsWith('SELECT'))return params[0]==='17'&&params[1]==='9'?[[{validated_mime:'application/pdf',byte_size:bytes.length,sha256:createHash('sha256').update(bytes).digest(),content:bytes}]]:[[]];
  if(sql.startsWith('INSERT')){assert.deepEqual(params,['17','9','3']);audited=true;return [{}]}
  throw Error('Unexpected SQL');
 }};
 const app=express(),router=express.Router();router.use((req,_res,next)=>{if(req.get('x-fixture-staff')==='security')req.staff={via:'account',user_id:'3',permissions:['security']};else if(req.get('x-fixture-staff')==='shared')req.staff={via:'passkey',user_id:'3',permissions:['security']};next()});
 mountAcademyStaffApplicantDocuments(router,{db:{getConnection:async()=>conn},policy});app.use('/staff',router);
 app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.status?err.message:'Error'}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(appId,staff)=>fetch(base+'/staff/applications/'+appId+'/documents/9/download',{headers:{'x-fixture-staff':staff}});
 assert.equal((await call('17','shared')).status,403);assert.equal((await call('99','security')).status,404);assert.equal(audited,false);
 const result=await call('17','security');assert.equal(result.status,200);assert.equal(result.headers.get('content-disposition'),'attachment; filename="application-document-9.pdf"');assert.equal(await result.text(),bytes.toString());assert.ok(audited&&committed);
});
