import { check, object, route } from "./node-common.js";

const settingsKey = "churchGateDisplay";
const scopeId = "00000000-0000-4000-8000-000000000001";
const limits = { title: 60, message: 160, notice: 100 };
const fields = Object.keys(limits);
const unsuitable = /[<>\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const valid = (name, value) =>
  typeof value === "string" && value.length <= limits[name] && !unsuitable.test(value);

function normalized(raw) {
  const value = object(raw);
  return Object.fromEntries(fields.map((key) => [key, valid(key, value[key]) ? value[key].trim() : ""]));
}

export async function gateDisplay(config) {
  const display = normalized((await config())[settingsKey]);
  return Object.values(display).some(Boolean) ? display : undefined;
}

export function registerGateDisplay(store, { admin, provisioning, audit, transaction }) {
  const { config, updateConfig } = store;
  admin.get("/gate-display", ...provisioning, route(async (_req, res) => {
    res.json({ display: normalized((await config())[settingsKey]) });
  }));
  admin.put("/gate-display", ...provisioning, route(async (req, res) => {
    check(req.is("application/json"), 400, "Send JSON display settings");
    const body = object(req.body);
    check(
      Object.keys(body).length === fields.length && fields.every((key) => Object.hasOwn(body, key)),
      400, "Set only the welcome title, message and notice",
    );
    for (const key of fields) {
      check(valid(key, body[key]), 400, `The ${key} must be plain text, at most ${limits[key]} characters, with no line breaks or markup`);
    }
    const display = normalized(body);
    await transaction(async (c) => {
      await updateConfig({ [settingsKey]: display }, c);
      // The operational audit records the setting change, not its contents.
      await audit(req, "gate_display", scopeId, "gate.display_updated", fields, c);
    });
    res.json({ display });
  }));
}
