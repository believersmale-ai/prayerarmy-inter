import {check} from './node-common.js';

const letters = 'abcdefghijkl'.split('');
const base = ['question_text','question_type','points','correct_options'];
const allowed = new Set([...base,...letters.map(x=>'option_'+x)]);
export const questionKey = value => value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();

export function parseAssessmentCsv(raw) {
 check(typeof raw==='string'&&Buffer.byteLength(raw,'utf8')<=262144,400,'Choose a UTF-8 CSV up to 256 KB');
 const src=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 check(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(src),400,'CSV contains unsupported control characters');
 const rows=[];let row=[],field='',state=0,line=1,rowStart=1;
 const fail=message=>check(false,400,`CSV row ${rowStart}: ${message}`);
 // 0 = start, 1 = unquoted, 2 = quoted, 3 = after the closing quote.
 const cell=()=>{row.push(field);if(row.length>16)fail('too many columns');field='';state=0};
 const finish=()=>{cell();if(row.some(v=>v.trim())){rows.push({values:row,line:rowStart});if(rows.length>101)fail('maximum 100 questions')}row=[];rowStart=line+1};
 for(let i=0;i<src.length;i++){
  const c=src[i];
  if(state===2){if(c==='"'){if(src[i+1]==='"'){field+='"';i++}else state=3}else{field+=c;if(c==='\n')line++}continue}
  if(c===','){cell();continue}
  if(c==='\n'){finish();line++;continue}
  if(c==='"'&&state===0){state=2;continue}
  if(state===3||c==='"')fail('invalid CSV quoting');
  state=1;field+=c;
 }
 if(state===2)fail('unterminated quoted field');
 if(row.length||field||state)finish();
 check(rows.length>=2,400,'Include a header and at least one question');
 const header=rows.shift().values.map(x=>x.trim().toLowerCase());
 check(new Set(header).size===header.length&&header.every(x=>allowed.has(x))&&[...base,'option_a','option_b'].every(x=>header.includes(x)),400,'Invalid question CSV header');
 const seen=new Set();
 return rows.map(({values,line:row})=>{
  const ensure=(ok,message)=>check(ok,400,`CSV row ${row}: ${message}`);
  ensure(values.length===header.length,'columns do not match the header');
  const rec=Object.fromEntries(header.map((k,i)=>[k,values[i].trim()]));
  const question_text=rec.question_text,question_type=rec.question_type.toLowerCase();
  ensure(question_text.length>=1&&question_text.length<=10000,'question text is required (maximum 10,000 characters)');
  ensure(['single_choice','multiple_choice'].includes(question_type),'choose single_choice or multiple_choice');
  const p=rec.points||'1';
  ensure(/^\d{1,6}(?:\.\d{1,2})?$/.test(p)&&Number(p)>0,'use points between 0.01 and 999999.99');
  const points=Number(p),correct=rec.correct_options.toLowerCase().split('|').map(v=>v.trim());
  ensure(correct.every(x=>letters.includes(x))&&new Set(correct).size===correct.length&&(question_type==='single_choice'?correct.length===1:correct.length>=1),'use unique answer letters such as A or A|C');
  const options=letters.flatMap(x=>rec['option_'+x]?[{letter:x,text:rec['option_'+x],is_correct:correct.includes(x)}]:[]);
  ensure(options.length>=2&&options.every(o=>o.text.length<=10000),'give at least two options (maximum 10,000 characters each)');
  ensure(new Set(options.map(o=>questionKey(o.text))).size===options.length,'answer options must be distinct');
  ensure(correct.every(x=>options.some(o=>o.letter===x)),'answer key references a blank or missing option');
  const key=questionKey(question_text);ensure(!seen.has(key),'duplicate question in this file');seen.add(key);
  return {row,question_text,question_type,points,options:options.map(({text,is_correct})=>({text,is_correct}))};
 });
}
