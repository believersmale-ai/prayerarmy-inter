import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runMediaBroadcastIntegration({ call, church, db, roles, base }) {
  const endpoint="/api/admin/media/broadcast", cookie=roles.media;
  const get = (opts={}) => call(endpoint,{cookie,...opts});
  const set = (body,opts={}) => call(endpoint,{cookie,method:"PUT",body,...opts});
  const before=(await call("/api/settings")).data;
  const current=(await get()).data;
  await get({cookie:"",expected:401});
  for(const role of ["usher","registrar","care"]) await get({cookie:roles[role],expected:403});
  await call("/api/settings",{cookie,method:"POST",body:before,expected:403});
  await church("/sessions",{cookie,expected:403});
  await call("/api/functions/v1/admin-users",{cookie,method:"POST",body:{action:"list_users"},expected:403});
  await set({action:"start",revision:current.revision},{origin:"https://outside.example.test",expected:403});
  await set({action:"save",revision:current.revision,broadcast:{tracking:{}}},{expected:400});
  for(const url of ["javascript:alert(1)","http://www.youtube.com/watch?v=abcdefghijk","https://www.youtube.com.evil.example/watch?v=abcdefghijk","https://user@www.youtube.com/watch?v=abcdefghijk","/assets/uploads/../../file.mp4","https://www.youtube.com/redirect?url=https://example.test"])
    await set({action:"save",revision:current.revision,broadcast:{url}}, {expected:422});
  await set({action:"save",revision:current.revision,broadcast:{nextStart:"2027-02-30T09:00:00Z"}},{expected:400});
  const edited=(await set({action:"save",revision:current.revision,broadcast:{
    title:"Sample Sunday Broadcast",url:"https://youtu.be/abcdefghijk",description:"Sample broadcast.",
    nextTitle:"Next Sunday service",nextStart:"2027-01-03T09:30:00Z",
  }})).data;
  assert.equal(edited.broadcast.url,"https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(edited.broadcast.nextStart,"2027-01-03T09:30:00.000Z");
  assert.equal(edited.broadcast.isLiveNow,false);
  await set({action:"stop",revision:current.revision},{expected:409});
  const started=(await set({action:"start",revision:edited.revision})).data;
  const publicView=(await call("/api/settings")).data;
  assert.equal(publicView.live.isLiveNow,true);
  assert.equal(publicView.live.url,edited.broadcast.url);
  assert.deepEqual({...publicView,live:undefined},{...before,live:undefined});
  await set({action:"archive",revision:started.revision,recording_url:"https://www.youtube.com/@ChurchExample/live"},{expected:422});
  const archived=(await set({action:"archive",revision:started.revision,recording_url:"https://youtu.be/ZYXwvutsrqp"})).data;
  assert.equal(archived.broadcast.isLiveNow,false);
  assert.ok(archived.recording_id);
  const messages=(await call("/api/rest/v1/messages?limit=100")).data;
  assert.ok(messages.some(m=>m.id===archived.recording_id&&m.title==="Sample Sunday Broadcast"&&m.link==="https://www.youtube.com/watch?v=ZYXwvutsrqp"));
  await set({action:"archive",revision:started.revision,recording_url:"https://youtu.be/ZYXwvutsrqp"},{expected:409});
  const liveAgain=(await set({action:"start",revision:archived.revision})).data;
  const stopped=(await set({action:"stop",revision:liveAgain.revision})).data;
  assert.equal(stopped.broadcast.isLiveNow,false);
  const [audit]=await db.execute("SELECT action,actor_id FROM church_activity WHERE entity_type='broadcast'");
  assert.ok(audit.some(row=>row.action==="broadcast.archive"&&row.actor_id));
  const file=await readFile(new URL("../assets/images/prayer-army-logo.png",import.meta.url));
  const multipart=new FormData();
  multipart.append("files",new Blob([file],{type:"image/png"}),"media-fixture-crest.png");
  const upload=await fetch(base+"/api/upload",{method:"POST",headers:{Cookie:cookie,Origin:base},body:multipart});
  assert.equal(upload.status,200);
  const [asset]=(await upload.json()).files;
  assert.ok(asset.filename);
  const media=(await call("/api/media",{cookie})).data.media;
  assert.ok(media.some(row=>row.filename===asset.filename&&row.isUpload));
  await call("/api/admin/media-posts/"+encodeURIComponent(asset.filename),{cookie,method:"PUT",body:{caption:"Synthetic public caption",alt_text:"Sample round mark",published:true}});
  assert.ok((await call("/api/public/media-posts")).data.posts.some(p=>p.filename===asset.filename));
  await call("/api/media/"+encodeURIComponent(asset.filename),{cookie,method:"DELETE"});
}
