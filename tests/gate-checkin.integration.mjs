import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function runGateCheckinIntegration({ church, call, db, roles }) {
  const fixture = async (first_name, phone) => church("/members", {
    method: "POST", body: { first_name, phone, last_name: "Sample", membership_status: "member" },
  });
  await fixture("Gate Ama", "+233 20 555 0171");
  await fixture("Gate Sam", "+233 20 555 0172");
  await fixture("Gate Joe", "020-555-0172");
  const upcoming = () => new Date(Date.now() + 60 * 60e3).toISOString();
  const s = (await church("/sessions", {
    method: "POST", body: { title: "Gate rehearsal fixture", location: "Sample hall", starts_at: new Date().toISOString(), ends_at: upcoming() },
  })).data.session;
  const base = "/sessions/" + s.id;
  const state = async (name) => church(base + "/state", {
    method: "POST", body: { state: name, version: (await church(base)).data.session.version },
  });
  const devices = base + "/gate-devices";
  const create = (opts = {}) => church(devices, { method: "POST", expected: 201, ...opts });
  assert.equal((await church(base)).data.session.gate_review_enabled, true);
  assert.equal((await church(base, { cookie: roles.usher })).data.session.gate_review_enabled, false);
  await create({ expected: 409 });
  await state("open");
  await create({ cookie: roles.usher, expected: 403 });
  await create({ cookie: "", expected: 401 });
  await create({ origin: "https://cross-site.example.test", expected: 403 });
  const provision = (await create({ cookie: roles.registrar })).data;
  const pair = (code, expected = 200, opts = {}) => call("/api/church-gate/pair", {
    method: "POST", body: { setup_code: code }, expected, ...opts,
  });
  const pairs = await Promise.all([pair(provision.setup_code, [200,401]), pair(provision.setup_code, [200,401])]);
  const granted = pairs.find((result) => result.response.ok);
  assert.equal(pairs.filter((result) => result.response.ok).length, 1);
  assert.equal(granted.data.service.location, "Sample hall");
  assert.equal(granted.response.headers.get("set-cookie"), null);
  assert.equal(granted.response.headers.get("cache-control"), "no-store");
  assert.ok(!JSON.stringify((await church(devices)).data).includes(granted.data.device_token));
  const send = (body, expected = 200, auth = granted.data.device_token) => call("/api/church-gate/arrivals", {
    method: "POST", authorization: auth ? "Bearer " + auth : "", body, expected,
  });
  const sample = { name: "Gate Ama Sample", phone: "0205550171", kind: "member", group_size: 1, request_id: randomUUID() };
  await send(sample, 401, "");
  await send({ ...sample, group_size: 999 }, 400);
  const replies = await Promise.all([
    send(sample), send(sample), send({ ...sample, request_id: randomUUID() }),
    send({ ...sample, name: "Gate Sam Sample", phone: "0205550172", group_size: 3, request_id: randomUUID() }),
    send({ ...sample, name: "Gate Visitor", phone: "0205550173", kind: "visitor", request_id: randomUUID() }),
  ]);
  for (const r of replies) assert.deepEqual(r.data, { message: "Check-in received. Welcome!" });
  const arrivals = base + "/gate-arrivals";
  await church(arrivals, { cookie: roles.usher, expected: 403 });
  await church(arrivals, { cookie: "", expected: 401 });
  const saved = (await church(arrivals, { cookie: roles.registrar })).data;
  assert.equal(saved.total, 3);
  assert.deepEqual(saved.arrivals.map((x) => x.status).sort(), ["matched", "review", "visitor"]);
  assert.equal(saved.arrivals.find((x) => x.status === "review").headcount, 3);
  for (const x of saved.arrivals) {
    assert.match(x.arrived_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(x.phone_last4.length, 4);
    assert.equal(x.phone, undefined);
  }
  assert.equal(Number((await church(base)).data.stats.present), 0);
  await church(devices + "/" + provision.device_id, { cookie: roles.registrar, method: "DELETE" });
  await send({ ...sample, request_id: randomUUID() }, 401);
  const p2 = (await create()).data;
  const g2 = (await pair(p2.setup_code)).data;
  await state("closed");
  await state("open");
  await send(sample, 401, g2.device_token);
  const p3 = (await create()).data;
  await db.execute("UPDATE church_gate_devices SET setup_expires_at=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE id=?", [p3.device_id]);
  await pair(p3.setup_code, 401);
  const p4 = (await create()).data;
  const g4 = (await pair(p4.setup_code)).data;
  await db.execute("UPDATE church_gate_devices SET expires_at=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE id=?", [p4.device_id]);
  await send(sample, 401, g4.device_token);
  for (let i = 0; i < 61; i++) {
    const response = await pair("bad-code", [401, 429]);
    if (response.response.status === 429) return;
  }
  assert.fail("Pairing attempts were not rate-limited");
}
