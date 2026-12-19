import { check, object, route } from "./node-common.js";

const settingsKey = "churchGateDisplay";
const scopeId = "00000000-0000-4000-8000-000000000001";
const limits = { title: 60, message: 160, notice: 100 };
const fields = Object.keys(limits);
const unsuitable = /[<>\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const valid = (name, value) =>
  typeof value === "string" && value.length <= limits[name] && !unsuitable.test(value);
export const kioskBackgroundPath = (raw) => {
  if(typeof raw!=="string")return "";
  const value=raw.trim();
  if(!/^\/?assets\/(?:images|uploads)\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\.(?:png|jpe?g|webp)$/i.test(value))return "";
  return "/"+value.replace(/^\//,"");
};

function normalized(raw) {
  const value = object(raw);
  const photo=kioskBackgroundPath(value.background_url);
  return {...Object.fromEntries(fields.map((key) => [key, valid(key, value[key]) ? value[key].trim() : ""])),...(photo?{background_url:photo}:{})};
}

export async function gateDisplay(config) {
  const display = normalized((await config())[settingsKey]);
  return Object.values(display).some(Boolean) ? display : undefined;
}

export function registerGateDisplay(store, { admin, provisioning, audit, transaction }) {
  const { config, updateConfig, one } = store;
  admin.get("/gate-display", ...provisioning, route(async (_req, res) => {
    res.json({ display: normalized((await config())[settingsKey]) });
  }));
  admin.put("/gate-display", ...provisioning, route(async (req, res) => {
    check(req.is("application/json"), 400, "Send JSON display settings");
    const body = object(req.body);
    const includesPhoto=Object.hasOwn(body,"background_url");
    check(fields.every((key) => Object.hasOwn(body, key)) && Object.keys(body).length===fields.length+Number(includesPhoto),
      400, "Set only welcome text, a notice and a background photo");
    check(!includesPhoto||body.background_url===null||
      (typeof body.background_url==="string"&&(!body.background_url.trim()||kioskBackgroundPath(body.background_url))),
      400,"Use a public Prayer Army JPG, PNG or WebP image path");
    for (const key of fields) {
      check(valid(key, body[key]), 400, `The ${key} must be plain text, at most ${limits[key]} characters, with no line breaks or markup`);
    }
    const display = normalized(body);
    await transaction(async (c) => {
      if(!includesPhoto) {
        const before=await one("SELECT data FROM node_config WHERE id=1 FOR UPDATE",[],c);
        check(before,503,"Backend initialization is not complete");
        const prior=kioskBackgroundPath(JSON.parse(before.data)[settingsKey]?.background_url);
        if(prior)display.background_url=prior;
      }
      await updateConfig({ [settingsKey]: display }, c);
      // The operational audit records the setting change, not its contents.
      await audit(req, "gate_display", scopeId, "gate.display_updated", includesPhoto?[...fields,"background_url"]:fields, c);
    });
    res.json({ display });
  }));
}
