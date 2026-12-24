import assert from 'node:assert/strict';
import {randomBytes,scryptSync} from 'node:crypto';
import mysql from 'mysql2/promise';
import nodemailer from 'nodemailer';
import {createStore} from '../node-common.js';
import {dispatchPasswordResetMail} from '../public-password-reset.js';
import {resetFixtureEnv} from './password-reset.integration.mjs';
import {smtpFixture} from './smtp-fixture.mjs';

// Exercise the real member/student login entry links and reset screen against
// disposable MariaDB and the loopback SMTP fixture only.
export async function runPasswordResetBrowser({browser,base,db,database}){
 const pool=mysql.createPool({host:process.env.PAI_TEST_DB_HOST||'127.0.0.1',port:Number(process.env.PAI_TEST_DB_PORT||3306),user:process.env.PAI_TEST_DB_USER||'root',password:process.env.PAI_TEST_DB_PASSWORD||'',database,timezone:'Z'});
 const smtp=await smtpFixture();
 const transport=nodemailer.createTransport({host:'127.0.0.1',port:smtp.port,secure:false,ignoreTLS:true,auth:{user:resetFixtureEnv.PAI_SMTP_USER,pass:resetFixtureEnv.PAI_SMTP_PASS}});
 const old='old-browser-fixture-password',changed='new-browser-fixture-password';
 try{
 for(const scenario of [{role:'member',path:'/member',width:390},{role:'student',path:'/academy/login/student',width:1440}]){
  const email='reset-browser-'+scenario.role+'@example.test';
  const salt=randomBytes(16).toString('hex');
  const passwordHash='scrypt:'+salt+':'+scryptSync(old,salt,64).toString('hex');
  const [created]=await db.execute("INSERT INTO public_accounts(email,password_hash,display_name,status,email_verified_at) VALUES (?,?,?,'active',UTC_TIMESTAMP())",[email,passwordHash,'Reset browser '+scenario.role]);
  await db.execute('INSERT INTO public_account_roles(account_id,role) VALUES (?,?)',[created.insertId,scenario.role]);
  const context=await browser.newContext({viewport:{width:scenario.width,height:900}});
  const page=await context.newPage();
  try{
   await page.goto(base+scenario.path);
   await page.getByRole('link',{name:'Forgot your password?'}).click();
   await page.waitForURL(base+'/reset-password');
   const errors=[],external=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',req=>{if(!req.url().startsWith(base+'/'))external.push(req.url());});
   await page.getByLabel('Account email address').fill(email);
   await page.getByRole('button',{name:'Request a reset link'}).click();
   await page.getByText('If an eligible account uses that email address',{exact:false}).waitFor();
   await dispatchPasswordResetMail(createStore(pool),{env:resetFixtureEnv,transport});
   const raw=smtp.messages.find(m=>m.includes(email));
   assert.ok(raw,'Local SMTP fixture received recovery message');
   const decoded=raw.replace(/=\n/g,'').replace(/=([A-F0-9]{2})/g,(_,byte)=>String.fromCharCode(parseInt(byte,16)));
   const token=decoded.match(/https:\/\/staging\.example\.test\/reset-password#token=([A-Za-z0-9_-]{43})/)?.[1];
   assert.ok(token,'Recovery link uses fixture origin and private fragment');
   // Use the isolated host for the actual browser/API ceremony; the generated
   // production origin for both real hosts is independently asserted by unit tests.
   await page.goto(base+'/reset-password#token='+token);
   await page.waitForFunction(()=>location.hash==='');
   await page.getByLabel('New password',{exact:false}).first().fill(changed);
   await page.getByLabel('Confirm new password').fill(changed);
   await page.getByRole('button',{name:'Save new password'}).click();
   await page.getByText('Password changed. Use the new password to sign in.').waitFor();
   const login=(password)=>context.request.post(base+'/api/public/login',{headers:{Origin:base},data:{email,password}});
   assert.equal((await login(old)).status(),401);
   assert.equal((await login(changed)).status(),200);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   console.log('PASS password reset browser '+scenario.role+' '+scenario.width+'px: entry, private fragment, completion, new sign-in');
  }finally{await context.close();}
 }
 }finally{transport.close();await smtp.close();await pool.end();}
}
