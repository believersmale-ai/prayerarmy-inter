import {randomUUID} from 'node:crypto';
import {check, required, optional, createStore} from './node-common.js';
import {parseGhs} from './finance-money.js';

// Internal service only. HTTP callers must supply authenticated staff identities.
export function createFinanceService(db) {
 const store=createStore(db);
 const actor=(staff,permission)=>{
  check(staff?.id && staff.permissions?.includes(permission),403,'Finance permission required');
  return String(staff.id);
 };
 const dateOf=value=>{
  check(typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value),400,'Invalid transaction date');
  const d=new Date(value+'T00:00:00Z');
  check(Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value && value.slice(0,4)>='1900',400,'Invalid transaction date');
  return value;
 };
 async function record(staff,input) {
  const who=actor(staff,'finance_record');
  check(input && typeof input==='object',400,'Transaction required');
  const direction=input.direction, method=input.payment_method;
  check(['income','expense'].includes(direction),400,'Invalid direction');
  check(['cash','bank_transfer','mobile_money','other'].includes(method),400,'Invalid payment method');
  let amount; try {amount=parseGhs(input.amount).toString()} catch {check(false,400,'Invalid GHS amount')}
  const key=input.idempotency_key;
  check(typeof key==='string' && /^[A-Za-z0-9_-]{16,100}$/.test(key),400,'Invalid submission reference');
  const category=required(input.category,80,'Category'), date=dateOf(input.transaction_date);
  const external=optional(input.external_reference,190), description=optional(input.description,500);
  const member=input.member_id || null;
  check(member===null || (typeof member==='string' && /^[0-9a-f-]{36}$/i.test(member)),400,'Invalid member ID');
  const fund=input.fund_id||null;
  check(fund===null||(typeof fund==='string'&&/^[0-9a-f-]{36}$/i.test(fund)),400,'Invalid fund ID');
  const id=randomUUID(), receipt='PAI-'+id;
  try {
   return await store.transaction(async conn=>{
    if(member){const [rows]=await conn.execute('SELECT id FROM church_members WHERE id=? AND archived_at IS NULL',[member]);check(rows.length===1,400,'Member unavailable')}
    await conn.execute('INSERT INTO church_finance_transactions(id,receipt_reference,idempotency_key,direction,category,amount_pesewas,payment_method,external_reference,member_id,description,transaction_date,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[id,receipt,key,direction,category,amount,method,external,member,description,date,who]);
    if(fund){const [funds]=await conn.execute('SELECT id FROM church_finance_funds WHERE id=?',[fund]);check(funds.length===1,400,'Fund unavailable');await conn.execute('INSERT INTO church_finance_fund_transactions(transaction_id,fund_id) VALUES (?,?)',[id,fund])}
    await conn.execute("INSERT INTO church_finance_activity(transaction_id,actor_id,action) VALUES (?,?,'created')",[id,who]);
    return {id,receipt_reference:receipt,status:'pending'};
   });
  } catch(error) {
   if(error.code==='ER_DUP_ENTRY') check(false,409,'Duplicate transaction reference; verify the existing record before retrying');
   throw error;
  }
 }
 async function review(staff,id,decision,reason) {
  const who=actor(staff,'finance_review');
  check(['approved','rejected'].includes(decision),400,'Invalid review decision');
  const note=decision==='rejected'?required(reason,500,'Reason'):optional(reason,500);
  return store.transaction(async conn=>{
   const [rows]=await conn.execute('SELECT created_by,status FROM church_finance_transactions WHERE id=? FOR UPDATE',[id]);
   check(rows.length===1,404,'Transaction unavailable');
   check(rows[0].created_by!==who,403,'An independent officer must review this transaction');
   check(rows[0].status==='pending',409,'Transaction has already been reviewed');
   if(decision==='approved'){
    const [allocations]=await conn.execute('SELECT fund_id FROM church_finance_fund_transactions WHERE transaction_id=? FOR UPDATE',[id]);
    if(allocations.length){
     const fundId=allocations[0].fund_id;
     const [funds]=await conn.execute('SELECT restricted FROM church_finance_funds WHERE id=? FOR UPDATE',[fundId]);
     check(funds.length===1,409,'Designated fund unavailable');
     const [transaction]=await conn.execute('SELECT direction,CAST(amount_pesewas AS CHAR) AS amount FROM church_finance_transactions WHERE id=? FOR UPDATE',[id]);
     if(Number(funds[0].restricted)===1&&transaction[0].direction==='expense'){
      const [totals]=await conn.execute("SELECT CAST(COALESCE(SUM(CASE WHEN t.direction='income' THEN t.amount_pesewas ELSE -CAST(t.amount_pesewas AS DECIMAL(30,0)) END),0) AS CHAR) AS balance FROM church_finance_fund_transactions a JOIN church_finance_transactions t ON t.id=a.transaction_id WHERE a.fund_id=? AND t.status='approved'",[fundId]);
      check(BigInt(totals[0].balance)>=BigInt(transaction[0].amount),409,'Insufficient approved restricted fund balance');
     }
    }
   }
   await conn.execute('UPDATE church_finance_transactions SET status=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?',[decision,who,id]);
   await conn.execute('INSERT INTO church_finance_activity(transaction_id,actor_id,action,reason) VALUES (?,?,?,?)',[id,who,decision,note]);
   return {id,status:decision};
  });
 }
 return {record,review};
}
