import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync,spawnSync } from 'node:child_process';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import test from 'node:test';
import express from 'express';
import nodemailer from 'nodemailer';
import { createAcademyAdmissionsRouter } from '../academy-admissions.js';
import { academyReceiptSettings,sendAcademyApplicationReceipt } from '../academy-application-receipt.js';

const testEnv={
  PAI_ACADEMY_APPLICATION_RECEIPT_ENABLED:'true',
  PAI_ACADEMY_APPLICATION_RECEIPT_SMTP_VERIFIED:'true',
  PAI_SMTP_HOST:'localhost',PAI_SMTP_USER:'fixture-user',PAI_SMTP_PASS:'fixture-pass',
  PAI_SMTP_PORT:'465',PAI_MAIL_FROM:'academy@example.invalid',
};

test('receipt needs both opt-in flags, authorized SMTP settings, and exactly one mailbox',async()=>{
  assert.equal(academyReceiptSettings({}),null);
  for(const key of Object.keys(testEnv).filter(k=>k!=='PAI_SMTP_PORT')) {
    assert.equal(academyReceiptSettings({...testEnv,[key]:''}),null,key);
  }
  assert.equal(academyReceiptSettings({...testEnv,PAI_SMTP_PORT:'25'}),null);
  assert.equal(academyReceiptSettings({...testEnv,PAI_MAIL_FROM:'Name <academy@example.invalid>'}),null);
  const alternative=academyReceiptSettings({...testEnv,PAI_SMTP_PORT:'587'});
  assert.equal(alternative.options.secure,false);
  assert.equal(alternative.options.requireTLS,true);
  const fail=()=>{ throw new Error('No transport may start'); };
  assert.equal(await sendAcademyApplicationReceipt('one@example.invalid',{env:{},createTransport:fail}),false);
  for(const recipient of [
    'one@example.invalid, two@example.invalid','group:recipient@example.invalid','one@example.invalid\r\nBcc: hijack@example.invalid',
    'one@example.invalid\n','<one@example.invalid>','one@.invalid','one..two@example.invalid',
  ]) {
    assert.equal(await sendAcademyApplicationReceipt(recipient,{env:testEnv,createTransport:fail}),false,recipient);
  }
  let draft;
  assert.equal(await sendAcademyApplicationReceipt('one+receipt@example.invalid',{
    env:testEnv,createTransport:()=>({sendMail:async m=>(draft=m,{accepted:['one+receipt@example.invalid']})}),
  }),true);
  assert.deepEqual(draft.envelope,{from:'academy@example.invalid',to:['one+receipt@example.invalid']});
  assert.deepEqual(draft.to,{address:'one+receipt@example.invalid'});
  assert.doesNotMatch(draft.text,/https?:|password|course|grades|personal/i);
});

