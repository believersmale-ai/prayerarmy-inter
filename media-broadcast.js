import { stat } from "node:fs/promises";
import path from "node:path";
import { check, clean, object, route, utc } from "./node-common.js";

const keys = ["url", "title", "description", "statusNote", "nextTitle", "nextStart"];
const limits = {title:200, description:1500, statusNote:250, nextTitle:200};
const idPattern=/^[A-Za-z0-9_-]{11}$/;
const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
const fieldShape = raw => {
  const live=object(raw);
  return {
    isLiveNow: live.isLiveNow===true,
    ...Object.fromEntries(keys.map(key=>[key,typeof live[key]==="string"?live[key]:""])),
  };
};
export async function canonicalBroadcastLink(input, uploadDir, allowChannel) {
  if (!input) return "";
  check(typeof input === "string" && input.length <= 2000,422,"Use a valid broadcast URL");
  const local=input.match(/^\/?assets\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]{0,170}\.(?:mp4|webm))$/i);
  if (local && !local[1].includes("..")) {
    const file=await stat(path.join(uploadDir,local[1])).catch(()=>null);
    check(file?.isFile(),422,"Select a media file from the church upload library");
    return "/assets/uploads/"+local[1];
  }
  let url; try { url=new URL(input); } catch {}
  check(url && url.protocol==="https:" && !url.username && !url.password && !url.port &&
    youtubeHosts.has(url.hostname.toLowerCase()),422,"Use a YouTube link or existing church MP4/WebM upload");
  const parts=url.pathname.split("/").filter(Boolean);
  let id;
  if (url.hostname==="youtu.be" && parts.length===1) id=parts[0];
  else if (parts.length===1 && parts[0]==="watch") id=url.searchParams.get("v");
  else if (parts.length===2 && ["live","embed","shorts"].includes(parts[0])) id=parts[1];
  if (id && idPattern.test(id)) return "https://www.youtube.com/watch?v="+id;
  if (allowChannel && parts.length===2 && /^@[A-Za-z0-9_.-]{2,100}$/.test(parts[0]) && parts[1]==="live")
    return "https://www.youtube.com/"+parts[0]+"/live";
  check(false,422,allowChannel ? "Use a valid YouTube video or channel live link" : "Use a recording link, not a YouTube channel live page");
}
export function registerMediaBroadcast(app,{store,staff,sameOrigin,getStoredSettings,uploadDir}) {
  const {query,one,transaction,insert}=store;
  const named=route(async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    check(req.staff.via==="account",403,"Use your named staff account");
    next();
  });
  const access=staff.permit("broadcast");
  app.get("/api/admin/media/broadcast",...access,named,route(async(_req,res)=>{
    const {settings,revision}=await getStoredSettings();
    res.json({broadcast:fieldShape(settings.live),revision});
  }));
  app.put("/api/admin/media/broadcast",...access,sameOrigin,named,route(async(req,res)=>{
    check(req.is("application/json"),400,"Send JSON broadcast settings");
    const body=object(req.body),action=body.action, revision=body.revision;
    const extras={save:["broadcast"],start:[],stop:[],archive:["recording_url"]};
    check(Object.hasOwn(extras,action)&&Object.keys(body).every(key=>["action","revision",...extras[action]].includes(key)),400,"Invalid broadcast action or fields");
    check(Number.isSafeInteger(revision)&&revision>0,428,"Reload broadcast settings before saving");
    const update=object(body.broadcast), patch={};
    if (action==="save"){
      check(Object.keys(update).length>0&&Object.keys(update).every(key=>keys.includes(key)),400,"Change only broadcast fields");
      for (const key of keys) if (Object.hasOwn(update,key)){
        check(typeof update[key]==="string"&&update[key].length<=(limits[key]||2000),400,"Invalid "+key);
        patch[key]=clean(update[key],limits[key]||2000);
      }
      if ("url" in patch) patch.url=await canonicalBroadcastLink(patch.url,uploadDir,true);
      if (patch.nextStart){
        check(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(patch.nextStart),400,"Use UTC date/time for the next service");
        const date=new Date(patch.nextStart);
        check(!Number.isNaN(date.valueOf())&&date.toISOString().slice(0,19)===patch.nextStart.slice(0,19),400,"Invalid next service date");
        patch.nextStart=date.toISOString();
      }
    }
    let recording;
    if(action==="archive"){
      staff.allowed(req,"messages");
      check(typeof body.recording_url==="string"&&body.recording_url.length<=2000,422,"Enter a recording URL");
      recording=await canonicalBroadcastLink(body.recording_url.trim(),uploadDir,false);
      check(recording,422,"Enter a recording URL");
    }
    const result=await transaction(async(c)=>{
      const row=await one("SELECT settings_json,revision FROM site_settings_store WHERE id=1 FOR UPDATE",[],c);
      check(row,503,"Website publishing unavailable");
      check(Number(row.revision)===revision,409,"Website settings changed. Reload the broadcast before saving");
      const settings=JSON.parse(row.settings_json), existing=object(settings.live);
      let live={...existing,...patch};
      if(action==="start"){
        check(clean(live.title,200),422,"Add a broadcast title first");
        live.url=await canonicalBroadcastLink(live.url,uploadDir,true);
        check(live.url,422,"Add a stream link first");
        live.isLiveNow=true;
      }
      if(action==="stop"||action==="archive")live.isLiveNow=false;
      if(action==="save"&&live.isLiveNow){
        check(clean(live.title,200)&&await canonicalBroadcastLink(live.url,uploadDir,true),422,"An active broadcast needs a title and supported stream link");
      }
      let recording_id;
      if(action==="archive"){
        check(existing.isLiveNow===true,409,"This broadcast is already offline. Add a replay from Sermons instead");
        recording_id=await insert("site_content_messages",{
          title:clean(existing.title,200)||"Service recording",description:clean(existing.description,1500)||null,
          link:recording,source:"live",created_at:utc(),
        },c);
      }
      settings.live=live;
      await query("UPDATE site_settings_store SET settings_json=?,revision=revision+1 WHERE id=1",[JSON.stringify(settings)],c);
      await query(`INSERT INTO church_activity(actor_id,entity_type,entity_id,action,changed_fields,created_at)
        VALUES (?,'broadcast','00000000-0000-4000-8000-000000000003',?,?,UTC_TIMESTAMP())`,
        [req.staff.user_id,"broadcast."+action,JSON.stringify(action==="save"?Object.keys(patch):["isLiveNow"])],c);
      return {broadcast:fieldShape(live),revision:revision+1,...(recording_id?{recording_id}:{})};
    });
    res.json(result);
  }));
}
