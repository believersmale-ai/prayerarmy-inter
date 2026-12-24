import { randomUUID, randomInt, createHash, createHmac, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { check, createStore, route, validEmail } from "./node-common.js";
import { publicMailOrigin } from "./public-mail-origin.js";

const generic = { message: "If an eligible account uses that email address, a reset link will be sent. Check your inbox and spam folder." };
const invalid = "This reset link is invalid or expired. Request a new one.";
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const eligible = "a.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS (SELECT 1 FROM public_account_roles r WHERE r.account_id=a.id AND r.role IN ('member','student'))";
const normalize = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const digest = value => createHash("sha256").update(value).digest();
const keyed = (env, purpose, value) => createHmac("sha256", Buffer.from(env.PAI_PASSWORD_RESET_TOKEN_SECRET, "hex")).update(purpose + ":" + value);
const mailToken = (env, id) => keyed(env, "prayer-army/public-reset-token/v1",id).digest("base64url");
const emailKey = (env, value) => keyed(env, "prayer-army/public-reset-email/v1", normalize(value)).digest("hex");
const smtpPort = env => Number(env.PAI_SMTP_PORT || 587);
// Share the official-origin policy with verification/admissions. Recovery is
// stricter: only either official HTTPS host, or an explicit synthetic fixture.
function passwordResetOrigin(env) {
  const base=publicMailOrigin(env);
  const official=base.origin==="https://prayerarmyinternational.com" || base.origin==="https://www.prayerarmyinternational.com";
  if (!official && !(env.NODE_ENV==="test" && base.hostname.endsWith(".example.test") && !base.port)) {
    throw Error("Password recovery requires an official HTTPS origin");
  }
  return base;
}
export function passwordResetLink(token,env=process.env) {
  if(!tokenPattern.test(token)) throw Error("Invalid reset token");
  const link=new URL("/reset-password",passwordResetOrigin(env));
  link.hash="token="+token;
  return link;
}
export async function passwordResetPreflight(store,env=process.env) {
  if(!passwordResetReady(env)) return {configured:false,migrationReady:false};
  // Read only deployment metadata; do not touch accounts, queue or SMTP.
  const row=await store.one("SELECT COUNT(DISTINCT table_name) AS present FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('public_auth_tokens','public_password_reset_outbox','public_password_reset_limits')");
  return {configured:true,migrationReady:Number(row?.present)===3};
}
export function passwordResetReady(env = process.env) {
  if (env.PAI_PUBLIC_ACCOUNTS_ENABLED !== "true" || env.PAI_PASSWORD_RESET_ENABLED !== "true" ||
    env.PAI_PASSWORD_RESET_SMTP_VERIFIED !== "true" || !/^[a-f\d]{64}$/i.test(env.PAI_PASSWORD_RESET_TOKEN_SECRET || "") ||
    !env.PAI_SMTP_HOST || !env.PAI_SMTP_USER || !env.PAI_SMTP_PASS || !validEmail(env.PAI_MAIL_FROM || "") ||
    ![465,587].includes(smtpPort(env))) return false;
  try { passwordResetOrigin(env); return true; } catch { return false; }
}
function requestBoundary(req) {
  check(process.env.NODE_ENV !== "production" || req.secure, 403, "HTTPS is required");
  check(req.is("application/json"), 400, "Send a JSON request");
}
function inFlightGuard(req, res, next) {
  res.set("Referrer-Policy", "no-referrer");
  if (!passwordResetReady()) return res.status(404).json({ error: "Password reset is unavailable" });
  next();
}
const verifiedAccount = `SELECT a.id,a.email FROM public_accounts a WHERE ${eligible}`;
export function registerPasswordReset(router, db, { passwordHash, clearSessionCookie }) {
  const { one, query, transaction, rate } = createStore(db);
  router.get("/password-reset/status", (_req, res) => res.json({ available: passwordResetReady() }));
  router.post("/password-reset/request", inFlightGuard, route(async (req, res) => {
    requestBoundary(req);
    const finishAt = Date.now() + randomInt(200, 275);
    const email = normalize(req.body?.email);
    try {
      await rate(req, "public_reset_request", 15, 900);
      if (email.length <= 254 && validEmail(email)) {
        const env = process.env, identity = emailKey(env,email);
        await transaction(async (c) => {
          await query("INSERT IGNORE INTO public_password_reset_limits(email_key,next_allowed) VALUES (?,UTC_TIMESTAMP())", [identity], c);
          const throttle = await one("SELECT next_allowed>UTC_TIMESTAMP() AS cooling FROM public_password_reset_limits WHERE email_key=? FOR UPDATE", [identity], c);
          if (Number(throttle.cooling)) return;
          await query("UPDATE public_password_reset_limits SET next_allowed=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE) WHERE email_key=?", [identity], c);
          const account = await one(verifiedAccount + " AND a.email=? FOR UPDATE", [email], c);
          if (!account) return;
          const active = await one("SELECT id FROM public_auth_tokens WHERE account_id=? AND purpose='reset_password' AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1",
            [account.id], c);
          if (active) return; // Do not invalidate a link which is already outstanding.
          const id = randomUUID();
          const saved = await query("INSERT INTO public_auth_tokens(account_id,token_hash,purpose,expires_at) VALUES (?,?,'reset_password',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE))",
            [account.id,digest(mailToken(env,id))], c);
          await query("INSERT INTO public_password_reset_outbox(request_id,token_id,recipient_digest,next_attempt_at,created_at) VALUES (?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())",
            [id,saved.insertId,emailKey(env,account.email)], c);
        });
      }
    } catch (error) {
      // Return the same receipt for unknown account, cooldown, rate limit or a
      // transient queue failure; leave any operational diagnosis in private logs.
      if (error.status !== 429) console.error("Password reset request failed", error.code || error.name);
    }
    await new Promise(resolve => setTimeout(resolve, Math.max(0, finishAt-Date.now())));
    res.status(202).json(generic);
  }));
  router.post("/password-reset/complete", inFlightGuard, route(async (req, res) => {
    requestBoundary(req);
    await rate(req, "public_reset_complete", 30, 900);
    const { token, password } = req.body || {};
    check(typeof token === "string" && tokenPattern.test(token), 400, invalid);
    check(typeof password === "string" && password.length >= 12 && password.length <= 128, 400, "Use a password of 12 to 128 characters");
    const tokenHash = digest(token);
    const target = await one("SELECT t.account_id FROM public_auth_tokens t JOIN public_password_reset_outbox o ON o.token_id=t.id WHERE t.token_hash=? AND t.purpose='reset_password' AND t.consumed_at IS NULL AND t.expires_at>UTC_TIMESTAMP()", [tokenHash]);
    check(target, 400, invalid);
    const nextHash = await passwordHash(password);
    await transaction(async (c) => {
      // Same lock order as the sign-in commitment: account first, then credentials.
      const account = await one(verifiedAccount + " AND a.id=? FOR UPDATE", [target.account_id], c);
      check(account, 400, invalid);
      const valid = await one("SELECT t.id,o.recipient_digest FROM public_auth_tokens t JOIN public_password_reset_outbox o ON o.token_id=t.id WHERE t.token_hash=? AND t.account_id=? AND t.purpose='reset_password' AND t.consumed_at IS NULL AND t.expires_at>UTC_TIMESTAMP() FOR UPDATE",
        [tokenHash,account.id], c);
      check(valid && valid.recipient_digest===emailKey(process.env,account.email), 400, invalid);
      await query("UPDATE public_accounts SET password_hash=? WHERE id=?", [nextHash,account.id], c);
      await query("UPDATE public_auth_tokens SET consumed_at=UTC_TIMESTAMP() WHERE account_id=? AND purpose IN ('session','reset_password') AND consumed_at IS NULL", [account.id], c);
      await query("INSERT INTO public_audit_events(actor_account_id,action,subject_type,subject_id,created_at) VALUES (?,'password_reset','public_account',?,UTC_TIMESTAMP())",
        [account.id,String(account.id)], c);
    });
    clearSessionCookie(req,res);
    res.json({ success: true });
  }));
}

const smtp = env => nodemailer.createTransport({
  host:env.PAI_SMTP_HOST, port:smtpPort(env), secure:smtpPort(env)===465, requireTLS:smtpPort(env)!==465,
  auth:{user:env.PAI_SMTP_USER,pass:env.PAI_SMTP_PASS}, connectionTimeout:5000, greetingTimeout:5000, socketTimeout:12000,
  disableFileAccess:true, disableUrlAccess:true,
});
const knownPreData = new Set(["CONN", "EHLO", "HELO", "STARTTLS", "AUTH", "AUTH PLAIN", "AUTH LOGIN", "MAIL FROM", "RCPT TO"]);
export async function dispatchPasswordResetMail(store, { env = process.env, transport } = {}) {
  const result = { sent: 0, pending: 0, failed: 0, expired: 0, uncertain: 0 };
  if (!passwordResetReady(env)) return result;
  const { query, one, transaction } = store;
  // Interrupted after SMTP submission is ambiguous. No auto-replay.
  result.uncertain += Number((await query("UPDATE public_password_reset_outbox SET status='uncertain',outcome='worker_interrupted' WHERE status='sending' AND claimed_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 MINUTE)")).affectedRows);
  result.expired += Number((await query(`UPDATE public_password_reset_outbox o JOIN public_auth_tokens t ON t.id=o.token_id
    SET o.status='expired',o.outcome='link_inactive' WHERE o.status='pending'
      AND (t.expires_at<=UTC_TIMESTAMP() OR t.consumed_at IS NOT NULL)`)).affectedRows);
  await query("DELETE FROM public_password_reset_limits WHERE next_allowed<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY) LIMIT 500");
  // Purge only expired reset credentials/mail metadata, never other token types.
  await query("DELETE FROM public_auth_tokens WHERE purpose='reset_password' AND expires_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) LIMIT 500");
  const mail = transport || smtp(env);
  for (let i = 0; i < 5; i++) {
    const r = await transaction(async (c) => {
      // Do not acquire the account lock here: reset/auth take account first.
      const row = await one(`SELECT request_id,token_id,recipient_digest,attempts FROM public_password_reset_outbox
        WHERE status='pending' AND next_attempt_at<=UTC_TIMESTAMP() ORDER BY next_attempt_at,request_id LIMIT 1 FOR UPDATE`, [], c);
      if (!row) return null;
      const claim = randomUUID();
      await query("UPDATE public_password_reset_outbox SET status='sending',claim_id=?,claimed_at=UTC_TIMESTAMP(),attempts=attempts+1 WHERE request_id=?",
        [claim,row.request_id], c);
      return { ...row, claim, attempts:Number(row.attempts)+1 };
    });
    if (!r) break;
    const mark = async (state, outcome) => {
      const resultUpdate = await query(`UPDATE public_password_reset_outbox SET status=?,outcome=?,
        next_attempt_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 60 SECOND) WHERE request_id=? AND claim_id=? AND status='sending'`,
        [state,outcome,r.request_id,r.claim]);
      if (resultUpdate.affectedRows) result[state]++;
    };
    const account = await one(`SELECT a.email,t.token_hash FROM public_auth_tokens t JOIN public_accounts a ON a.id=t.account_id
      WHERE t.id=? AND t.purpose='reset_password' AND t.expires_at>DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 MINUTE)
      AND t.consumed_at IS NULL AND ${eligible}`, [r.token_id]);
    const token = mailToken(env,r.request_id);
    if (!account || emailKey(env,account.email)!==r.recipient_digest || !timingSafeEqual(digest(token),account.token_hash)) {
      await mark("expired","link_inactive");
      continue;
    }
    // Build from a canonical configured HTTPS origin only; the raw credential is
    // never part of any path/query that reaches HTTP access logs or Referrers.
    const link = passwordResetLink(token,env);
    try {
      const info = await mail.sendMail({
        from:env.PAI_MAIL_FROM, to:account.email,
        messageId:`<public-reset-${r.request_id}@${link.hostname}>`,
        subject:"Reset your Prayer Army International password",
        text:`To change your Prayer Army International password, open this one-time link within 30 minutes:\n\n${link.href}\n\nIf you did not request a password reset, you can ignore this email. Your password will not change unless this link is used.`,
      });
      await mark(info?.accepted?.length===1 && normalize(info.accepted[0])===normalize(account.email) ? "sent" : "uncertain",
        info?.accepted?.length===1 && normalize(info.accepted[0])===normalize(account.email) ? "smtp_accepted" : "acceptance_unknown");
    } catch (error) {
      const pre = knownPreData.has(String(error.command||"").toUpperCase()), code = Number(error.responseCode || 0);
      if (pre && code >= 500 && code < 600) await mark("failed","smtp_rejected");
      else if (pre && code >= 400 && code < 500) await mark(r.attempts < 2 ? "pending" : "failed","smtp_temporary");
      else await mark("uncertain","acceptance_unknown");
    }
  }
  return result;
}
