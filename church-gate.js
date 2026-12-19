import { Router } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { check, hash, object, route } from "./node-common.js";

export const gateEnabled = () => process.env.PAI_CHURCH_GATE_ENABLED === "true";
const envelope = { message: "Check-in received. Welcome!" };
const unavailable = "This kiosk is not available. Ask an attendant to reconnect it.";
const idPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const token = () => randomBytes(32).toString("base64url");
export const normalizedName = (name) => name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
export const canonicalGatePhone = (value) => {
  if (typeof value !== "string" || value.length > 40 || !/^\+?[\d(). -]+$/.test(value.trim())) return "";
  const input = value.trim();
  const digits = input.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits) && !input.startsWith("+")) return "233" + digits.slice(1);
  if (digits.startsWith("233")) return /^233\d{9}$/.test(digits) ? digits : "";
  return input.startsWith("+") && /^[1-9]\d{8,14}$/.test(digits) ? digits : "";
};
export const parseGateArrival = (b) => {
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/gu, " ") : "";
  check(name.length >= 2 && name.length <= 160 && /\p{L}/u.test(name) && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name), 400, "Enter your name");
  const phone = canonicalGatePhone(b.phone);
  check(phone, 400, "Enter a Ghanaian phone number or an international number starting with +");
  check(["member", "visitor"].includes(b.kind), 400, "Choose Member or Visitor");
  check(Number.isInteger(b.group_size) && b.group_size >= 1 && b.group_size <= 20, 400, "Group size must be from 1 to 20");
  check(typeof b.request_id === "string" && idPattern.test(b.request_id), 400, "Invalid check-in request");
  return { name, phone, kind: b.kind, requestId: b.request_id.toLowerCase(), size: b.group_size };
};
export function classifyGateArrival(arrival, candidates) {
  if (!candidates.length) return { status: arrival.kind === "visitor" ? "visitor" : "review", memberId: null };
  if (candidates.length > 1 || arrival.kind !== "member") return { status: "review", memberId: null };
  const m = candidates[0];
  const matches = [m.first_name, m.preferred_name].filter(Boolean).some(
    (first) => normalizedName([first, m.last_name].filter(Boolean).join(" ")) === normalizedName(arrival.name),
  );
  return matches ? { status: "matched", memberId: m.id } : { status: "review", memberId: null };
}

