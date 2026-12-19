import assert from "node:assert/strict";

export async function runGateDisplayIntegration({ church, call, db, roles }) {
  const settings = "/gate-display";
  const save = (body, options = {}) => church(settings, { method: "PUT", body, ...options });
  const current = (deviceToken, expected = 200) =>
    call("/api/church-gate/current", { authorization: deviceToken ? "Bearer " + deviceToken : "", expected });
  const device = (await church("/gate-managed-devices", {
    method: "POST", body: { label: "Display validation fixture" }, expected: 201,
  })).data;
  const empty = { title: "", message: "", notice: "" };
  assert.deepEqual((await church(settings)).data, { display: empty });
  assert.deepEqual((await current(device.device_token)).data, { active: false });
  await current("", 401);
  await current("x".repeat(43), 401);
  await church(settings, { cookie: roles.registrar, expected: 403 });
  await save(empty, { cookie: "", expected: 401 });
  await save(empty, { cookie: roles.usher, expected: 403 });
  await save(empty, { cookie: roles.registrar, expected: 403 });
  await save(empty, { origin: "https://external.example.test", expected: 403 });
  const display = { title: "Welcome to Prayer Army", message: "Thank you for joining us today.", notice: "Please silence your phone." };
  for (const body of [
    { ...display, remote_url: "https://example.test" },
    { ...display, title: "<script>alert(1)</script>" },
    { ...display, title: "a".repeat(61) },
    { ...display, message: "a".repeat(161) },
    { ...display, notice: "a".repeat(101) },
    { ...display, title: "Welcome\u202e" },
    { ...display, notice: 12 },
    { ...display, message: "line one\nline two" },
    { title: "Only title" },
  ]) await save(body, { expected: 400 });
  const stored = await save({ ...display, title: "  " + display.title + " " });
  assert.deepEqual(stored.data, { display });
  const packet = await current(device.device_token);
  assert.equal(packet.response.headers.get("cache-control"), "no-store");
  assert.deepEqual(packet.data, { active: false, display });
  for(const path of ["https://elsewhere.example/a.jpg","//elsewhere.example/a.jpg","/assets/uploads/../secret.jpg","/assets/uploads/video.mp4","/assets/uploads/example.jpg?x=1","/assets/images/x%2fsecret.png"]) {
    await save({...display,background_url:path},{expected:400});
  }
  const photo={...display,background_url:"/assets/uploads/example.webp"};
  assert.deepEqual((await save({...display,background_url:"assets/uploads/example.webp"})).data.display,photo);
  assert.deepEqual((await save(display)).data.display,photo);
  assert.deepEqual((await current(device.device_token)).data,{active:false,display:photo});
  await save({...display,background_url:""});
  assert.deepEqual((await current(device.device_token)).data,{active:false,display});
  const time = (offset) => new Date(Date.now() + offset * 60000).toISOString();
  const service = (await church("/sessions", {
    method: "POST", body: { title: "Test kiosk display", starts_at: time(0), ends_at: time(90) },
  })).data.session;
  const base = "/sessions/" + service.id;
  await church(base + "/state", { method: "POST", body: { state: "open", version: service.version } });
  await church(base + "/gate-managed-window", { method: "PUT", body: { open: true } });
  const active = (await current(device.device_token)).data;
  assert.equal(active.active, true);
  assert.equal(active.session_id, service.id);
  assert.deepEqual(active.display, display);
  await church(base + "/gate-managed-window", { method: "PUT", body: { open: false } });
  const [audits] = await db.execute("SELECT action,changed_fields FROM church_activity WHERE action='gate.display_updated'");
  assert.ok(audits.length > 0);
  assert.ok(audits.every(row => !row.changed_fields.includes(display.message)));
  await save(empty);
  assert.deepEqual((await current(device.device_token)).data, { active: false });
  await church("/gate-managed-devices/" + device.device_id, { method: "DELETE" });
  await current(device.device_token, 401);
}
