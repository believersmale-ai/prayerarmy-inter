import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {createPaystack} from '../finance-paystack.js';
const reference='PAI-GIVE-'+randomUUID(),secret='test-secret';
const valid={status:'success',reference,currency:'GHS',amount:2500,id:123};
const adapter=data=>createPaystack({secret,fetcher:async()=>({ok:true,json:async()=>({status:true,data})})});
test('verified exact GHS payment',async()=>assert.equal((await adapter(valid).verify({reference,amount:'25.00'})).provider_id,'123'));
for(const [field,value] of [['amount',2499],['currency','USD'],['reference','wrong'],['status','pending']]){
 test('reject mismatched '+field,async()=>assert.rejects(adapter({...valid,[field]:value}).verify({reference,amount:'25.00'})));
}
test('validate raw webhook signature',()=>{
 const raw=Buffer.from('{"event":"charge.success"}'),api=adapter(valid);
 const sig=createHmac('sha512',secret).update(raw).digest('hex');
 assert.equal(api.validSignature(raw,sig),true);
 assert.equal(api.validSignature(Buffer.from('changed'),sig),false);
 assert.equal(api.validSignature(raw,'bad'),false);
});
