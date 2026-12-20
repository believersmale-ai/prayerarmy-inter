import { gateDisplay, registerGateDisplay } from "./church-gate-display.js";
import { registerGateEnrollment } from "./church-gate-enrollment.js";
import { randomUUID, randomBytes } from "node:crypto";
import { check, clean, hash, hmac, object, route } from "./node-common.js";
import { parseGateArrival, normalizedName } from "./church-gate.js";

export const managedGateEnabled = () => process.env.PAI_CHURCH_GATE_MANAGED_ENABLED !== "false";
const stale = "This entrance check-in window has changed or closed. Start again only when a new check-in opens.";
const authMessage = "This device is not authorized. Contact your church administrator.";
const tokenPattern = /^Bearer ([A-Za-z0-9_-]{43})$/i;
const queryLive = `SELECT w.session_id,w.window_id,w.ends_at,s.title,s.location,s.starts_at,COALESCE(k.kind,'other') AS kind
  FROM church_gate_managed_window w JOIN church_sessions s ON s.id=w.session_id
  LEFT JOIN church_session_kinds k ON k.session_id=s.id
  WHERE w.singleton=1 AND w.window_id IS NOT NULL AND s.state='open'
    AND w.ends_at>UTC_TIMESTAMP() AND s.ends_at>UTC_TIMESTAMP()`;
const breakdownKeys = ["adult_men", "adult_women", "children", "unspecified"];
const visitorProfile = (body, kind) => {
  const read = (key, label) => {
    const value = body[key];
    if (value === undefined || value === null) return null;
    check(typeof value === "string" && value.length <= 160 &&
      !/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value),
      400, label + " must be a single line, up to 80 characters");
    const text = value.trim();
    check([...text].length <= 80, 400, label + " must be up to 80 characters");
    return text || null;
  };
  const locality = read("visitorLocality", "Town or neighbourhood");
  const occupation = read("visitorOccupation", "Occupation");
  check(kind === "visitor" || (!locality && !occupation), 400, "Visitor details are for visitor check-in only");
  return locality || occupation ? [locality, occupation] : null;
};
const groupBreakdown = (source, size) => {
  if (source === undefined) return null; // Older apps report only the total.
  const value = object(source);
  check(Object.keys(value).length === breakdownKeys.length && breakdownKeys.every((key) => Object.hasOwn(value, key) && Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 20), 400, "Enter valid whole-number group counts");
  check(breakdownKeys.reduce((total, key) => total + value[key], 0) === size, 400, "Group counts must add up to the number of people checking in");
  return breakdownKeys.map((key) => value[key]);
};
const breakdownResponse = (row) => Object.fromEntries(breakdownKeys.map((key) => [key, Number(row[key] || 0)]));
const noCache = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};
const tls = (req) => check(process.env.NODE_ENV !== "production" || req.secure, 403, "HTTPS is required");
const named = route(async (req, _res, next) => {
  tls(req);
  check(req.staff?.via === "account", 403, "Sign in with a named staff account to manage gate attendance");
  next();
});

