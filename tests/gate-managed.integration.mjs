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
  const service = async (title, fields = {}) => (await church("/sessions", {
    method: "POST", body: { title, starts_at: time(), ends_at: time(80), ...fields },
  })).data.session;
  const s = await service("Gate managed fixture A", {kind:"programme",location:"Main hall"}), other = await service("Gate managed fixture B");
  assert.equal(s.kind,"programme");
  assert.equal(other.kind,"other");
  await church("/sessions", {method:"POST",body:{title:"Invalid kind",starts_at:time(),ends_at:time(80),kind:"invented"},expected:400});
  const edited=(await church("/sessions/"+s.id,{method:"PUT",body:{title:s.title,location:s.location,starts_at:s.starts_at,ends_at:s.ends_at,version:s.version}})).data.session;
  assert.equal(edited.kind,"programme");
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
  assert.deepEqual(Object.keys(active).sort(), ["active", "capabilities", "event", "session_id", "window_id"]);
  assert.deepEqual(active.capabilities, { visitorProfile: true });
  assert.equal(active.session_id, s.id);
  assert.deepEqual(active.event,{title:s.title,kind:"programme",location:"Main hall",starts_at:s.starts_at});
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
  assert.deepEqual((await current(p.device_token)).data.event,{title:other.title,kind:"other",location:null,starts_at:other.starts_at});
  await submit(input, p.device_token, 409);
  assert.equal((await privateRows(other.id)).data.total, 0);
  assert.equal((await privateRows(s.id)).data.total, 1);
  await church(inventory + "/" + p.device_id, { method: "DELETE" });
  await current(p.device_token, 401);
  await submit(input, p.device_token, 401);
  await db.execute("UPDATE church_gate_managed_devices SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE id=?", [p2.device_id]);
  await current(p2.device_token, 401);
  await state(other.id, "cancelled");
  const household = await service("Gate headcount fixture");
  const kiosk = (await authorize("Headcount test tablet")).data.device_token;
  await state(household.id, "open");
  await window(household.id, true);
  const headcountWindow = (await current(kiosk)).data;
  const oldRequest = { ...input, session_id: household.id, window_id: headcountWindow.window_id, request_id: randomUUID(), name: "Older Sample Household", group_size: 5 };
  await submit(oldRequest, kiosk);
  const breakdown = { adult_men: 1, adult_women: 1, children: 2, unspecified: 0 };
  const newRequest = { ...oldRequest, request_id: randomUUID(), name: "New Sample Household", group_size: 4, breakdown };
  for (const invalid of [
    null, [], { children: 4 }, { ...breakdown, children: "2" }, { ...breakdown, children: 2.5 },
    { ...breakdown, children: -1 }, { ...breakdown, children: 0 }, { ...breakdown, unspecified: 21 },
    { ...breakdown, children_names: ["sample"] },
  ]) await submit({ ...newRequest, breakdown: invalid }, kiosk, 400);
  const duplicateReports = await Promise.all([
    submit(newRequest, kiosk), submit(newRequest, kiosk),
    submit({ ...newRequest, request_id: randomUUID() }, kiosk),
  ]);
  for (const result of duplicateReports) assert.deepEqual(result.data, { message: "Check-in received. Welcome!" });
  const reports = (await privateRows(household.id)).data;
  assert.equal(reports.total, 2);
  assert.deepEqual(reports.summary, { arrivals: 2, headcount: 9, breakdown: { adult_men: 1, adult_women: 1, children: 2, unspecified: 5 } });
  assert.deepEqual(reports.arrivals.find(row => row.display_name === "New Sample Household").breakdown, breakdown);
  const legacy = reports.arrivals.find(row => row.display_name === "Older Sample Household");
  assert.deepEqual(legacy.breakdown, { adult_men: 0, adult_women: 0, children: 0, unspecified: 5 });
  assert.match(legacy.arrived_at, /^\d{4}-\d{2}-\d{2}T/);
  const paged = (await church(path(household.id) + "/gate-managed-arrivals?limit=1&page=2")).data;
  assert.equal(paged.arrivals.length, 1);
  assert.deepEqual(paged.summary, reports.summary);
  assert.equal((await church(path(household.id))).data.stats.present, 0);
  const [persisted] = await db.execute("SELECT COUNT(*) n FROM church_gate_arrival_breakdown");
  assert.equal(Number(persisted[0].n), 1);
  await privateRows(household.id, { cookie: roles.usher, expected: 403 });
  const visitor = { ...oldRequest, kind: "visitor", request_id: randomUUID(), name: "Fixture Visitor", group_size: 1 };
  await submit({ ...visitor, kind: "member", visitorLocality: "Sample Town" }, kiosk, 400);
  await submit({ ...visitor, visitorLocality: "a".repeat(81) }, kiosk, 400);
  await submit({ ...visitor, visitorOccupation: { type: "sample" } }, kiosk, 400);
  await submit({ ...visitor, visitorOccupation: "One" + String.fromCharCode(10) + "Two" }, kiosk, 400);
  const optional = { ...visitor, request_id: randomUUID(), name: "Fixture Visitor Without Details" };
  await submit(optional, kiosk);
  const visitorResponse = (await submit({ ...visitor, visitorLocality: "  Sample Town ", visitorOccupation: " Trader  " }, kiosk)).data;
  assert.deepEqual(visitorResponse, { message: "Check-in received. Welcome!", visitorProfileAccepted: true });
  assert.equal((await submit({ ...visitor, visitorLocality: "Sample Town", visitorOccupation: "Trader" }, kiosk)).data.visitorProfileAccepted, true);
  assert.equal((await submit({ ...visitor, visitorLocality: "Should not replace", visitorOccupation: "Should not replace" }, kiosk)).data.visitorProfileAccepted, undefined);
  assert.equal((await submit({ ...visitor, request_id: randomUUID(), visitorLocality: "Sample Town", visitorOccupation: "Trader" }, kiosk)).data.visitorProfileAccepted, undefined);
  assert.equal((await submit({ ...optional, visitorLocality: "Not accepted on a prior receipt" }, kiosk)).data.visitorProfileAccepted, undefined);
  const visitorRows = (await privateRows(household.id)).data;
  const savedProfile = visitorRows.arrivals.find(row => row.display_name === visitor.name);
  assert.equal(savedProfile.visitorLocality, "Sample Town");
  assert.equal(savedProfile.visitorOccupation, "Trader");
  assert.equal(visitorRows.arrivals.find(row => row.display_name === optional.name).visitorLocality, undefined);
  assert.equal(visitorRows.total, 4);
  const deviceJSON = JSON.stringify((await current(kiosk)).data);
  assert.equal(deviceJSON.includes("Sample Town") || deviceJSON.includes("Trader"), false);
  await privateRows(household.id, { cookie: roles.usher, expected: 403 });
  const [profileCount] = await db.execute("SELECT COUNT(*) n FROM church_gate_visitor_profiles");
  assert.equal(Number(profileCount[0].n), 1);
  // Deleting the parent arrival must not leave private details behind.
  await db.execute("DELETE FROM church_gate_managed_arrivals WHERE id=?", [savedProfile.id]);
  const [afterDelete] = await db.execute("SELECT COUNT(*) n FROM church_gate_visitor_profiles WHERE arrival_id=?", [savedProfile.id]);
  assert.equal(Number(afterDelete[0].n), 0);
  await window(household.id, false);
  const scheduled = await service("Scheduled entrance", {starts_at:time(20),ends_at:time(45),auto_checkin:true});
  assert.equal(scheduled.auto_checkin,true);
  await church("/sessions",{method:"POST",body:{
    title:"Overlapping entrance",starts_at:time(25),ends_at:time(50),auto_checkin:true,
  },expected:409});
  assert.equal((await current(kiosk)).data.active,false);
  await db.execute("UPDATE church_sessions SET starts_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE id=?",[scheduled.id]);
  await current("",401);
  assert.equal((await church(path(scheduled.id))).data.session.state,"scheduled");
  const pairs=await Promise.all([current(kiosk),current(kiosk)]);
  const auto=pairs[0].data;
  assert.equal(auto.event.title,"Scheduled entrance");
  assert.equal(auto.window_id,pairs[1].data.window_id);
  assert.equal((await church(path(scheduled.id))).data.session.state,"open");
  await submit({...input,session_id:scheduled.id,window_id:auto.window_id,request_id:randomUUID(),name:"Scheduled arrival"},kiosk);
  await window(scheduled.id,false);
  assert.equal((await current(kiosk)).data.active,false);
  assert.equal((await church(path(scheduled.id))).data.session.auto_checkin,false);
  const ending=await service("Check in end time",{starts_at:time(-2),ends_at:time(5),auto_checkin:true});
  assert.equal((await current(kiosk)).data.session_id,ending.id);
  await db.execute("UPDATE church_sessions SET ends_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE id=?",[ending.id]);
  assert.equal((await current(kiosk)).data.active,false);

}