test('application stays saved and duplicate attempts do not trigger another email',async(t)=>{
  t.mock.method(console,'warn',()=>{});
  t.mock.method(console,'error',()=>{});
  const prev=process.env.PAI_ACADEMY_ADMISSIONS_ENABLED;
  process.env.PAI_ACADEMY_ADMISSIONS_ENABLED='true';
  t.after(()=>{if(prev===undefined)delete process.env.PAI_ACADEMY_ADMISSIONS_ENABLED;else process.env.PAI_ACADEMY_ADMISSIONS_ENABLED=prev;});
  const saved=new Set();
  const sent=[];
  let finish;
  const emailWait=new Promise(resolve=>finish=resolve);
  t.after(()=>finish());
  const db={
    async execute(sql,args) {
      if(sql.includes('SELECT id'))return [args[0]==='1'?[{id:1}]:[]];
      if(sql.includes('INSERT INTO academy_applications')) {
        const key=args[0]+':'+args[2];
        if(args[2]==='db-failure@example.invalid')throw Object.assign(Error('fixture db failure'),{code:'ER_SERVER_SHUTDOWN'});
        if(saved.has(key))throw Object.assign(Error('unique application'),{code:'ER_DUP_ENTRY'});
        saved.add(key);
        return [{affectedRows:1}];
      }
      throw Error('Unexpected SQL');
    },
  };
  const app=express();
  app.use(express.json(),createAcademyAdmissionsRouter({db,staff:{authorize(){}},sendReceipt:async recipient=>{
    assert.equal(saved.has('1:'+recipient),true);
    sent.push(recipient);
    await emailWait;
    throw Error('fixture SMTP offline');
  }}).publicRouter);
  const listener=app.listen(0,'127.0.0.1');
  await once(listener,'listening');
  t.after(()=>{listener.closeAllConnections();listener.close();});
  const origin='http://127.0.0.1:'+listener.address().port;
  const apply=(email,course='1')=>fetch(origin+'/apply',{
    method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({course_id:course,full_name:'Sample Applicant',email,motivation:'Synthetic application used for a local test.'}),
    signal:AbortSignal.timeout(1500),
  });
  const [first,retry]=await Promise.all([apply('Sample+receipt@example.invalid'),apply('sample+receipt@example.invalid')]);
  assert.equal(first.status,202);assert.equal(retry.status,202);
  assert.equal(saved.size,1);
  assert.deepEqual(sent,['sample+receipt@example.invalid']);
  assert.equal((await apply('unpublished@example.invalid','2')).status,404);
  assert.equal((await apply('db-failure@example.invalid')).status,503);
  assert.equal((await apply('invalid address')).status,400);
  assert.deepEqual(sent,['sample+receipt@example.invalid']);
  finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(console.warn.mock.calls.length,1);
  assert.doesNotMatch(console.warn.mock.calls[0].arguments.join(' '),/example.invalid|fixture SMTP/i);
});

test('Nodemailer sends exactly one non-sensitive envelope to local TLS-only SMTP', {
  skip:spawnSync('openssl',['version']).status!==0,
},async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),'pai-receipt-smtp-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=DNS:localhost','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')],{stdio:'ignore'});
  const cert=await readFile(join(dir,'cert.pem'));
  const raw=[];
  const envelope=[];
  const sockets=new Set();
  const server=tls.createServer({key:await readFile(join(dir,'key.pem')),cert,minVersion:'TLSv1.2'},socket=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    let buffer='',message=false;
    socket.setEncoding('utf8');
    socket.on('error',()=>{});
    socket.write('220 fixture localhost SMTP\r\n');
    socket.on('data',data=>{
      buffer+=data;
      while(buffer.includes('\r\n')) {
        const i=buffer.indexOf('\r\n'),line=buffer.slice(0,i);
        buffer=buffer.slice(i+2);
        if(message) {
          if(line==='.') {message=false; socket.write('250 queued\r\n');}
          else raw.push(line);
        } else if(/^EHLO /i.test(line))socket.write('250-fixture\r\n250 AUTH PLAIN\r\n');
        else if(/^AUTH PLAIN /i.test(line))socket.write('235 authenticated\r\n');
        else if(/^MAIL FROM:/i.test(line)||/^RCPT TO:/i.test(line)){envelope.push(line);socket.write('250 accepted\r\n');}
        else if(line==='DATA'){message=true;socket.write('354 end with dot\r\n');}
        else if(line==='QUIT')socket.end('221 goodbye\r\n');
        else socket.write('500 unexpected command\r\n');
      }
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{for(const socket of sockets)socket.destroy();return new Promise(resolve=>server.close(resolve));});
  assert.equal(await sendAcademyApplicationReceipt('test+student@example.invalid',{
    env:testEnv,createTransport:options=>nodemailer.createTransport({
      ...options,host:'127.0.0.1',port:server.address().port,tls:{...options.tls,ca:cert,servername:'localhost'},
    }),
  }),true);
  assert.deepEqual(envelope,['MAIL FROM:<academy@example.invalid>','RCPT TO:<test+student@example.invalid>']);
  const decoded=raw.join('\n').replace(/=\n/g,'');
  assert.match(decoded,/Prayer Army Academy received your application\./);
  assert.match(decoded,/not an admission decision/);
  assert.doesNotMatch(decoded,/Bcc:|https?:\/\/|password|private instructions/i);
});
