import {randomUUID} from 'node:crypto';
import {Router} from 'express';
import {check,route} from './node-common.js';
import {sameOrigin} from './node-auth.js';
import {createFinanceService} from './finance-service.js';
import {createPledgeService} from './finance-pledges.js';
import {createBudgetService} from './finance-budgets.js';
import {formatGhs} from './finance-money.js';

export function createFinanceRouter(db,staff) {
 const budgets=createBudgetService(db);
 const router=Router(), service=createFinanceService(db), pledges=createPledgeService(db);
 router.use((req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(process.env.PAI_FINANCE_ENABLED!=='true') return res.status(404).json({error:'Not found'});
  next();
 });
 router.use(staff.authorize);
 router.use((req,res,next)=>['GET','HEAD','OPTIONS'].includes(req.method)?next():sameOrigin(req,res,next));
 const permit=permission=>route(async(req,res,next)=>{staff.allowed(req,permission);next()});
 const identity=req=>({id:req.staff.user_id,permissions:req.staff.permissions});
 router.get('/funds',permit('finance_view'),route(async(req,res)=>{
  const [rows]=await db.execute("SELECT f.id,f.name,f.purpose,f.restricted,CAST(COALESCE(SUM(CASE WHEN t.status='approved' AND t.direction='income' THEN t.amount_pesewas ELSE 0 END),0) AS CHAR) AS income,CAST(COALESCE(SUM(CASE WHEN t.status='approved' AND t.direction='expense' THEN t.amount_pesewas ELSE 0 END),0) AS CHAR) AS expense FROM church_finance_funds f LEFT JOIN church_finance_fund_transactions a ON a.fund_id=f.id LEFT JOIN church_finance_transactions t ON t.id=a.transaction_id GROUP BY f.id,f.name,f.purpose,f.restricted ORDER BY f.name");
  res.json({funds:rows.map(({income,expense,...f})=>({...f,income:formatGhs(BigInt(income)),expense:formatGhs(BigInt(expense)),balance:formatGhs(BigInt(income)-BigInt(expense))}))});
 }));
 router.post('/funds',permit('finance_record'),route(async(req,res)=>{
  const {name,purpose,restricted}=req.body||{};
  check(typeof name==='string'&&name.trim().length>0&&name.trim().length<=120&&typeof purpose==='string'&&purpose.trim().length>0&&purpose.trim().length<=500&&typeof restricted==='boolean',400,'Invalid fund details');
  const id=randomUUID();
  try{await db.execute('INSERT INTO church_finance_funds(id,name,purpose,restricted,created_by) VALUES (?,?,?,?,?)',[id,name.trim(),purpose.trim(),restricted?1:0,req.staff.user_id])}catch(e){if(e.code==='ER_DUP_ENTRY')check(false,409,'Fund name already exists');throw e}
  res.status(201).json({id});
 }));
 router.get('/budgets',permit('finance_view'),route(async(req,res)=>res.json(await budgets.list(identity(req),Number(req.query.year),Number(req.query.month??0)))));
 router.post('/budgets',permit('finance_record'),route(async(req,res)=>res.status(201).json(await budgets.create(identity(req),req.body))));
 router.post('/budgets/:id/review',permit('finance_review'),route(async(req,res)=>{
  check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id),400,'Invalid budget ID');
  res.json(await budgets.review(identity(req),req.params.id,req.body?.decision));
 }));
 router.get('/members',permit('finance_view'),route(async(req,res)=>{
  const search=typeof req.query.search==='string'?req.query.search.trim().slice(0,100):'';
  check(search.length>=2,400,'Enter at least two characters');
  const [rows]=await db.execute("SELECT id,first_name,last_name FROM church_members WHERE archived_at IS NULL AND (LOCATE(?,first_name)>0 OR LOCATE(?,last_name)>0 OR id=?) ORDER BY last_name,first_name,id LIMIT 30",[search,search,search]);
  res.json({members:rows});
 }));
 router.get('/members/:id/contributions',permit('finance_view'),route(async(req,res)=>{
  check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id),400,'Invalid member ID');
  const page=Number(req.query.page??1);
  check(Number.isSafeInteger(page)&&page>=1&&page<=10000,400,'Invalid page');
  const [totals]=await db.execute("SELECT CAST(COALESCE(SUM(amount_pesewas),0) AS CHAR) AS total FROM church_finance_transactions WHERE member_id=? AND direction='income' AND status='approved'",[req.params.id]);
  const [rows]=await db.execute("SELECT receipt_reference,category,amount_pesewas,DATE_FORMAT(transaction_date,'%Y-%m-%d') AS transaction_date FROM church_finance_transactions WHERE member_id=? AND direction='income' AND status='approved' ORDER BY transaction_date DESC,id DESC LIMIT 50 OFFSET "+((page-1)*50),[req.params.id]);
  res.json({page,total:formatGhs(BigInt(totals[0].total)),contributions:rows.map(({amount_pesewas,...row})=>({...row,amount:formatGhs(BigInt(amount_pesewas))}))});
 }));
 router.post('/pledges',permit('finance_record'),route(async(req,res)=>res.status(201).json(await pledges.create(identity(req),req.body))));
 router.post('/pledges/:id/allocations',permit('finance_review'),route(async(req,res)=>res.status(201).json(await pledges.allocate(identity(req),req.params.id,req.body))));
 router.get('/pledges',permit('finance_view'),route(async(req,res)=>{
  const page=Number(req.query.page??1);check(Number.isSafeInteger(page)&&page>=1&&page<=10000,400,'Invalid page');
  const [rows]=await db.execute("SELECT p.id,p.member_id,p.purpose,p.amount_pesewas,p.pledged_date,p.due_date,p.cancelled_at,CAST(COALESCE((SELECT SUM(a.amount_pesewas) FROM church_finance_pledge_allocations a JOIN church_finance_transactions t ON t.id=a.transaction_id WHERE a.pledge_id=p.id AND t.status='approved'),0) AS CHAR) AS fulfilled FROM church_finance_pledges p ORDER BY p.pledged_date DESC,p.id DESC LIMIT 50 OFFSET "+((page-1)*50));
  res.json({page,pledges:rows.map(({amount_pesewas,fulfilled,...r})=>({...r,amount:formatGhs(BigInt(amount_pesewas)),fulfilled:formatGhs(BigInt(fulfilled)),outstanding:formatGhs(BigInt(amount_pesewas)-BigInt(fulfilled))}))});
 }));
 router.get('/reports/period',permit('finance_view'),route(async(req,res)=>{
  const valid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v.slice(0,4)>='1900'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const {from,to}=req.query;
  check(valid(from)&&valid(to)&&from<=to&&(Date.parse(to)-Date.parse(from))/86400000<=366,400,'Choose a valid reporting period of up to 367 days');
  const [rows]=await db.execute("SELECT direction,category,COUNT(*) AS count,CAST(SUM(amount_pesewas) AS CHAR) AS total FROM church_finance_transactions WHERE status='approved' AND transaction_date BETWEEN ? AND ? GROUP BY direction,category ORDER BY direction,category",[from,to]);
  const sum=direction=>rows.filter(r=>r.direction===direction).reduce((n,r)=>n+BigInt(r.total),0n);
  const income=sum('income'),expense=sum('expense');
  res.json({from,to,currency:'GHS',income:formatGhs(income),expense:formatGhs(expense),net:formatGhs(income-expense),categories:rows.map(({total,...r})=>({...r,count:Number(r.count),amount:formatGhs(BigInt(total))}))});
 }));
 router.get('/summary',permit('finance_view'),route(async(req,res)=>{
  const [rows]=await db.execute("SELECT direction,status,COUNT(*) AS count,CAST(SUM(amount_pesewas) AS CHAR) AS total FROM church_finance_transactions GROUP BY direction,status");
  const sum=(direction,status)=>BigInt(rows.find(r=>r.direction===direction&&r.status===status)?.total||'0');
  const income=sum('income','approved'), expense=sum('expense','approved');
  res.json({income:formatGhs(income),expense:formatGhs(expense),net:formatGhs(income-expense),pending:rows.filter(r=>r.status==='pending').reduce((n,r)=>n+Number(r.count),0)});
 }));
 router.get('/transactions',permit('finance_view'),route(async(req,res)=>{
  const page=Number(req.query.page??1);
  check(Number.isSafeInteger(page)&&page>=1&&page<=10000,400,'Invalid page');
  const status=req.query.status;
  check(status===undefined||['pending','approved','rejected','voided'].includes(status),400,'Invalid status');
  const where=status?' WHERE status=?':'', args=status?[status]:[];
  const [rows]=await db.execute('SELECT id,receipt_reference,direction,category,amount_pesewas,currency,payment_method,transaction_date,status,created_by,reviewed_by FROM church_finance_transactions'+where+' ORDER BY transaction_date DESC,id DESC LIMIT 50 OFFSET '+((page-1)*50),args);
  res.json({page,transactions:rows.map(({amount_pesewas,...row})=>({...row,amount:formatGhs(BigInt(amount_pesewas))}))});
 }));
 router.get('/transactions/:id/document',permit('finance_view'),route(async(req,res)=>{
  check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id),400,'Invalid transaction ID');
  const [rows]=await db.execute("SELECT receipt_reference,direction,category,amount_pesewas,currency,payment_method,DATE_FORMAT(transaction_date,'%Y-%m-%d') AS transaction_date,reviewed_at,status FROM church_finance_transactions WHERE id=? AND status='approved'",[req.params.id]);
  check(rows.length===1,404,'Approved financial document unavailable');
  const {amount_pesewas,...record}=rows[0];
  res.json({...record,amount:formatGhs(BigInt(amount_pesewas)),document_type:record.direction==='income'?'Contribution receipt':'Expenditure voucher'});
 }));
 router.post('/transactions',permit('finance_record'),route(async(req,res)=>{
  res.status(201).json(await service.record(identity(req),req.body));
 }));
 router.post('/transactions/:id/review',permit('finance_review'),route(async(req,res)=>{
  check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id),400,'Invalid transaction ID');
  res.json(await service.review(identity(req),req.params.id,req.body?.decision,req.body?.reason));
 }));
 return router;
}
