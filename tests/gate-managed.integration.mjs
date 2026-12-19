import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function runManagedGateIntegration({ church, call, db, roles }) {
  const inventory = "/gate-managed-devices";
  const authorize = (label, extra = {}) => church(inventory, {
    method: "POST", body: { label }, expected: 201, ...extra,
  });
  const current = (token, expected = 200) => call("/api/church-gate/current", {
    authorization: token ? "Bearer " + token : "", expected,
  });
  await current("", 401);
  await current("0".repeat(43), 401);
  await authorize("Unapproved duplicate", { cookie: roles.registrar, expected: 403 });
  await authorize("Cross-site device", { origin: "https://other.example.test", expected: 403 });
  const p = (await authorize("Managed church tablet sample")).data;
  const p2 = (await authorize("Other managed tablet sample")).data;
  assert.ok(!JSON.stringify((await church(inventory)).data).includes(p.device_token));
  assert.deepEqual((await current(p.device_token)).data, { active: false });
  const time = (minutes = 0) => new Date(Date.now() + minutes * 60000).toISOString();
  const service = async (title) => (await church("/sessions", {
    method: "POST", body: { title, starts_at: time(), ends_at: time(80) },
  })).data.session;
  const s = await service("Gate managed fixture A"), other = await service("Gate managed fixture B");
  const path = (id) => "/sessions/" + id;
  const state = async (id, target) => church(path(id) + "/state", {
    method: "POST", body: { state: target, version: (await church(path(id))).data.session.version },
  });
  const window = (id, open, extra = {}) => church(path(id) + "/gate-managed-window", {
    method: "PUT", body: { open }, cookie: roles.registrar, ...extra,
  });
  const privateRows = (id, extra = {}) => church(path(id) + "/gate-managed-arrivals", { cookie: roles.registrar, ...extra });
  const submit = (payload, token = p.device_token, expected = 200, route = "/api/church-gate/managed-arrivals") =>
    call(route, { method: "POST", body: payload, authorization: token ? "Bearer " + token : "", expected });
  await window(s.id, true, { expected: 409 });
  await state(s.id, "open"); await state(other.id, "open");
  assert.deepEqual((await current(p.device_token)).data, { active: false });
  await window(s.id, true, { cookie: roles.usher, expected: 403 });
  assert.equal((await window(s.id, true)).data.active, true);
  await window(other.id, true, { expected: 409 });
  const active = (await current(p.device_token)).data;
  assert.deepEqual(Object.keys(active).sort(), ["active", "session_id", "window_id"]);
  assert.equal(active.session_id, s.id);
  await current("", 401);
  const input = {
    session_id: s.id, window_id: active.window_id, request_id: randomUUID(),
    name: "Managed Sample Member", kind: "member", group_size: 3, phone: "020 555 0179",
  };
  await submit(input, "", 401);
  await submit(input, "X".repeat(43), 401);
  await submit(input, "", 404, "/api/church-gate/public-arrivals");
  await submit({ ...input, session_id: other.id }, p.device_token, 409);
  const responses = await Promise.all([
    submit(input), submit(input), submit({ ...input, request_id: randomUUID(), phone: "+233 20 555 0179" }, p2.device_token),
  ]);
  for (const response of responses) assert.deepEqual(response.data, { message: "Check-in received. Welcome!" });
  await privateRows(s.id, { cookie: roles.usher, expected: 403 });
  await privateRows(s.id, { cookie: "", expected: 401 });
  let saved = (await privateRows(s.id)).data;
  assert.equal(saved.total, 1);
  assert.equal(saved.arrivals[0].status, "unverified");
  assert.equal(saved.arrivals[0].source, "managed_device_self_reported");
  assert.equal(saved.arrivals[0].headcount, 3);
  assert.equal(saved.arrivals[0].phone_last4, "0179");
  assert.equal(saved.arrivals[0].phone, undefined);
  assert.equal((await church(path(s.id))).data.stats.present, 0);
  await state(s.id, "closed");
  assert.deepEqual((await current(p.device_token)).data, { active: false });
  await state(s.id, "open");
  assert.deepEqual((await current(p.device_token)).data, { active: false });
  await window(s.id, true);
  const reopened = (await current(p.device_token)).data;
  assert.notEqual(reopened.window_id, active.window_id);
  await submit(input, p.device_token, 409);
  await window(s.id, false);
  await window(other.id, true);
  await submit(input, p.device_token, 409);
  assert.equal((await privateRows(other.id)).data.total, 0);
  assert.equal((await privateRows(s.id)).data.total, 1);
  await church(inventory + "/" + p.device_id, { method: "DELETE" });
  await current(p.device_token, 401);
  await submit(input, p.device_token, 401);
  await db.execute("UPDATE church_gate_managed_devices SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE id=?", [p2.device_id]);
  await current(p2.device_token, 401);
  await state(other.id, "cancelled");
}
