import assert from 'node:assert/strict';
import {test} from 'node:test';
import {allocateAcademyNumber,studentNumber} from '../academy-numbers.js';
test('disabled numbers issue no queries',async t=>{const old=process.env.PAI_ACADEMY_NUMBERS_ENABLED;delete process.env.PAI_ACADEMY_NUMBERS_ENABLED;t.after(()=>{if(old!==undefined)process.env.PAI_ACADEMY_NUMBERS_ENABLED=old;else delete process.env.PAI_ACADEMY_NUMBERS_ENABLED});const db={execute(){throw Error('must not query')}};assert.equal(await allocateAcademyNumber(db,'APP',1),null);assert.equal(await studentNumber(db,1),null)});
