import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('public Academy pages do not advertise staff sign-ins',async()=>{
 for(const file of ['academy-landing.html','academy-apply.html','academy-login-student.html','academy-activate.html']){
  const html=await readFile(new URL('../'+file,import.meta.url),'utf8');
  assert.doesNotMatch(html,/href\s*=\s*["']\/(?:academy\/(?:login\/)?(?:admin|instructor)(?:\/|["'])|admin(?:\.html)?["'])/i,file);
 }
 const student=await readFile(new URL('../academy-login-student.html',import.meta.url),'utf8');
 assert.match(student,/Student portal/);
 assert.match(student,/href="\/academy\/apply"/);
});
