import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

export async function runGateEnrollmentIntegration({ church, call, db, roles }) {
  const proof = () => randomBytes(32).toString("base64url");
  const a = proof(), attacker = proof(), rejected = proof(), expired = proof(), staleGrant = proof();
  const publicGate = (action, token, opts = {}) => call("/api/church-gate/" + action, {
    authorization: token ? "Bearer " + token : "", ...opts,
  });
  const enroll = (token, expected = 200) => publicGate("enroll", token, { method: "POST", body: { label: "ignored marketing or hardware info" }, expected });
  const poll = (token, expected = 200) => publicGate("enrollment", token, { expected });
  const claim = (token, expected = 200, body = {}) => publicGate("enrollment/claim", token, { method: "POST", body, expected });
  const inventory = "/gate-managed-enrollments";
  const pending = async () => (await church(inventory)).data.pending;
  const decide = (id, result, options = {}) => church(inventory + "/" + id, { method: "PUT", body: { decision: result }, ...options });
  await enroll("", 401);
  await poll(a, 404);
  await church(inventory, { cookie: "", expected: 401 });
  await church(inventory, { cookie: roles.registrar, expected: 403 });
  const requests = await Promise.all([enroll(a), enroll(a)]);
  const wait = requests[0].data;
  assert.deepEqual(wait, requests[1].data);
  assert.equal(wait.status, "pending");
  assert.match(wait.reference, /^[2-9A-Z]{3}-[2-9A-Z]{3}$/);
  assert.equal(requests[0].response.headers.get("cache-control"), "no-store");
  assert.equal(requests[0].response.headers.get("set-cookie"), null);
  assert.deepEqual(Object.keys(wait).sort(), ["expires_at","reference","status"]);
  assert.equal((await pending()).length, 1);
  const first = (await pending())[0];
  assert.equal(first.reference, wait.reference);
  assert.deepEqual(Object.keys(first).sort(), ["expires_at", "id", "reference", "requested_at"]);
  await publicGate("current", a, { expected: 401 });
  await claim(a, 409);
  await claim(attacker, 404, { id: first.id, reference: first.reference });
  await decide(first.id, "approve", { cookie: roles.registrar, expected: 403 });
  await decide(first.id, "approve", { origin: "https://other.example.test", expected: 403 });
  await decide(first.id, "approve");
  assert.equal((await pending()).length, 0);
  assert.deepEqual((await poll(a)).data, { status: "approved", reference: first.reference });
  await publicGate("current", a, { expected: 401 });
  await claim(attacker, 404, { id: first.id, reference: first.reference });
  const claims = await Promise.all([claim(a), claim(a)]);
  assert.deepEqual(claims[0].data, claims[1].data);
  const granted = claims[0].data.device_token;
  assert.match(granted, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(granted, a);
  await publicGate("current", granted);
  const registered = (await church("/gate-managed-devices")).data.devices.filter(d => d.label.endsWith(first.reference));
  assert.equal(registered.length, 1);
  assert.ok(!JSON.stringify(registered).includes(granted));
  const [audit] = await db.execute("SELECT action FROM church_activity WHERE entity_id=?", [first.id]);
  assert.ok(audit.some(row => row.action === "gate.enrollment_approved"));
  await church("/gate-managed-devices/" + registered[0].id, { method: "DELETE" });
  await publicGate("current", granted, { expected: 401 });
  assert.equal((await poll(a)).data.status, "declined");
  await claim(a, 409);

  await enroll(rejected);
  const rejection = (await pending())[0];
  await decide(rejection.id, "decline");
  assert.deepEqual((await enroll(rejected)).data, { status: "declined", reference: rejection.reference });
  await claim(rejected, 409);
  await decide(rejection.id, "approve", { expected: 409 });

  await enroll(expired);
  const expiry = (await pending())[0];
  await db.execute("UPDATE church_gate_enrollment SET expires_at=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE id=?", [expiry.id]);
  assert.equal((await poll(expired)).data.status, "expired");
  await decide(expiry.id, "approve", { expected: 409 });
  await claim(expired, 409);
  await enroll(staleGrant);
  const stale = (await pending())[0];
  await decide(stale.id, "approve");
  await db.execute("UPDATE church_gate_enrollment SET expires_at=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE id=?", [stale.id]);
  assert.equal((await poll(staleGrant)).data.status, "expired");
  await claim(staleGrant, 409);
}
