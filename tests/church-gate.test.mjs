import test from "node:test";
import assert from "node:assert/strict";
import { canonicalGatePhone, classifyGateArrival } from "../church-gate.js";

test("gate normalizes Ghana numbers and validates international numbers", () => {
  for (const phone of ["020 555 0110", "+233 (20) 555-0110", "233205550110"])
    assert.equal(canonicalGatePhone(phone), "233205550110");
  assert.equal(canonicalGatePhone("+1 202 555 0100"), "12025550100");
  for (const phone of ["23322", "020-555-0110 ext2", "020555011", "+0205550110", "2025550100", {}])
    assert.equal(canonicalGatePhone(phone), "");
});

test("only one exact registered member matches; ambiguous households remain private review", () => {
  const ama = { id: "sample", first_name: "Ama", preferred_name: "Ama Eli", last_name: "Tetteh" };
  const arrival = { kind: "member", name: " ama  tetteh " };
  assert.deepEqual(classifyGateArrival(arrival, [ama]), { status: "matched", memberId: "sample" });
  assert.equal(classifyGateArrival({ ...arrival, name: "Ama Eli Tetteh" }, [ama]).status, "matched");
  assert.equal(classifyGateArrival({ ...arrival, name: "Ama" }, [ama]).status, "review");
  assert.equal(classifyGateArrival(arrival, [ama, { ...ama, id: "sample2" }]).status, "review");
  assert.equal(classifyGateArrival(arrival, []).status, "review");
  assert.equal(classifyGateArrival({ ...arrival, kind: "visitor" }, [ama]).status, "review");
  assert.equal(classifyGateArrival({ ...arrival, kind: "visitor" }, []).status, "visitor");
});
