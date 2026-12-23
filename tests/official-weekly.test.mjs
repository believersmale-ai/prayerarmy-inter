import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyOfficialWeekly,officialWeekly,upgradeOfficialWeekly,weeklyScheduleVersion} from '../official-weekly.js';
test('official weekly schedule has four exact approved start times and permanent photo assets',()=>{
  assert.deepEqual(officialWeekly.map(a=>[a.day,a.time,a.title]),[
    ['Sunday','8:00 AM','Sunday Morning Diplomatic Service'],
    ['Sunday','6:00 PM','Sunday Evening Prophetic Service'],
    ['Tuesday','6:00 PM','Tuesday Teaching Service'],
    ['Friday','6:00 PM','Friday Prophetic Service']
  ]);
  for(const a of officialWeekly) assert.ok(readFileSync(new URL('../'+a.image,import.meta.url)).length>0);
  assert.equal(new Set(officialWeekly.map(a=>a.image)).size,4);
  const seed=JSON.parse(readFileSync(new URL('../site-settings.json',import.meta.url)));
  assert.deepEqual(seed.weekly,officialWeekly);assert.equal(seed.weeklyScheduleVersion,weeklyScheduleVersion);
});
test('empty schedule is seeded once; unrelated settings and intentional deletions preserved',()=>{
  const raw={weekly:[],event:{title:'Existing event'},general:{churchName:'PAI'}};
  const next=applyOfficialWeekly(raw);
  assert.equal(next.weekly.length,4);assert.equal(raw.weekly.length,0);assert.equal(next.event,raw.event);
  assert.equal(next.general,raw.general);assert.equal(applyOfficialWeekly(next),next);
  const deleted={...next,weekly:[]}; assert.equal(applyOfficialWeekly(deleted),deleted);
  const custom={weekly:[{title:'Already configured'}]};assert.equal(applyOfficialWeekly(custom).weekly,custom.weekly);
});
test('revision guard never overwrites simultaneous schedule additions',async()=>{
  let raw={weekly:[],event:{title:'Original'}},revision=4,writes=0;
  const changed=await upgradeOfficialWeekly(async()=>({settings:raw,revision}),async(next,expected)=>{
    writes++;
    if(writes===1){raw={...raw,weekly:[{title:'Concurrent service'}]};revision++;return false;}
    assert.equal(expected,5);raw=next;return true;
  });
  assert.equal(changed,true);assert.equal(writes,2);assert.deepEqual(raw.weekly,[{title:'Concurrent service'}]);
});
