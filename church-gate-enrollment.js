import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { check, hash, object, route } from "./node-common.js";

const proofFormat = /^Bearer ([A-Za-z0-9_-]{43})$/i;
const characters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newReference = () => {
  const s = Array.from(randomBytes(6), (n) => characters[n & 31]).join("");
  return s.slice(0, 3) + "-" + s.slice(3);
};
const deviceToken = (proof, id) =>
  createHmac("sha256", Buffer.from(proof, "base64url"))
    .update("prayer-army/managed-device/v1:" + id)
    .digest("base64url");
const gateAuthError = "A valid installation credential is required.";
const activeDeviceError = "Access has not been approved for this installation.";

export function registerGateEnrollment(store, {
  gate, admin, provisioning, idOf, audit, transaction, view, noCache, tls, managedGateEnabled,
}) {
  const { one, query, rate } = store;
  const heartbeat = route(async (req, _res, next) => {
    tls(req);
    check(managedGateEnabled(), 404, "Not found");
    const proof = req.get("Authorization")?.match(proofFormat)?.[1];
    // Canonical encoding: distinct strings must not represent one installation.
    check(proof && Buffer.from(proof, "base64url").toString("base64url") === proof, 401, gateAuthError);
    req.tabletProof = proof;
    next();
  });
  const lockInventory = (c) =>
    one("SELECT singleton FROM church_gate_managed_window WHERE singleton=1 FOR UPDATE", [], c);
  const selectColumn = `SELECT e.id,e.reference,e.status,e.requested_at,e.expires_at,e.device_id,
    e.expires_at>UTC_TIMESTAMP() AS unexpired,
    d.revoked_at AS device_revoked,d.expires_at>UTC_TIMESTAMP() AS device_unexpired
    FROM church_gate_enrollment e LEFT JOIN church_gate_managed_devices d ON d.id=e.device_id`;
  const find = (digest, c) => one(selectColumn + " WHERE e.proof_digest=?", [digest], c);
  const publicStatus = (row) => {
    if (row.status === "declined" || row.device_revoked) return { status: "declined", reference: row.reference };
    if (row.device_id ? !Number(row.device_unexpired) : !Number(row.unexpired)) return { status: "expired", reference: row.reference };
    return row.status === "pending"
      ? { status: "pending", reference: row.reference, expires_at: view(row).expires_at }
      : { status: "approved", reference: row.reference };
  };
  gate.post("/enroll", noCache, heartbeat, route(async (req, res) => {
    await rate(req, "gate_enrollment_create", 20, 600);
    const digest = hash(req.tabletProof);
    const existing = await find(digest);
    if (existing) return res.json(publicStatus(existing));
    const row = await transaction(async (c) => {
      await lockInventory(c);
      const prior = await find(digest, c);
      if (prior) return prior;
      // Purge only archived device requests, not attendance or active device authorizations.
      await query("DELETE FROM church_gate_enrollment WHERE expires_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY) AND device_id IS NULL", [], c);
      const count = await one("SELECT COUNT(*) n FROM church_gate_enrollment WHERE status='pending' AND expires_at>UTC_TIMESTAMP()", [], c);
      check(Number(count.n) < 30, 429, "Too many tablets are waiting for approval");
      let ref;
      for (let i = 0; i < 10; i++) {
        const candidate = newReference();
        if (!await one("SELECT id FROM church_gate_enrollment WHERE reference=?", [candidate], c)) { ref = candidate; break; }
      }
      check(ref, 503, "Device requests are temporarily unavailable");
      await query(
        "INSERT INTO church_gate_enrollment(id,proof_digest,reference,status,requested_at,expires_at) VALUES (?,?,?,'pending',UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE))",
        [randomUUID(), digest, ref], c,
      );
      return find(digest, c);
    });
    res.json(publicStatus(row));
  }));
  gate.get("/enrollment", noCache, heartbeat, route(async (req, res) => {
    await rate(req, "gate_enrollment_status", 240, 60);
    const row = await find(hash(req.tabletProof));
    check(row, 404, "No device request found");
    res.json(publicStatus(row));
  }));
  gate.post("/enrollment/claim", noCache, heartbeat, route(async (req, res) => {
    await rate(req, "gate_enrollment_claim", 40, 60);
    const proof = req.tabletProof, digest = hash(proof);
    const result = await transaction(async (c) => {
      await lockInventory(c);
      const row = await find(digest, c);
      check(row, 404, "No device request found");
      const status = publicStatus(row);
      check(status.status === "approved", 409, activeDeviceError);
      const token = deviceToken(proof, row.id);
      if (!row.device_id) {
        const count = await one("SELECT COUNT(*) n FROM church_gate_managed_devices WHERE revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()", [], c);
        check(Number(count.n) < 20, 409, "The administrator must revoke an older device");
        const id = randomUUID();
        await query("INSERT INTO church_gate_managed_devices(id,label,token_digest,added_at,expires_at) VALUES (?,?,?,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 DAY))",
          [id, "Entrance tablet " + row.reference, hash(token)], c);
        await query("UPDATE church_gate_enrollment SET device_id=? WHERE id=?", [id, row.id], c);
      } else {
        // A revoked or expired device is never resurrected by replaying a claim.
        const device = await one("SELECT id FROM church_gate_managed_devices WHERE id=? AND token_digest=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE",
          [row.device_id, hash(token)], c);
        check(device, 409, activeDeviceError);
      }
      return { status: "approved", reference: row.reference, device_token: token };
    });
    res.json(result);
  }));

  admin.get("/gate-managed-enrollments", ...provisioning, route(async (_req, res) => {
    const list = await query("SELECT id,reference,requested_at,expires_at FROM church_gate_enrollment WHERE status='pending' AND expires_at>UTC_TIMESTAMP() ORDER BY requested_at,id LIMIT 30");
    res.json({ pending: list.map(view) });
  }));
  admin.put("/gate-managed-enrollments/:id", ...provisioning, route(async (req, res) => {
    const id = idOf(req.params.id), decision = object(req.body).decision;
    check(["approve", "decline"].includes(decision), 400, "Choose approve or decline");
    const status = decision === "approve" ? "approved" : "declined";
    await transaction(async (c) => {
      await lockInventory(c);
      const row = await one("SELECT status,expires_at>UTC_TIMESTAMP() AS unexpired FROM church_gate_enrollment WHERE id=? FOR UPDATE", [id], c);
      check(row?.status === "pending" && Number(row.unexpired), 409, "This request has expired or already been decided");
      if (status === "approved") {
        check(managedGateEnabled(), 409, "Managed check-in is disabled by the hosting configuration");
        const capacity = await one("SELECT COUNT(*) n FROM church_gate_managed_devices WHERE revoked_at IS NULL AND expires_at>UTC_TIMESTAMP()", [], c);
        const reserved = await one("SELECT COUNT(*) n FROM church_gate_enrollment WHERE status='approved' AND device_id IS NULL AND expires_at>UTC_TIMESTAMP()", [], c);
        check(Number(capacity.n) + Number(reserved.n) < 20, 409, "Revoke a device or wait for a pending activation before approving another");
      }
      await query("UPDATE church_gate_enrollment SET status=?,decided_at=UTC_TIMESTAMP(),expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE) WHERE id=?", [status, id], c);
      await audit(req, "gate_device", id, "gate.enrollment_" + status, [], c);
    });
    res.json({ status });
  }));
}
