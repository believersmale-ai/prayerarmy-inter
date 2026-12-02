import {createHmac,timingSafeEqual} from 'node:crypto';
import {parseGhs} from './finance-money.js';

export function createPaystack({secret,fetcher=fetch}={}){
 if(typeof secret!=='string'||!secret.trim())throw new Error('Paystack is not configured');
 async function request(path,options={}){
  const response=await fetcher('https://api.paystack.co'+path,{...options,headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});
  const result=await response.json();
  if(!response.ok||result.status!==true||!result.data)throw new Error('Paystack request failed');
  return result.data;
 }
 function referenceOf(reference){
  if(typeof reference!=='string'||!/^PAI-GIVE-[a-f0-9-]{36}$/i.test(reference))throw new Error('Invalid payment reference');
  return reference;
 }
 async function initialize({reference,email,amount,callbackUrl}){
  referenceOf(reference);
  const pesewas=parseGhs(amount);
  const data=await request('/transaction/initialize',{method:'POST',body:JSON.stringify({reference,email,amount:pesewas.toString(),currency:'GHS',callback_url:callbackUrl})});
  const url=new URL(data.authorization_url);
  if(data.reference!==reference||url.protocol!=='https:'||url.hostname!=='checkout.paystack.com')throw new Error('Unexpected Paystack checkout response');
  return {reference,authorization_url:url.href};
 }
 async function verify({reference,amount}){
  const data=await request('/transaction/verify/'+encodeURIComponent(referenceOf(reference)));
  if(data.status!=='success'||data.reference!==reference||data.currency!=='GHS'||!Number.isSafeInteger(data.amount)||BigInt(data.amount)!==parseGhs(amount))throw new Error('Payment verification mismatch');
  return {reference,amount,currency:'GHS',provider_id:String(data.id)};
 }
 function validSignature(raw,signature){
  if(!Buffer.isBuffer(raw)||typeof signature!=='string'||!(/^[a-f0-9]{128}$/i.test(signature)))return false;
  return timingSafeEqual(createHmac('sha512',secret).update(raw).digest(),Buffer.from(signature,'hex'));
 }
 return {initialize,verify,validSignature};
}
