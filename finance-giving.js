import {randomUUID} from 'node:crypto';
import {check,createStore} from './node-common.js';
import {parseGhs,formatGhs} from './finance-money.js';

export function createGivingService(db,paystack,callbackUrl){
 const store=createStore(db);
 async function initialize(input){
  const {email,category,fund_id=null}=input||{};
  check(typeof email==='string'&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),400,'Valid email required');
  check(['Tithe','Offering','Thanksgiving','Donation'].includes(category),400,'Invalid giving purpose');
  let amount;try{amount=parseGhs(input.amount)}catch{check(false,400,'Invalid amount')}
  check(amount>=100n&&amount<=100000000n,400,'Donation must be between GHS 1 and 1,000,000');
  check(fund_id===null||(typeof fund_id==='string'&&/^[a-f0-9-]{36}$/i.test(fund_id)),400,'Invalid fund');
  const reference='PAI-GIVE-'+randomUUID();
  await store.transaction(async conn=>{
   if(fund_id){const [rows]=await conn.execute('SELECT id FROM church_finance_funds WHERE id=?',[fund_id]);check(rows.length===1,400,'Fund unavailable')}
   await conn.execute('INSERT INTO church_finance_giving(reference,email,category,fund_id,amount_pesewas) VALUES (?,?,?,?,?)',[reference,email.trim(),category,fund_id,amount.toString()]);
  });
  return paystack.initialize({reference,email:email.trim(),amount:formatGhs(amount),callbackUrl});
 }
 async function verify(reference){
  check(typeof reference==='string'&&/^PAI-GIVE-[a-f0-9-]{36}$/i.test(reference),400,'Invalid reference');
  const [intents]=await db.execute('SELECT amount_pesewas FROM church_finance_giving WHERE reference=?',[reference]);
  check(intents.length===1,404,'Donation unavailable');
  const verified=await paystack.verify({reference,amount:formatGhs(BigInt(intents[0].amount_pesewas))});
  return store.transaction(async conn=>{
   const [rows]=await conn.execute('SELECT * FROM church_finance_giving WHERE reference=? FOR UPDATE',[reference]);
   const intent=rows[0];
   if(intent.status==='verified')return {reference,status:'verified'};
   const id=randomUUID();
   await conn.execute("INSERT INTO church_finance_transactions(id,receipt_reference,idempotency_key,direction,category,amount_pesewas,payment_method,external_reference,transaction_date,created_by) VALUES (?,?,?,'income',?,?,'other',?,UTC_DATE(),'paystack-system')",[id,'PAI-'+id,reference,intent.category,String(intent.amount_pesewas),reference]);
   if(intent.fund_id)await conn.execute('INSERT INTO church_finance_fund_transactions(transaction_id,fund_id) VALUES (?,?)',[id,intent.fund_id]);
   await conn.execute("INSERT INTO church_finance_activity(transaction_id,actor_id,action) VALUES (?,'paystack-system','created')",[id]);
   await conn.execute("UPDATE church_finance_giving SET status='verified',provider_id=?,transaction_id=?,verified_at=UTC_TIMESTAMP() WHERE reference=?",[verified.provider_id,id,reference]);
   return {reference,status:'verified'};
  });
 }
 return {initialize,verify};
}
