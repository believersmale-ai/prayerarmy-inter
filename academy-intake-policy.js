const fields=new Set(['education_level','relevant_training','supporting_document']);
const options=new Set(['none','basic','secondary','tertiary','other','prefer_not']);
const docKinds=new Set(['education_evidence','training_evidence','other_requested']);
export const structuredIntakeEnabled=()=>process.env.PAI_ACADEMY_STRUCTURED_INTAKE_ENABLED==='true';
export const intakeDocKind=value=>typeof value==='string'&&docKinds.has(value);
export function validateIntakeRequirements(value){
 if(!Array.isArray(value)||value.length>3)throw Error('Invalid intake requirements');
 const seen=new Set();return value.map(row=>{
  if(!row||!fields.has(row.key)||seen.has(row.key)||typeof row.required!=='boolean'||Object.keys(row).some(k=>!['key','required'].includes(k)))throw Error('Invalid intake requirement');
  seen.add(row.key);return {key:row.key,required:row.required};
 });
}
export function validateIntakeAnswers(answers){
 if(!answers||typeof answers!=='object'||Array.isArray(answers)||Object.keys(answers).some(k=>!['education_level','relevant_training'].includes(k)))throw Error('Invalid intake answers');
 const education=answers.education_level??null,training=answers.relevant_training??null;
 if(education!==null&&!options.has(education))throw Error('Invalid education level');
 if(training!==null&&(typeof training!=='string'||training.length>300))throw Error('Education background is too long');
 return {education_level:education,relevant_training:training?.trim()||null};
}
// cleanDocuments must be an independently derived server-side count, never caller body.
export function missingIntakeRequirements(requirements,answers,{cleanDocuments=0}={}){
 if(!Number.isSafeInteger(cleanDocuments)||cleanDocuments<0)throw Error('Invalid server document count');
 const req=validateIntakeRequirements(requirements),data=validateIntakeAnswers(answers);
 return req.filter(r=>r.required&&(r.key==='supporting_document'?cleanDocuments<1:!data[r.key])).map(r=>r.key);
}
