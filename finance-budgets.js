import {randomUUID} from 'node:crypto';
import {check,required,createStore} from './node-common.js';
import {parseGhs,formatGhs} from './finance-money.js';
export function createBudgetService(db){
 const store=createStore(db);
 const actor=(staff,permission)=>{check(staff?.id&&staff.permissions?.includes(permission),403,'Finance permission required');return String(staff.id)};
 const period=(year,month)=>{check(Number.isInteger(year)&&year>=1900&&year<=9999&&Number.isInteger(month)&&month>=0&&month<=12,400,'Invalid budget period')};
 async function create(staff,input){
  const who=actor(staff,'finance_record'),year=input?.year,month=input?.month;period(year,month);
  const category=required(input.category,80,'Category');let amount;try{amount=parseGhs(input.amount)}catch{check(false,400,'Invalid GHS amount')}
  const id=randomUUID();
  try{await db.execute('INSERT INTO church_finance_budgets(id,budget_year,budget_month,category,amount_pesewas,created_by) VALUES (?,?,?,?,?,?)',[id,year,month,category,amount.toString(),who])}catch(e){if(e.code==='ER_DUP_ENTRY')check(false,409,'A budget already exists for this period and category');throw e}
  return {id,status:'pending'};
 }
 async function review(staff,id,decision){
  const who=actor(staff,'finance_review');check(['approved','rejected'].includes(decision),400,'Invalid decision');
  return store.transaction(async conn=>{
   const [rows]=await conn.execute('SELECT created_by,status FROM church_finance_budgets WHERE id=? FOR UPDATE',[id]);check(rows.length===1,404,'Budget unavailable');check(rows[0].created_by!==who,403,'Independent review required');check(rows[0].status==='pending',409,'Budget already reviewed');
   await conn.execute('UPDATE church_finance_budgets SET status=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?',[decision,who,id]);return {id,status:decision};
  });
 }
 async function list(staff,year,month){
  actor(staff,'finance_view');period(year,month);
  const from=String(year)+'-'+String(month||1).padStart(2,'0')+'-01',to=String(year)+'-'+String(month||12).padStart(2,'0')+'-'+String(new Date(Date.UTC(year,month||12,0)).getUTCDate()).padStart(2,'0');
  const [rows]=await db.execute("SELECT b.id,b.category,b.status,b.created_by,b.reviewed_by,CAST(b.amount_pesewas AS CHAR) AS budget,CAST(COALESCE((SELECT SUM(t.amount_pesewas) FROM church_finance_transactions t WHERE t.status='approved' AND t.direction='expense' AND t.category=b.category AND t.transaction_date BETWEEN ? AND ?),0) AS CHAR) AS actual FROM church_finance_budgets b WHERE b.budget_year=? AND b.budget_month=? ORDER BY b.category",[from,to,year,month]);
  return {year,month,budgets:rows.map(({budget,actual,...r})=>({...r,budget:formatGhs(BigInt(budget)),actual:formatGhs(BigInt(actual)),remaining:formatGhs(BigInt(budget)-BigInt(actual)),overspent:r.status==='approved'&&BigInt(actual)>BigInt(budget)}))};
 }
 return {create,review,list};
}
