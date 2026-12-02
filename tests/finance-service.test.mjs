import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinanceService} from '../finance-service.js';
import {createPledgeService} from '../finance-pledges.js';
const pledge='11111111-1111-4111-8111-111111111111',transaction='22222222-2222-4222-8222-222222222222',member='33333333-3333-4333-8333-333333333333';
const reviewer={id:'reviewer',permissions:['finance_review']};
function fixture({p={},t={},pa=[],ta=[]}={}){
 const events=[];
 const conn={beginTransaction:async()=>events.push('begin'),commit:async()=>events.push('commit'),rollback:async()=>events.push('rollback'),release:()=>events.push('release'),execute:async(sql)=>{
  if(sql.includes('SELECT * FROM church_finance_pledges'))return [[{member_id:member,amount_pesewas:'10000',...p}]];
  if(sql.includes('SELECT * FROM church_finance_transactions'))return [[{member_id:member,amount_pesewas:'8000',status:'approved',direction:'income',...t}]];
  if(sql.includes('SELECT amount_pesewas FROM'))return [pa];
  if(sql.includes('SELECT pledge_id,amount_pesewas FROM'))return [ta];
  if(sql.includes('SELECT created_by,status'))return [[{created_by:'reviewer',status:'pending'}]];
  if(sql.startsWith('INSERT')){events.push('insert');return [{}]}
  throw Error('Unexpected SQL '+sql);
 }};
 return {db:{getConnection:async()=>conn},events};
}
test('auditor cannot record or allocate',async()=>{
 const {db,events}=fixture(),auditor={id:'a',permissions:['finance_view']};
 await assert.rejects(createFinanceService(db).record(auditor,{}),{status:403});
 await assert.rejects(createPledgeService(db).allocate(auditor,pledge,{}),{status:403});
 assert.deepEqual(events,[]);
});
test('reviewer cannot approve own transaction',async()=>{
 const {db,events}=fixture();
 await assert.rejects(createFinanceService(db).review(reviewer,transaction,'approved'),{status:403});
 assert.deepEqual(events,['begin','rollback','release']);
});
test('partial allocation preserves exact outstanding balance',async()=>{
 const {db,events}=fixture({pa:[{amount_pesewas:'2000'}]});
 const result=await createPledgeService(db).allocate(reviewer,pledge,{transaction_id:transaction,amount:'12.34'});
 assert.equal(result.outstanding,'67.66');assert.equal(result.allocated,'12.34');
 assert.deepEqual(events,['begin','insert','commit','release']);
});
for(const [name,options,status] of [
 ['wrong member',{t:{member_id:'other'}},400],
 ['pending contribution',{t:{status:'pending'}},400],
 ['expense',{t:{direction:'expense'}},400],
 ['over pledge',{pa:[{amount_pesewas:'9900'}]},409],
 ['over contribution',{ta:[{pledge_id:'other',amount_pesewas:'7900'}]},409],
 ['duplicate allocation',{ta:[{pledge_id:pledge,amount_pesewas:'100'}]},409]
])test(name+' rolls back',async()=>{
 const {db,events}=fixture(options);
 await assert.rejects(createPledgeService(db).allocate(reviewer,pledge,{transaction_id:transaction,amount:'10.00'}),{status});
 assert.deepEqual(events,['begin','rollback','release']);
});
