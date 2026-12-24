import assert from 'node:assert/strict';
import {test} from 'node:test';
import {academyMailLink,sendAcademyMail} from '../academy-mail.js';

const env={NODE_ENV:'test',PAI_SMTP_HOST:'local.test',PAI_SMTP_USER:'fixture',PAI_SMTP_PASS:'fixture-only',
  PAI_MAIL_FROM:'Prayer Army International <sender@example.test>',
  PAI_ACADEMY_REPLY_TO:'academy@example.test',
  PAI_PUBLIC_BASE_URL:'https://example.test'};

test('new invitations keep bearer tokens out of request URLs',()=>{
  const link=academyMailLink('/academy/activate',{token:'a'.repeat(64),mode:'existing'},env);
  assert.equal(link.origin+link.pathname+link.search,'https://example.test/academy/activate');
  assert.equal(new URLSearchParams(link.hash.slice(1)).get('mode'),'existing');
  assert.throws(()=>academyMailLink('/academy/activate',{}, {...env,PAI_PUBLIC_BASE_URL:'http://example.test'}));
  assert.throws(()=>academyMailLink('//untrusted.test',{},env));
});

test('Academy sends to one validated applicant with approved Reply-To without changing From',async()=>{
  let call;
  const createTransport=opts=>({sendMail:async message=>{call={opts,message};return {accepted:['learner@example.test'],rejected:[]}}});
  await sendAcademyMail('learner@example.test','Admission offer','Example', {env,createTransport});
  assert.equal(call.message.from,env.PAI_MAIL_FROM);
  assert.deepEqual(call.message.to,{address:'learner@example.test'});
  assert.deepEqual(call.message.replyTo,{address:'academy@example.test'});
  assert.equal(call.opts.requireTLS,true);
  assert.equal(call.opts.secure,false);
  for (const bad of ['a@example.test,b@example.test','a@example.test\r\nCc:b@example.test','Learner <a@example.test>']) {
    await assert.rejects(sendAcademyMail(bad,'Offer','Test',{env,createTransport}),/Invalid Academy email/);
  }
  await assert.rejects(sendAcademyMail('learner@example.test','Offer','Test',{
    env,createTransport:()=>({sendMail:async()=>({accepted:[],rejected:['learner@example.test']})}),
  }),/was not accepted/);
  await sendAcademyMail('learner@example.test','Offer','Test',{
    env:{...env,PAI_ACADEMY_REPLY_TO:undefined,PAI_SMTP_PORT:'465'},createTransport,
  });
  assert.equal(call.opts.secure,true);
  assert.equal(call.message.replyTo,undefined);
});
