import {randomUUID} from 'node:crypto';
import {check,required,createStore} from './node-common.js';
import {parseGhs,formatGhs} from './finance-money.js';
export function createPledgeService(db){
 const store=createStore(db);
 const actor=(staff,permission)=>{check(staff?.id&&staff.permissions?.includes(permission),403,'Finance permission required');return String(staff.id)};
 const uuid=value=>{check(typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),400,'Invalid reference');return value};
 const amount=value=>{try{return parseGhs(value)}catch{check(false,400,'Invalid GHS amount')}};
 const date=value=>{check(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),400,'Invalid date');const d=new Date(value+'T00:00:00Z');check(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value&&value.slice(0,4)>='1900',400,'Invalid date');return value};
 async function create(staff,input){
  const who=actor(staff,'finance_record'),member=uuid(input?.member_id),purpose=required(input.purpose,150,'Purpose'),total=amount(input.amount),pledged=date(input.pledged_date),due=input.due_date?date(input.due_date):null,id=uuid(input.idempotency_key);
  check(!due||due>=pledged,400,'Due date precedes pledge date');
  return store.transaction(async conn=>{
   const [members]=await conn.execute('SELECT id FROM church_members WHERE id=? AND archived_at IS NULL FOR UPDATE',[member]);check(members.length===1,400,'Member unavailable');
   const [existing]=await conn.execute('SELECT id FROM church_finance_pledges WHERE id=? FOR UPDATE',[id]);check(!existing.length,409,'Pledge reference already exists');
   await conn.execute('INSERT INTO church_finance_pledges(id,member_id,purpose,amount_pesewas,pledged_date,due_date,created_by) VALUES (?,?,?,?,?,?,?)',[id,member,purpose,total.toString(),pledged,due,who]);return {id};
  });
 }
 async function allocate(staff,pledgeId,input){
  const who=actor(staff,'finance_review'),pledge=uuid(pledgeId),transaction=uuid(input?.transaction_id),value=amount(input.amount);
  return store.transaction(async conn=>{
   const [p]=await conn.execute('SELECT * FROM church_finance_pledges WHERE id=? FOR UPDATE',[pledge]);check(p.length===1&&!p[0].cancelled_at,404,'Active pledge unavailable');
   const [t]=await conn.execute('SELECT * FROM church_finance_transactions WHERE id=? FOR UPDATE',[transaction]);check(t.length===1&&t[0].status==='approved'&&t[0].direction==='income',400,'Approved income required');
   check(t[0].member_id===p[0].member_id,400,'Contribution belongs to a different member');
   const [pa]=await conn.execute('SELECT amount_pesewas FROM church_finance_pledge_allocations WHERE pledge_id=? FOR UPDATE',[pledge]);
   const [ta]=await conn.execute('SELECT pledge_id,amount_pesewas FROM church_finance_pledge_allocations WHERE transaction_id=? FOR UPDATE',[transaction]);
   const sum=rows=>rows.reduce((n,r)=>n+BigInt(r.amount_pesewas),0n);
   check(!ta.some(r=>r.pledge_id===pledge),409,'Contribution already allocated to this pledge');
   check(sum(pa)+value<=BigInt(p[0].amount_pesewas),409,'Allocation exceeds outstanding pledge');
   check(sum(ta)+value<=BigInt(t[0].amount_pesewas),409,'Allocation exceeds available contribution');
   await conn.execute('INSERT INTO church_finance_pledge_allocations(pledge_id,transaction_id,amount_pesewas,created_by) VALUES (?,?,?,?)',[pledge,transaction,value.toString(),who]);
   return {pledge_id:pledge,transaction_id:transaction,allocated:formatGhs(value),outstanding:formatGhs(BigInt(p[0].amount_pesewas)-sum(pa)-value)};
  });
 }
 return {create,allocate};
}
