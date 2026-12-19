import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { check, object, route } from "./node-common.js";
import { attendanceSummaryPdf, reportText } from "./attendance-summary-pdf.js";

export const reportFrom = "info@prayerarmyinternational.com";
export const reportTo = "prayerarmyinternational@gmail.com";
const key = "attendanceSummaryMailEnabled";
const settingsId = "00000000-0000-4000-8000-000000000002";
const maximumAttempts = 3;
const outbox = "church_attendance_summary_outbox";
const safeCodes = new Set(["ECONNECTION", "ECONNRESET", "ETIMEDOUT", "ESOCKET", "EDNS"]);
const beforeData = new Set(["CONN", "EHLO", "HELO", "STARTTLS", "AUTH", "AUTH PLAIN", "AUTH LOGIN", "MAIL FROM", "RCPT TO"]);

export function attendanceSummaryReady(env = process.env) {
  const port = Number(env.PAI_SMTP_PORT || 587);
  return env.PAI_ATTENDANCE_SUMMARY_ENABLED === "true" &&
    env.PAI_ATTENDANCE_SUMMARY_MAILBOX_VERIFIED === "true" &&
    env.PAI_ATTENDANCE_SUMMARY_TO === reportTo &&
    env.PAI_MAIL_FROM === reportFrom && env.PAI_SMTP_USER === reportFrom &&
    Boolean(env.PAI_SMTP_HOST && env.PAI_SMTP_PASS) &&
    [465, 587].includes(port);
}

export function createAttendanceSummary(store, { env = process.env } = {}) {
  const { query, one, config, updateConfig, transaction } = store;
  const ready = () => attendanceSummaryReady(env);
  const enabled = async () => ready() && (await config())[key] === true;
  const overview = async () => {
    const configuredEnabled = (await config())[key] === true;
    const delivery = await query(`SELECT status,COUNT(*) AS n FROM ${outbox} GROUP BY status`);
    return {
      enabled: configuredEnabled && ready(), configured_enabled: configuredEnabled, ready: ready(), from: reportFrom, to: reportTo,
      statuses: Object.fromEntries(delivery.map(row => [row.status, Number(row.n)])),
    };
  };
  const register = ({ admin, permit, audit }) => {
    const owner = route(async (req, res, next) => {
      res.set("Cache-Control", "no-store");
      check(req.staff?.via === "account", 403, "Use your named Owner account");
      next();
    });
    admin.get("/attendance-summary-mail", permit("security"), owner, route(async (_req, res) => {
      res.json(await overview());
    }));
    admin.put("/attendance-summary-mail", permit("security"), owner, route(async (req, res) => {
      check(req.is("application/json"), 400, "Send JSON settings");
      const b = object(req.body);
      check(Object.keys(b).length === 1 && typeof b.enabled === "boolean", 400, "Only delivery enablement can be changed");
      check(!b.enabled || ready(), 409, "The verified church mailbox and fixed recipient must be configured by the host first");
      await transaction(async (c) => {
        await updateConfig({ [key]: b.enabled }, c);
        if (!b.enabled) {
          await query(`UPDATE ${outbox} SET status='cancelled',outcome='disabled_by_owner' WHERE status='pending'`, [], c);
        }
        await audit(req, "attendance_mail", settingsId, b.enabled ? "attendance_mail.enabled" : "attendance_mail.disabled", ["enabled"], c);
      });
      res.json(await overview());
    }));
  };
  const enqueueClosed = async (service, c) => {
    if (!ready()) return false;
    // Use a current locking read so an owner disablement and a close cannot race.
    const settings = await one("SELECT data FROM node_config WHERE id=1 FOR UPDATE", [], c);
    if (JSON.parse(settings.data)[key] !== true) return false;
    if (await one(`SELECT session_id FROM ${outbox} WHERE session_id=?`, [service.id], c)) return false;
    const roster = await one(
      "SELECT COALESCE(SUM(status='present'),0) present,COALESCE(SUM(status='late'),0) late FROM church_attendance WHERE session_id=?",
      [service.id], c,
    );
    const gate = await one(
      `SELECT COUNT(*) arrivals,SUM(a.headcount) headcount,SUM(b.adult_men) adult_men,SUM(b.adult_women) adult_women,
          SUM(b.children) children,SUM(COALESCE(b.unspecified,a.headcount)) unspecified
        FROM church_gate_managed_arrivals a LEFT JOIN church_gate_arrival_breakdown b ON b.arrival_id=a.id
        WHERE a.session_id=?`, [service.id], c,
    );
    const official = await one("SELECT updated_at AS closed_at FROM church_sessions WHERE id=?", [service.id], c);
    const count = value => Number(value || 0);
    const snapshot = {
      starts_at: new Date(service.starts_at).toISOString(),
      closed_at: new Date(official.closed_at).toISOString(),
      present: count(roster.present), late: count(roster.late), guest_count: count(service.guest_count),
      arrivals: count(gate.arrivals), headcount: count(gate.headcount), adult_men: count(gate.adult_men),
      adult_women: count(gate.adult_women), children: count(gate.children), unspecified: count(gate.unspecified),
    };
    await query(`INSERT INTO ${outbox}(session_id,snapshot,status,next_attempt_at,created_at)
      VALUES (?,?,'pending',UTC_TIMESTAMP(),UTC_TIMESTAMP())`, [service.id, JSON.stringify(snapshot)], c);
    return true;
  };
  return { enqueueClosed, register, enabled };
}

