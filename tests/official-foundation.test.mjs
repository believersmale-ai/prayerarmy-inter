import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyOfficialFoundation,officialFoundation,upgradeOfficialFoundation} from '../official-foundation.js';
const seed=JSON.parse(readFileSync(new URL('../site-settings.json',import.meta.url),'utf8'));
const original={
  missionTitle:'To raise people of prayer, faith and spiritual purpose.',
  missionText:"Prayer Army International exists to proclaim Jesus Christ, cultivate a life of prayer, teach God's Word, develop believers for purposeful Christian living, and equip people to serve their generation with faith, courage and love.",
  visionTitle:'To raise generals who transform generations.',
  visionText:'We envision a growing community of Spirit-filled believers who know God, walk in truth, pray with confidence, live with integrity and become a positive spiritual influence in their families, communities and nations.'
};
test('only provisional foundation fields and missing confession are upgraded',()=>{
 const raw={foundation:{...original,valuesText:'Existing values',faithImage:'current.jpg'},contact:{email:'unchanged@example.test'}};
 const result=applyOfficialFoundation(raw);
 for(const [k,v] of Object.entries(officialFoundation))assert.equal(result.foundation[k],v);
 assert.equal(result.foundation.valuesText,raw.foundation.valuesText);
 assert.equal(result.foundation.faithImage,raw.foundation.faithImage);
 assert.equal(result.contact,raw.contact);
 assert.equal(raw.foundation.missionText,original.missionText);
 assert.equal(applyOfficialFoundation(result),result);
 const custom={...result,foundation:{...result.foundation,missionText:'Later admin edit',confessionText:'Later confession edit'}};
 assert.equal(applyOfficialFoundation(custom),custom);
});
test('official foundation survives concurrent updates using a fresh revision',async()=>{
 let current={foundation:{...original},contact:{name:'Original'}};let revision=42;let calls=0;
 const changed=await upgradeOfficialFoundation(async()=>({settings:current,revision}),async(next,expected)=>{
  calls++;if(calls===1){current={...current,contact:{name:'Concurrent edit'}};revision++;return false;}
  assert.equal(expected,43);current=next;revision++;return true;
 });
 assert.equal(changed,true);assert.equal(calls,2);assert.equal(current.contact.name,'Concurrent edit');assert.equal(current.foundation.confessionText,officialFoundation.confessionText);
});
test('seed and static foundation include approved statements plus original faith section',()=>{
 const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 for(const [k,v] of Object.entries(officialFoundation)){assert.equal(seed.foundation[k],v);assert.ok(page.includes(v));}
 assert.match(page,/id="faith-heading">What we believe/);
 assert.match(page,/id="foundation-values-text"/);
});
