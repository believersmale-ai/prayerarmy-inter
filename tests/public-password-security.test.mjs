import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {passwordResetReady,passwordResetLink,passwordResetPreflight} from '../public-password-reset.js';
import {createPublicAccountRouter} from '../public-auth.js';
const fixture={NODE_ENV:'production',PAI_PUBLIC_ACCOUNTS_ENABLED:'true',PAI_PASSWORD_RESET_ENABLED:'true',PAI_PASSWORD_RESET_SMTP_VERIFIED:'true',PAI_PASSWORD_RESET_TOKEN_SECRET:'a'.repeat(64),PAI_SMTP_HOST:'smtp.example.test',PAI_SMTP_USER:'sender@example.test',PAI_SMTP_PASS:'fixture',PAI_MAIL_FROM:'sender@example.test',PAI_PUBLIC_BASE_URL:'https://prayerarmyinternational.com'};
test('password mail remains disabled absent every deployment gate; reject localhost and untrusted hosts',()=>{
 assert.equal(passwordResetReady(fixture),true);
 for(const key of ['PAI_PUBLIC_ACCOUNTS_ENABLED','PAI_PASSWORD_RESET_ENABLED','PAI_PASSWORD_RESET_SMTP_VERIFIED','PAI_PASSWORD_RESET_TOKEN_SECRET','PAI_SMTP_PASS'])assert.equal(passwordResetReady({...fixture,[key]:''}),false,key);
 for(const origin of ['http://prayerarmyinternational.com','https://other.example.test','https://prayerarmyinternational.com.evil.test','https://prayerarmyinternational.com/path','https://prayerarmyinternational.com?x=1','https://name@prayerarmyinternational.com','https://localhost:8080','https://127.0.0.1:8080','https://prayerarmyinternational.com:8080'])assert.equal(passwordResetReady({...fixture,PAI_PUBLIC_BASE_URL:origin}),false,origin);
});
test('reset links use each official host, never a query string or loopback',()=>{
 const token='a'.repeat(43);
 for(const host of ['prayerarmyinternational.com','www.prayerarmyinternational.com']){
  const env={...fixture,PAI_PUBLIC_BASE_URL:'https://'+host};
  assert.equal(passwordResetReady(env),true);
  const link=passwordResetLink(token,env);
  assert.equal(link.origin,env.PAI_PUBLIC_BASE_URL);assert.equal(link.pathname,'/reset-password');assert.equal(link.search,'');assert.equal(link.hash,'#token='+token);
 }
 for(const mode of ['production','development','staging','test',undefined]){
  const env={...fixture,NODE_ENV:mode,PAI_PUBLIC_BASE_URL:'https://localhost:8080'};
  assert.equal(passwordResetReady(env),false);assert.throws(()=>passwordResetLink(token,env));
 }
 assert.throws(()=>passwordResetLink('bad-token',fixture));
});
test('worker preflight checks configuration and migration metadata only',async()=>{
 const noQuery={one:()=>{throw Error('Should not query when disabled')}};
 assert.deepEqual(await passwordResetPreflight(noQuery,{...fixture,PAI_PASSWORD_RESET_ENABLED:'false'}),{configured:false,migrationReady:false});
 for(const present of [0,2,3]){
  const store={one:async sql=>{assert.match(sql,/information_schema.tables/);return {present}}};
  assert.deepEqual(await passwordResetPreflight(store,fixture),{configured:true,migrationReady:present===3});
 }
});
test('public reset status and disabled request refuse activation; cross-origin posts fail before auth',async()=>{
 const original={...process.env};
 process.env.PAI_PUBLIC_ACCOUNTS_ENABLED='true';process.env.PAI_PASSWORD_RESET_ENABLED='false';
 const db={execute:async()=>{throw new Error('Disabled feature must not query DB');}};
 const app=express();app.use(express.json());app.use('/api/public',createPublicAccountRouter(db));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{
 const ready=await fetch(base+'/api/public/password-reset/status');
 assert.equal(ready.status,200);assert.deepEqual(await ready.json(),{available:false});
 const post=(path,origin)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({email:'fixture@example.test'})});
 assert.equal((await post('/api/public/password-reset/request',base)).status,404);
 assert.equal((await post('/api/public/password-reset/complete',base)).status,404);
 assert.equal((await post('/api/public/password-change','https://attacker.example.test')).status,403);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));for(const key of ['PAI_PUBLIC_ACCOUNTS_ENABLED','PAI_PASSWORD_RESET_ENABLED']){if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];}}
});