export function attendanceTransport(env = process.env) {
  const port = Number(env.PAI_SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: env.PAI_SMTP_HOST, port, secure: port === 465, requireTLS: port === 587,
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 15000,
    auth: { user: env.PAI_SMTP_USER, pass: env.PAI_SMTP_PASS },
    disableUrlAccess: true, disableFileAccess: true,
  });
}

const outcomeFor = (error, attempts) => {
  const code = Number(error?.responseCode || 0), command = String(error?.command || "").toUpperCase();
  // Never infer safety after DATA or when the phase is missing/unknown. A timeout
  // may follow provider acceptance. Only explicit pre-DATA evidence can retry.
  if (beforeData.has(command) && code >= 500 && code < 600) return ["failed", "smtp_rejected_before_data"];
  if (beforeData.has(command) && ((code >= 400 && code < 500) || (command === "CONN" && safeCodes.has(error?.code)))) {
    return attempts < maximumAttempts ? ["pending", "smtp_temporary_before_data"] : ["failed", "smtp_retry_limit"];
  }
  return ["uncertain", "smtp_acceptance_unknown"];
};
export async function dispatchAttendanceSummaries(store, { env = process.env, transport, maxItems = 5 } = {}) {
  const result = { sent: 0, pending: 0, failed: 0, uncertain: 0 };
  if (!attendanceSummaryReady(env)) return result;
  const { query, one, transaction, config } = store;
  if ((await config())[key] !== true) return result;
  // An interrupted sender might already have delivered. Never re-claim its row.
  result.uncertain += Number((await query(`UPDATE ${outbox} SET status='uncertain',outcome='worker_interrupted'
    WHERE status='sending' AND claimed_at<DATE_SUB(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)`)).affectedRows);
  const mail = transport || attendanceTransport(env);
  for (let remaining = Math.min(20, Math.max(0, Number(maxItems) || 0)); remaining > 0; remaining--) {
    const row = await transaction(async (c) => {
      const cfg = await one("SELECT data FROM node_config WHERE id=1 FOR UPDATE", [], c);
      if (JSON.parse(cfg.data)[key] !== true) return null;
      const due = await one(`SELECT session_id,snapshot,attempts FROM ${outbox}
        WHERE status='pending' AND next_attempt_at<=UTC_TIMESTAMP() ORDER BY next_attempt_at,session_id LIMIT 1 FOR UPDATE`, [], c);
      if (!due) return null;
      const claim = randomUUID();
      await query(`UPDATE ${outbox} SET status='sending',claim_id=?,claimed_at=UTC_TIMESTAMP(),attempts=attempts+1 WHERE session_id=?`,
        [claim, due.session_id], c);
      return { ...due, claim, attempts: Number(due.attempts)+1 };
    });
    if (!row) break;
    const mark = async (status, outcome) => {
      const seconds = row.attempts === 1 ? 60 : 300;
      const update = await query(`UPDATE ${outbox}
        SET status=?,outcome=?,next_attempt_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND),
          sent_at=IF(?='sent',UTC_TIMESTAMP(),sent_at)
        WHERE session_id=? AND claim_id=? AND status='sending'`, [status,outcome,seconds,status,row.session_id,row.claim]);
      if (update.affectedRows) result[status]++;
    };
    let snapshot, pdf;
    try {
      snapshot = JSON.parse(row.snapshot);
      pdf = await attendanceSummaryPdf(snapshot);
    } catch {
      await mark("failed", "attachment_preparation");
      continue;
    }
    try {
      const info = await mail.sendMail({
        from: { name: "Prayer Army International", address: reportFrom }, to: reportTo,
        envelope: { from: reportFrom, to: [reportTo] },
        subject: "Prayer Army International | Attendance summary",
        messageId: `<attendance-${row.session_id}@prayerarmyinternational.com>`,
        text: reportText(snapshot),
        attachments: [{ filename: "Prayer-Army-Attendance-Summary.pdf", content: pdf, contentType: "application/pdf" }],
      });
      if (info.accepted?.length === 1 && String(info.accepted[0]).toLowerCase() === reportTo) {
        await mark("sent", "smtp_accepted");
      } else {
        await mark("uncertain", "smtp_acceptance_unknown");
      }
    } catch (error) {
      await mark(...outcomeFor(error, row.attempts));
    }
  }
  return result;
}