export function registerManagedGate(store, { gate, admin, permit, idOf, audit, transaction, pageOf, view, visitorProfileReady }) {
  const { one, query, config, rate } = store;
  const gateStaff = [noCache, permit("attendance_manage"), named];
  const provisioning = [noCache, permit("security"), named];
  registerGateEnrollment(store, { gate, admin, provisioning, idOf, audit, transaction, view, noCache, tls, managedGateEnabled });
  registerGateDisplay(store, { admin, provisioning, audit, transaction });
  const getDevice = (digest, connection, lock = false) => one(
    "SELECT id FROM church_gate_managed_devices WHERE token_digest=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()" + (lock ? " FOR UPDATE" : ""),
    [digest], connection,
  );
  admin.get("/gate-managed-devices", ...provisioning, route(async (_req, res) => {
    const rows = await query("SELECT id,label,added_at,expires_at,revoked_at FROM church_gate_managed_devices ORDER BY added_at DESC,id LIMIT 100");
    res.json({ devices: rows.map(view) });
  }));
  admin.post("/gate-managed-devices", ...provisioning, route(async (req, res) => {
    check(managedGateEnabled(), 409, "Managed entrance check-in is disabled by the hosting configuration");
    const label = clean(object(req.body).label, 80);
    check(label.length >= 2, 400, "Enter a device name for the managed tablet");
    const id = randomUUID(), token = randomBytes(32).toString("base64url");
    await transaction(async (c) => {
      // Serialize this small, privileged inventory. Never expose device keys to the gate UI.
      await one("SELECT singleton FROM church_gate_managed_window WHERE singleton=1 FOR UPDATE", [], c);
      const devices = await one("SELECT COUNT(*) n FROM church_gate_managed_devices WHERE revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()", [], c);
      check(Number(devices.n) < 20, 409, "Revoke an existing authorization before adding another device");
      await query("INSERT INTO church_gate_managed_devices(id,label,token_digest,added_at,expires_at) VALUES (?,?,?,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 DAY))", [id, label, hash(token)], c);
      await audit(req, "gate_device", id, "gate.managed_device_authorized", [], c);
    });
    res.status(201).json({ device_id: id, device_token: token, expires_in_days: 90 });
  }));
  admin.delete("/gate-managed-devices/:device", ...provisioning, route(async (req, res) => {
    const id = idOf(req.params.device);
    await transaction(async (c) => {
      await query("UPDATE church_gate_managed_devices SET revoked_at=COALESCE(revoked_at,UTC_TIMESTAMP()) WHERE id=?", [id], c);
      await audit(req, "gate_device", id, "gate.managed_device_revoked", [], c);
    });
    res.json({ revoked: true });
  }));
  const windowRoute = "/sessions/:id/gate-managed-window";
  const lockSession = (id, c) => one(
    "SELECT id,state,ends_at>UTC_TIMESTAMP() AS ongoing FROM church_sessions WHERE id=? FOR UPDATE",
    [id], c,
  );
  const lockWindow = (c) => one(
    "SELECT session_id,window_id,ends_at>UTC_TIMESTAMP() AS ongoing FROM church_gate_managed_window WHERE singleton=1 FOR UPDATE",
    [], c,
  );
  const dueSchedules = `SELECT s.id FROM church_gate_schedules a
    JOIN church_sessions s ON s.id=a.session_id
    WHERE s.state IN ('scheduled','open') AND s.starts_at<=UTC_TIMESTAMP()
      AND s.ends_at>UTC_TIMESTAMP()
    ORDER BY s.starts_at,s.id LIMIT 2`;
  // Approved device polls and the staff status view can activate a due schedule.
  // Sharing the manual window's lock prevents double-activation and mixed services.
  const currentWindow = async () => {
    const live=await one(queryLive);
    if(live||!managedGateEnabled())return live;
    const due=await query(dueSchedules);
    if(due.length!==1)return null;
    let opened=null;
    await transaction(async (c)=>{
      const id=due[0].id;
      const service=await lockSession(id,c);
      if(!service||!["scheduled","open"].includes(service.state)||!Number(service.ongoing))return;
      if(!await lockWindow(c))return;
      const existing=await one(queryLive,[],c);
      if(existing){opened=existing;return;}
      const stillDue=await query(dueSchedules,[],c);
      if(stillDue.length!==1||stillDue[0].id!==id)return;
      if(service.state==="scheduled"){
        await query("INSERT IGNORE INTO church_roster(session_id,member_id,added_at) SELECT ?,id,UTC_TIMESTAMP() FROM church_members WHERE archived_at IS NULL AND membership_status<>'inactive'",[id],c);
        await query("UPDATE church_sessions SET state='open',opened_at=COALESCE(opened_at,UTC_TIMESTAMP()),version=version+1,updated_at=UTC_TIMESTAMP() WHERE id=?",[id],c);
      }
      await query("UPDATE church_gate_managed_window w JOIN church_sessions s ON s.id=? SET w.session_id=s.id,w.window_id=?,w.ends_at=s.ends_at WHERE w.singleton=1",[id,randomUUID()],c);
      await audit({staff:{user_id:"system:gate_schedule"}},"session",id,"gate.scheduled_open",["state"],c);
      opened=await one(queryLive,[],c);
    });
    return opened;
  };
  const status = (id, live) => ({
    active: live?.session_id === id,
    occupied: Boolean(live && live.session_id !== id),
    available: managedGateEnabled(),
    ends_at: live?.session_id === id ? view(live).ends_at : null,
  });
  admin.get(windowRoute, ...gateStaff, route(async (req, res) => {
    res.json(status(idOf(req.params.id), await currentWindow()));
  }));
  admin.put(windowRoute, ...gateStaff, route(async (req, res) => {
    const id = idOf(req.params.id), open = object(req.body).open;
    check(typeof open === "boolean", 400, "Choose whether to open or stop entrance check-in");
    await transaction(async (c) => {
      const s = await lockSession(id, c);
      check(s, 404, "Service session not found");
      const window = await lockWindow(c);
      check(window, 503, "Entrance check-in is temporarily unavailable");
      if (open) {
        check(managedGateEnabled(), 409, "Code-free check-in is disabled by the hosting configuration");
        check(s.state === "open" && Number(s.ongoing), 409, "Open an ongoing service register first");
        const active = await one(queryLive, [], c);
        check(!active || active.session_id === id, 409, "Another service already has entrance check-in open");
        if (active?.session_id === id) return;
        await query(
          "UPDATE church_gate_managed_window w JOIN church_sessions s ON s.id=? SET w.session_id=s.id,w.window_id=?,w.ends_at=LEAST(s.ends_at,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 12 HOUR)) WHERE w.singleton=1",
          [id, randomUUID()], c,
        );
      } else {
        await query("DELETE FROM church_gate_schedules WHERE session_id=?",[id],c);
        if (window.session_id === id) await query("UPDATE church_gate_managed_window SET session_id=NULL,window_id=NULL,ends_at=NULL WHERE singleton=1 AND session_id=?", [id], c);
      }
      await audit(req, "session", id, open ? "gate.managed_open" : "gate.managed_close", [], c);
    });
    res.json(status(id, await one(queryLive)));
  }));
  admin.get("/sessions/:id/gate-managed-arrivals", ...gateStaff, route(async (req, res) => {
    const id = idOf(req.params.id), { page, limit } = pageOf(req.query);
    check(await one("SELECT id FROM church_sessions WHERE id=?", [id]), 404, "Service session not found");
    const profileReady = visitorProfileReady();
    const rows = await query(
      `SELECT a.id,a.display_name,a.phone_last4,a.declared_kind,a.headcount,a.arrived_at,
          COALESCE(d.adult_men,0) adult_men,COALESCE(d.adult_women,0) adult_women,COALESCE(d.children,0) children,
          COALESCE(d.unspecified,a.headcount) unspecified
          ${profileReady ? ", p.locality, p.occupation" : ""}
        FROM church_gate_managed_arrivals a LEFT JOIN church_gate_arrival_breakdown d ON d.arrival_id=a.id
        ${profileReady ? "LEFT JOIN church_gate_visitor_profiles p ON p.arrival_id=a.id AND a.declared_kind='visitor'" : ""}
        WHERE a.session_id=? ORDER BY a.arrived_at DESC,a.id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, [id],
    );
    const summary = await one(
      `SELECT COUNT(*) arrivals,SUM(a.headcount) headcount,SUM(d.adult_men) adult_men,SUM(d.adult_women) adult_women,
          SUM(d.children) children,SUM(COALESCE(d.unspecified,a.headcount)) unspecified
        FROM church_gate_managed_arrivals a LEFT JOIN church_gate_arrival_breakdown d ON d.arrival_id=a.id
        WHERE a.session_id=?`, [id],
    );
    const total = Number(summary.arrivals);
    res.json({
      arrivals: rows.map((row) => ({
        id: row.id, display_name: row.display_name, phone_last4: row.phone_last4, declared_kind: row.declared_kind,
        headcount: Number(row.headcount), arrived_at: view(row).arrived_at, breakdown: breakdownResponse(row),
        ...(row.locality || row.occupation ? { visitorLocality: row.locality, visitorOccupation: row.occupation } : {}),
        source: "managed_device_self_reported", status: "unverified",
      })),
      summary: { arrivals: total, headcount: Number(summary.headcount || 0), breakdown: breakdownResponse(summary) },
      total, page, limit,
    });
  }));

  const deviceEntry = (bucket, limit) => route(async (req, _res, next) => {
    tls(req);
    check(managedGateEnabled(), 404, "Not found");
    await rate(req, bucket, limit, 60);
    const match = req.get("Authorization")?.match(tokenPattern);
    check(match, 401, authMessage);
    req.gateDeviceDigest = hash(match[1]);
    check(await getDevice(req.gateDeviceDigest), 401, authMessage);
    next();
  });
  gate.get("/current", noCache, deviceEntry("church_gate_managed_current", 360), route(async (_req, res) => {
    const [live, display] = await Promise.all([currentWindow(), gateDisplay(config)]);
    res.json({
      ...(live ? {
        active: true, session_id: live.session_id, window_id: live.window_id,
        ...(visitorProfileReady() ? { capabilities: { visitorProfile: true } } : {}),
        event: {title:live.title,kind:live.kind,location:live.location??null,starts_at:view(live).starts_at},
      } : { active: false }),
      ...(display ? { display } : {}),
    });
  }));
  gate.post("/managed-arrivals", noCache, deviceEntry("church_gate_managed_arrival", 240), route(async (req, res) => {
    check(req.is("application/json"), 400, "Send a JSON check-in");
    const body = object(req.body), id = idOf(body.session_id), windowId = idOf(body.window_id);
    const arrival = parseGateArrival(body), breakdown = groupBreakdown(body.breakdown, arrival.size);
    const profile = visitorProfile(body, arrival.kind);
    check(!profile || visitorProfileReady(), 503, "These optional visitor details are currently unavailable. Skip them to check in.");
    const key = hmac((await config()).formSecret, JSON.stringify([id, arrival.phone, normalizedName(arrival.name)]));
    const savedProfile = await transaction(async (c) => {
      const s = await lockSession(id, c), live = await lockWindow(c);
      const device = await getDevice(req.gateDeviceDigest, c, true);
      check(device, 401, authMessage);
      check(s?.state === "open" && Number(s.ongoing) && live?.session_id === id && live?.window_id === windowId && Number(live.ongoing), 409, stale);
      const duplicate = await one(
        "SELECT id, request_id, identity_digest FROM church_gate_managed_arrivals WHERE session_id=? AND (request_id=? OR identity_digest=?) LIMIT 1",
        [id, arrival.requestId, key], c,
      );
      if (duplicate) {
        // Confirm only an exact retry; do not update the first arrival or acknowledge unsaved details.
        if (!profile || duplicate.request_id !== arrival.requestId || duplicate.identity_digest !== key) return false;
        const previous = await one("SELECT locality, occupation FROM church_gate_visitor_profiles WHERE arrival_id=?", [duplicate.id], c);
        return !!previous && previous.locality === profile[0] && previous.occupation === profile[1];
      }
      const recent = await one(
        "SELECT COUNT(*) n FROM church_gate_managed_arrivals WHERE session_id=? AND arrived_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE)", [id], c,
      );
      check(Number(recent.n) < 120, 429, "Check-in is busy. Try again shortly.");
      const arrivalId = randomUUID();
      await query(
        "INSERT INTO church_gate_managed_arrivals(id,session_id,window_id,device_id,request_id,identity_digest,display_name,phone_last4,declared_kind,headcount,arrived_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())",
        [arrivalId, id, windowId, device.id, arrival.requestId, key, arrival.name, arrival.phone.slice(-4), arrival.kind, arrival.size], c,
      );
      if (profile) await query(
        "INSERT INTO church_gate_visitor_profiles(arrival_id,locality,occupation) VALUES (?,?,?)",
        [arrivalId, ...profile], c,
      );
      if (breakdown) await query(
        "INSERT INTO church_gate_arrival_breakdown(arrival_id,adult_men,adult_women,children,unspecified) VALUES (?,?,?,?,?)",
        [arrivalId, ...breakdown], c,
      );
      return Boolean(profile);
    });
    res.json({ message: "Check-in received. Welcome!", ...(savedProfile ? { visitorProfileAccepted: true } : {}) });
  }));
}
