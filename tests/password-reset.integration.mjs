import assert from "node:assert/strict";
import { createHash, randomBytes, scryptSync } from "node:crypto";
import mysql from "mysql2/promise";
import nodemailer from "nodemailer";
import { createStore } from "../node-common.js";
import { dispatchPasswordResetMail, passwordResetPreflight } from "../public-password-reset.js";
import { smtpFixture } from "./smtp-fixture.mjs";

export const resetFixtureEnv = {
  NODE_ENV: "test",
  PAI_PUBLIC_ACCOUNTS_ENABLED: "true",
  PAI_PASSWORD_RESET_ENABLED: "true",
  PAI_PASSWORD_RESET_SMTP_VERIFIED: "true",
  PAI_PASSWORD_RESET_TOKEN_SECRET: randomBytes(32).toString("hex"),
  PAI_SMTP_HOST: "127.0.0.1",
  PAI_SMTP_PORT: "587",
  PAI_SMTP_USER: "reset-fixture@example.test",
  PAI_SMTP_PASS: "local-sink-only",
  PAI_MAIL_FROM: "reset-fixture@example.test",
  PAI_PUBLIC_BASE_URL: "https://staging.example.test",
};
export async function runPasswordResetIntegration({ call, church, db, database, dbConfig }) {
  const pool = mysql.createPool({ ...dbConfig, database, timezone: "Z" });
  const smtp = await smtpFixture();
  const transport = nodemailer.createTransport({
    host:"127.0.0.1",port:smtp.port,secure:false,ignoreTLS:true,
    auth:{user:resetFixtureEnv.PAI_SMTP_USER,pass:resetFixtureEnv.PAI_SMTP_PASS},
  });
  assert.deepEqual(await passwordResetPreflight(createStore(pool),resetFixtureEnv),{configured:true,migrationReady:true});
  const worker = (env=resetFixtureEnv) => dispatchPasswordResetMail(createStore(pool),{env,transport});
  const old = "old-staging-account-password", changed = "updated-staging-account-password";
  const fixture = async (name, role, verify=true, status="active") => {
    const email=name+"@example.test", salt=randomBytes(16).toString("hex");
    const hash="scrypt:"+salt+":"+scryptSync(old,salt,64).toString("hex");
    const [created]=await db.execute("INSERT INTO public_accounts(email,password_hash,display_name,status,email_verified_at) VALUES (?,?,?,?,?)",[email,hash,name,status,verify?new Date():null]);
    await db.execute("INSERT INTO public_account_roles(account_id,role) VALUES (?,?)",[created.insertId,role]);
    return {email,id:created.insertId};
  };
  const base = "/api/public/password-reset";
  const request = (email,opts={}) => call(base+"/request",{method:"POST",body:{email},expected:202,...opts});
  const complete = (token,password=changed,expected=200) => call(base+"/complete",{method:"POST",body:{token,password},expected});
  const login = (email,password=old,expected=200) => call("/api/public/login",{method:"POST",body:{email,password},expected});
  const toCookie = result => result.response.headers.get("set-cookie")?.split(";")[0];
  const me = (cookie,expected) => call("/api/public/me",{cookie,expected});
  const queued = async id => (await db.execute(`SELECT o.status,o.recipient_digest,t.token_hash,
    TIMESTAMPDIFF(SECOND,t.created_at,t.expires_at) AS lifetime,o.request_id
    FROM public_password_reset_outbox o JOIN public_auth_tokens t ON t.id=o.token_id WHERE t.account_id=?`,[id]))[0];
  function messageLink(text) {
    const decoded = text.replace(/=\n/g,"").replace(/=([A-F0-9]{2})/g,(_,byte)=>String.fromCharCode(parseInt(byte,16)));
    return decoded.match(/https:\/\/staging\.example\.test\/reset-password#token=([A-Za-z0-9_-]{43})/)?.[1];
  }
  try {
    const member=await fixture("reset-member", "member");
    const student=await fixture("reset-student", "student");
    const unverified=await fixture("reset-unverified", "member",false);
    const blogger=await fixture("reset-blogger", "blogger");
    const pending=await fixture("reset-pending", "student",true,"pending");
    assert.deepEqual((await call(base+"/status")).data,{available:true});
    const changeUser=await fixture("change-member","member");
    const otherChange=await fixture("change-student","student");
    const changeCookie=toCookie(await login(changeUser.email));
    const changeAnother=toCookie(await login(changeUser.email));
    const change=(cookie,body,expected)=>call("/api/public/password-change",{method:"POST",cookie,body,expected});
    await change(undefined,{currentPassword:old,password:changed},401);
    await change(changeCookie,{currentPassword:"incorrect-password",password:changed},401);
    await change(changeCookie,{currentPassword:old,password:old},400);
    await change(changeCookie,{currentPassword:old,password:changed,accountId:otherChange.id},200);
    await me(changeCookie,401); await me(changeAnother,401);
    await login(changeUser.email,old,401); await login(changeUser.email,changed,200);
    await login(otherChange.email,old,200);
    const signinCookie=toCookie(await login(member.email));
    const anotherDevice=toCookie(await login(member.email));
    await request(member.email,{expected:403,origin:"https://other.example.test"});
    const responses=await Promise.all([request(member.email),request(member.email),request(student.email),
      request(unverified.email),request(blogger.email),request(pending.email),request("church-owner@example.test"),request("missing@example.test")]);
    responses.forEach(r=>assert.deepEqual(r.data,responses[0].data));
    const before=await queued(member.id);
    assert.equal(before.length,1);
    assert.equal(before[0].lifetime,1800);
    assert.equal((await queued(student.id)).length,1);
    assert.equal((await queued(unverified.id)).length,0);
    assert.equal((await queued(blogger.id)).length,0);
    assert.equal((await queued(pending.id)).length,0);
    assert.equal(smtp.messages.length,0);
    await worker({...resetFixtureEnv,PAI_PASSWORD_RESET_SMTP_VERIFIED:"false"});
    assert.equal(smtp.messages.length,0);
    await Promise.all([worker(),worker()]);
    assert.equal(smtp.messages.length,2);
    const memberMail=smtp.messages.find(m=>m.includes(member.email));
    const studentMail=smtp.messages.find(m=>m.includes(student.email));
    const token=messageLink(memberMail), studentToken=messageLink(studentMail);
    assert.ok(token&&studentToken);
    assert.ok(before[0].token_hash.equals(createHash("sha256").update(token).digest()));
    assert.ok(!JSON.stringify(before).includes(token));
    assert.ok(!JSON.stringify(before).includes(member.email));
    assert.doesNotMatch(memberMail,/reset-password\?token/);
    await complete("x".repeat(43),changed,400);
    await complete(token,"short",400);
    await me(signinCookie,200);
    const raced = await Promise.all([complete(token,changed,[200,400]),complete(token,changed,[200,400]),login(member.email,old,[200,401])]);
    assert.equal(raced.slice(0,2).filter(r=>r.response.ok).length,1);
    const preResetRace=toCookie(raced[2]);
    if (preResetRace) await me(preResetRace,401);
    await me(signinCookie,401);
    await me(anotherDevice,401);
    await complete(token,changed,400);
    await login(member.email,old,401);
    await me(toCookie(await login(member.email,changed)),200);
    await db.execute("UPDATE public_auth_tokens SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE account_id=? AND purpose='reset_password'",[student.id]);
    await complete(studentToken,changed,400);
    await me(toCookie(await login(student.email,old)),200);
    await call("/api/admin/session",{cookie:signinCookie,expected:401});
    const page=await call("/reset-password");
    assert.match(page.response.headers.get("content-security-policy"),/default-src 'none'/);
    assert.equal(page.response.headers.get("referrer-policy"),"no-referrer");
    await call("/public-password-reset.js",{expected:404});
    // Exhaust the durable reset-request IP allowance, always preserving the generic receipt.
    const blocked=await fixture("reset-rate-limited","member");
    for(let i=0;i<20;i++) assert.deepEqual((await request("rate-unknown-"+i+"@example.test")).data,responses[0].data);
    assert.deepEqual((await request(blocked.email)).data,responses[0].data);
    assert.equal((await queued(blocked.id)).length,0);

  } finally { transport.close();await smtp.close();await pool.end(); }
}
