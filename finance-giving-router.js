import express from 'express';
import {createPaystack} from './finance-paystack.js';
import {createGivingService} from './finance-giving.js';
import {route,check} from './node-common.js';
export function mountGiving(app,db,dirname,path){
 const enabled=()=>process.env.PAI_FINANCE_ENABLED==='true'&&process.env.PAI_GIVING_ENABLED==='true'&&!!process.env.PAI_PAYSTACK_SECRET;
 const service=()=>{const base=new URL(process.env.PAI_PUBLIC_BASE_URL);check(base.protocol==='https:',503,'Giving unavailable');const paystack=createPaystack({secret:process.env.PAI_PAYSTACK_SECRET});return {paystack,giving:createGivingService(db,paystack,new URL('/give',base).href)}};
 const gate=(req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled())return res.sendStatus(404);next()};
 app.post('/api/giving/webhook',gate,express.raw({type:'application/json',limit:'128kb'}),route(async(req,res)=>{
  const {paystack,giving}=service();check(paystack.validSignature(req.body,req.get('x-paystack-signature')),401,'Invalid signature');
  const event=JSON.parse(req.body.toString('utf8'));
  if(event.event==='charge.success'&&typeof event.data?.reference==='string'&&event.data.reference.startsWith('PAI-GIVE-'))await giving.verify(event.data.reference);
  res.sendStatus(200);
 }));
 const json=express.json({limit:'8kb'});
 const buckets=new Map();
 const throttle=(req,res,next)=>{const now=Date.now();for(const [key,b] of buckets)if(b.until<=now)buckets.delete(key);const key=req.ip||'unknown';let b=buckets.get(key);if(!b){if(buckets.size>=10000)return res.sendStatus(429);b={until:now+60000,count:0};buckets.set(key,b)}if(++b.count>12)return res.sendStatus(429);next()};
 app.post('/api/giving/initialize',gate,throttle,json,route(async(req,res)=>res.status(201).json(await service().giving.initialize(req.body))));
 app.post('/api/giving/verify',gate,throttle,json,route(async(req,res)=>res.json(await service().giving.verify(req.body?.reference))));
 app.get('/api/giving/funds',gate,throttle,route(async(req,res)=>{const [rows]=await db.execute('SELECT id,name,purpose FROM church_finance_funds ORDER BY name LIMIT 200');res.json({funds:rows})}));
 app.get(['/give','/give/'],gate,(req,res)=>res.sendFile(path.join(dirname,'give.html')));
 app.get('/give.js',gate,(req,res)=>res.sendFile(path.join(dirname,'give.js')));
}
