import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import nodemailer from "nodemailer";
import { createStore } from "../node-common.js";
import { dispatchAttendanceSummaries, reportFrom, reportTo } from "../attendance-summary-mail.js";
import { smtpFixture } from "./smtp-fixture.mjs";

export const fixtureMailEnvironment = {
  PAI_ATTENDANCE_SUMMARY_ENABLED: "true",
  PAI_ATTENDANCE_SUMMARY_MAILBOX_VERIFIED: "true",
  PAI_ATTENDANCE_SUMMARY_TO: "prayerarmyinternational@gmail.com",
  PAI_MAIL_FROM: "info@prayerarmyinternational.com",
  PAI_SMTP_USER: "info@prayerarmyinternational.com",
  PAI_SMTP_PASS: "loopback-fixture-only",
  PAI_SMTP_HOST: "127.0.0.1",
  PAI_SMTP_PORT: "587",
};

export async function runAttendanceSummaryIntegration({ church, db, roles, database, dbConfig }) {
  const pool = mysql.createPool({ ...dbConfig, database, timezone: "Z" });
  const store = createStore(pool);
  const smtp = await smtpFixture();
  const transport = nodemailer.createTransport({
    host: "127.0.0.1", port: smtp.port, secure: false, ignoreTLS: true,
    auth: { user: reportFrom, pass: fixtureMailEnvironment.PAI_SMTP_PASS },
  });
  const all = "/attendance-summary-mail";
  const configure = (enabled, opts = {}) => church(all, { method: "PUT", body: { enabled }, ...opts });
  const service = async (title) => (await church("/sessions", {
    method: "POST", body: {
      title, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 60 * 60e3).toISOString(),
    },
  })).data.session;
  const move = async (id, state) => {
    const path = "/sessions/" + id;
    return church(path + "/state", {
      method: "POST", body: { state, version: (await church(path)).data.session.version },
    });
  };
  const outbox = async (id) =>
    (await db.execute("SELECT status,attempts,snapshot,outcome FROM church_attendance_summary_outbox WHERE session_id=?", [id]))[0][0];
  const dispatch = (extra = {}) => dispatchAttendanceSummaries(store, { env: fixtureMailEnvironment, transport, ...extra });
  try {
    const settings = (await church(all)).data;
    assert.equal(settings.ready, true); assert.equal(settings.enabled, false);
    await church(all, { cookie: roles.registrar, expected: 403 });
    await configure(true, { cookie: "", expected: 401 });
    await configure(true, { origin: "https://cross-site.example.test", expected: 403 });
    await configure(true, { body: { enabled: true, to: "attacker@example.test" }, expected: 400 });
    const baseline = await service("Disabled default fixture");
    await move(baseline.id, "open"); await move(baseline.id, "closed");
    assert.equal(await outbox(baseline.id), undefined);
    assert.equal(smtp.messages.length, 0);
    await configure(true);
    const sample = await service("Synthetic private-looking title, not included");
    await move(sample.id, "open");
    assert.equal(await outbox(sample.id), undefined);
    const [[person]] = await db.execute("SELECT member_id FROM church_roster WHERE session_id=? LIMIT 1", [sample.id]);
    assert.ok(person);
    await db.execute("INSERT INTO church_attendance(session_id,member_id,status,recorded_by,recorded_at) VALUES (?,?,'late','fixture',UTC_TIMESTAMP())",
      [sample.id, person.member_id]);
    const [[device]] = await db.execute("SELECT id FROM church_gate_managed_devices LIMIT 1");
    const arrival = randomUUID();
    await db.execute(
      `INSERT INTO church_gate_managed_arrivals(id,session_id,window_id,device_id,request_id,identity_digest,display_name,phone_last4,declared_kind,headcount,arrived_at)
       VALUES (?,?,?,?,?,?,?,'0101','visitor',4,UTC_TIMESTAMP())`,
      [arrival,sample.id,randomUUID(),device.id,randomUUID(),"f".repeat(64),"Private sample name—not mailed"]);
    await db.execute("INSERT INTO church_gate_arrival_breakdown(arrival_id,adult_men,adult_women,children,unspecified) VALUES (?,1,1,2,0)", [arrival]);
    await move(sample.id, "closed");
    const queued = await outbox(sample.id);
    assert.equal(queued.status, "pending"); assert.equal(smtp.messages.length, 0);
    const snapshot = JSON.parse(queued.snapshot);
    assert.equal(snapshot.late, 1); assert.equal(snapshot.headcount, 4); assert.equal(snapshot.children, 2);
    assert.match(snapshot.closed_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.doesNotMatch(queued.snapshot, /Private sample|0101|Synthetic|address|member_id/);
    await move(sample.id, "open"); await move(sample.id, "closed");
    assert.deepEqual(await outbox(sample.id), queued);
    const disabled = await dispatch({ env: { ...fixtureMailEnvironment, PAI_ATTENDANCE_SUMMARY_MAILBOX_VERIFIED: "false" } });
    assert.equal(disabled.sent, 0); assert.equal(await outbox(sample.id).then(r => r.status), "pending");
    await Promise.all([dispatch(), dispatch()]);
    assert.equal(smtp.messages.length, 1);
    const message = smtp.messages[0];
    assert.match(message, /From: Prayer Army International <info@prayerarmyinternational.com>/);
    assert.match(message, /To: prayerarmyinternational@gmail.com/);
    assert.match(message, /Content-Type: application\/pdf/);
    assert.match(message, /filename=Prayer-Army-Attendance-Summary.pdf/);
    assert.doesNotMatch(message, /Synthetic private|Private sample name|0101/);
    assert.equal((await outbox(sample.id)).status, "sent");

    const cancel = await service("Cancelled fixture"); await move(cancel.id, "open"); await move(cancel.id, "cancelled");
    assert.equal(await outbox(cancel.id), undefined);
    const retry = await service("Retry fixture"); await move(retry.id, "open"); await move(retry.id, "closed");
    await dispatch({ transport: { sendMail: async () => { throw Object.assign(new Error("fixture"),{ command:"RCPT TO", responseCode:451 }); } } });
    assert.equal((await outbox(retry.id)).status, "pending");
    assert.equal(smtp.messages.length, 1);
    await db.execute("UPDATE church_attendance_summary_outbox SET next_attempt_at=UTC_TIMESTAMP() WHERE session_id=?", [retry.id]);
    await dispatch();
    assert.equal((await outbox(retry.id)).attempts, 2);
    assert.equal((await outbox(retry.id)).status, "sent");

    const unknown = await service("Unknown outcome fixture"); await move(unknown.id, "open"); await move(unknown.id, "closed");
    await dispatch({ transport: { sendMail: async () => { throw Object.assign(new Error("fixture"),{ command:"DATA", code:"ETIMEDOUT" }); } } });
    assert.equal((await outbox(unknown.id)).status, "uncertain");
    await dispatch();
    assert.equal(smtp.messages.length, 2);
    const crashed = await service("Stale claim fixture"); await move(crashed.id, "open"); await move(crashed.id, "closed");
    await db.execute("UPDATE church_attendance_summary_outbox SET status='sending',claimed_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 20 MINUTE) WHERE session_id=?", [crashed.id]);
    await dispatch();
    assert.equal((await outbox(crashed.id)).status, "uncertain");
    assert.equal(smtp.messages.length, 2);
    const pending = await service("Disable queued fixture"); await move(pending.id, "open"); await move(pending.id, "closed");
    await configure(false);
    assert.equal((await outbox(pending.id)).status, "cancelled");
    await dispatch(); assert.equal(smtp.messages.length, 2);
  } finally { transport.close(); await smtp.close(); await pool.end(); }
}