export function createChurchGate(store, { admin, permit, idOf, audit, transaction, pageOf, view }) {
  const { one, query, rate } = store;
  const gate = Router();
  const feature = route(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    check(gateEnabled(), 404, "Not found");
    check(process.env.NODE_ENV !== "production" || req.secure, 403, "HTTPS is required");
    next();
  });
  const namedStaff = route(async (req, _res, next) => {
    check(req.staff?.via === "account", 403, "Sign in with a named staff account to use gate attendance");
    next();
  });
  const session = (id, c) => one(
    "SELECT id,title,location,state,ends_at>UTC_TIMESTAMP() AS ongoing FROM church_sessions WHERE id=? FOR UPDATE",
    [id], c,
  );
  const device = (id, sessionId, digestColumn, digest, c) => one(
    `SELECT id,session_id,paired_at,revoked_at,setup_expires_at>UTC_TIMESTAMP() AS setup_valid,expires_at>UTC_TIMESTAMP() AS valid FROM church_gate_devices WHERE id=? AND session_id=? AND ${digestColumn}=? FOR UPDATE`,
    [id, sessionId, digest], c,
  );
  admin.post("/sessions/:id/gate-devices", feature, permit("attendance_manage"), namedStaff, route(async (req, res) => {
    const sessionId = idOf(req.params.id), id = randomUUID(), setup = token();
    await transaction(async (c) => {
      const s = await session(sessionId, c);
      check(s, 404, "Service session not found");
      check(s.state === "open" && Number(s.ongoing), 409, "Open an ongoing service before pairing a device");
      const n = await one("SELECT COUNT(*) AS n FROM church_gate_devices WHERE session_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() AND (paired_at IS NOT NULL OR setup_expires_at>UTC_TIMESTAMP())", [sessionId], c);
      check(Number(n.n) < 5, 409, "Revoke an existing device before pairing another");
      await query("INSERT INTO church_gate_devices(id,session_id,setup_digest,setup_expires_at,expires_at,created_at) SELECT ?,id,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE),LEAST(ends_at,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 12 HOUR)),UTC_TIMESTAMP() FROM church_sessions WHERE id=?", [id, hash(setup), sessionId], c);
      await audit(req, "session", sessionId, "gate.pairing_created", ["device:" + id], c);
    });
    res.status(201).json({ device_id: id, setup_code: setup, setup_valid_for_seconds: 300 });
  }));
  admin.get("/sessions/:id/gate-devices", feature, permit("attendance_manage"), namedStaff, route(async (req, res) => {
    const rows = await query("SELECT id,created_at,paired_at,expires_at,revoked_at FROM church_gate_devices WHERE session_id=? ORDER BY created_at DESC,id LIMIT 50", [idOf(req.params.id)]);
    res.json({ devices: rows.map(view) });
  }));
  admin.delete("/sessions/:id/gate-devices/:device", feature, permit("attendance_manage"), namedStaff, route(async (req, res) => {
    const sid = idOf(req.params.id), did = idOf(req.params.device);
    await transaction(async (c) => {
      check(await session(sid, c), 404, "Service session not found");
      await query("UPDATE church_gate_devices SET revoked_at=COALESCE(revoked_at,UTC_TIMESTAMP()),setup_digest=NULL,token_digest=NULL WHERE id=? AND session_id=?", [did, sid], c);
      await audit(req, "session", sid, "gate.device_revoked", ["device:" + did], c);
    });
    res.json({ revoked: true });
  }));
  admin.get("/sessions/:id/gate-arrivals", feature, permit("attendance_manage"), namedStaff, route(async (req, res) => {
    const sid = idOf(req.params.id), { limit, page } = pageOf(req.query);
    check(await one("SELECT id FROM church_sessions WHERE id=?", [sid]), 404, "Service session not found");
    const rows = await query(`SELECT id,name AS display_name,RIGHT(phone,4) AS phone_last4,declared_kind,group_size AS headcount,match_status AS status,matched_member_id,arrived_at FROM church_gate_arrivals WHERE session_id=? ORDER BY arrived_at DESC,id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, [sid]);
    const total = Number((await one("SELECT COUNT(*) n FROM church_gate_arrivals WHERE session_id=?", [sid])).n);
    res.json({ arrivals: rows.map((row) => ({ ...view(row), headcount: Number(row.headcount) })), total, page, limit });
  }));
  gate.post("/pair", feature, route(async (req, res) => {
    await rate(req, "church_gate_pair", 30, 300);
    const setup = object(req.body).setup_code;
    check(typeof setup === "string" && tokenPattern.test(setup), 401, unavailable);
    const lookup = await one("SELECT id,session_id FROM church_gate_devices WHERE setup_digest=?", [hash(setup)]);
    check(lookup, 401, unavailable);
    const credential = token();
    const details = await transaction(async (c) => {
      const s = await session(lookup.session_id, c);
      const d = await device(lookup.id, lookup.session_id, "setup_digest", hash(setup), c);
      check(s?.state === "open" && Number(s.ongoing) && d && !d.revoked_at && !d.paired_at && Number(d.setup_valid) && Number(d.valid), 401, unavailable);
      await query("UPDATE church_gate_devices SET setup_digest=NULL,token_digest=?,paired_at=UTC_TIMESTAMP() WHERE id=?", [hash(credential), d.id], c);
      return { title: s.title, location: s.location };
    });
    res.json({ device_token: credential, service: details });
  }));
  gate.post("/arrivals", feature, route(async (req, res) => {
    await rate(req, "church_gate_arrivals", 240, 60);
    const auth = req.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    check(auth, 401, unavailable);
    const digest = hash(auth);
    const d = await one("SELECT id,session_id FROM church_gate_devices WHERE token_digest=?", [digest]);
    check(d, 401, unavailable);
    const arrival = parseGateArrival(object(req.body));
    await transaction(async (c) => {
      const s = await session(d.session_id, c);
      const locked = await device(d.id, d.session_id, "token_digest", digest, c);
      check(s?.state === "open" && Number(s.ongoing) && locked?.paired_at && !locked.revoked_at && Number(locked.valid), 401, unavailable);
      const identity = hash(JSON.stringify([s.id, arrival.phone, normalizedName(arrival.name)]));
      if (await one("SELECT id FROM church_gate_arrivals WHERE session_id=? AND (identity_digest=? OR (device_id=? AND request_id=?)) LIMIT 1", [s.id, identity, d.id, arrival.requestId], c)) return;
      const recent = await one("SELECT COUNT(*) n FROM church_gate_arrivals WHERE session_id=? AND arrived_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE)", [s.id], c);
      check(Number(recent.n) < 120, 429, "Check-in is busy. Try again shortly.");
      const local = /^233\d{9}$/.test(arrival.phone) ? "0" + arrival.phone.slice(3) : arrival.phone;
      const candidates = await query("SELECT id,first_name,last_name,preferred_name FROM church_members WHERE membership_status='member' AND archived_at IS NULL AND REGEXP_REPLACE(phone,'[[:space:]().+-]','') IN (?,?) LIMIT 2", [arrival.phone, local], c);
      const match = classifyGateArrival(arrival, candidates);
      await query("INSERT INTO church_gate_arrivals(id,session_id,device_id,request_id,identity_digest,name,phone,declared_kind,group_size,match_status,matched_member_id,arrived_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())", [randomUUID(), s.id, d.id, arrival.requestId, identity, arrival.name, arrival.phone, arrival.kind, arrival.size, match.status, match.memberId], c);
    });
    // Same result for members, visitors, review and duplicates. No data from the directory.
    res.json(envelope);
  }));
  return gate;
}
