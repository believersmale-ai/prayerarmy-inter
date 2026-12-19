/* Synthetic emulator/USB fixture only. Never deploy. */
const http = require('node:http');
const assert = require('node:assert/strict');
const { randomUUID,randomBytes } = require('node:crypto');
let sessionId=randomUUID(), opening=randomUUID(), active=false, lose=false, loseClaim=false;
let lastProof=null,display=null;
const installs=new Map(), records=new Map(), uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/;
const receipt={message:"Check-in received. Welcome!"};
function secret() {return randomBytes(32).toString('base64url');}
function bearer(req) {return req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];}
function publicEnrollment(item) {
  return {status:item.status,reference:item.reference,...(item.status==='pending'?{expires_at:new Date(Date.now()+120000).toISOString()}:{})};
}
http.createServer(async (req,res) => {
  const reply=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
  try {
    const key=bearer(req);
    if(req.url==='/api/church-gate/enroll'&&req.method==='POST') {
      if(!key) return reply(401,{});
      if(!installs.has(key)) installs.set(key,{reference:'GATE-'+randomBytes(3).toString('hex').toUpperCase(),status:'pending'});
      lastProof=key;
      return reply(200,publicEnrollment(installs.get(key)));
    }
    if(req.url==='/api/church-gate/enrollment'&&req.method==='GET') {
      if(!key) return reply(401,{});
      if(!installs.has(key)) return reply(404,{});
      return reply(200,publicEnrollment(installs.get(key)));
    }
    if(req.url==='/api/church-gate/enrollment/claim'&&req.method==='POST') {
      if(!key) return reply(401,{});
      const install=installs.get(key);
      if(!install) return reply(404,{});
      if(install.status!=='approved') return reply(409,publicEnrollment(install));
      install.token ||= secret();
      if(loseClaim){loseClaim=false;res.destroy();return;}
      return reply(200,{...publicEnrollment(install),device_token:install.token});
    }
    if(['/api/church-gate/current','/api/church-gate/managed-arrivals'].includes(req.url)) {
      if(!key||![...installs.values()].some(i=>i.status==='approved'&&i.token===key)) return reply(401,{});
    }
    if(req.method==='GET'&&req.url==='/api/church-gate/current')
      return reply(200,{...(active?{active:true,session_id:sessionId,window_id:opening}:{active:false}),...(display?{display}:{})});
    if(req.method==='GET'&&req.url==='/fixture/count') return reply(200,{count:records.size});
    if(req.method==='GET'&&req.url==='/fixture/headcounts') return reply(200,{headcounts:[...records.values()]});
    if(req.method!=='POST') return reply(405,{});
    if(['/fixture/approve','/fixture/decline','/fixture/revoke','/fixture/expire'].includes(req.url)) {
      const install=installs.get(lastProof);
      if(!install)return reply(409,{});
      install.status={approve:'approved',decline:'declined',revoke:'revoked',expire:'expired'}[req.url.split('/').pop()];
      return reply(200,publicEnrollment(install));
    }
    if(req.url==='/fixture/update-display') {
      display={title:"Welcome to the sample service",message:"We’re glad you’re here.",notice:"Sample notice"};
      return reply(200,{});
    }
    if(req.url==='/fixture/clear-display') { display=null; return reply(200,{}); }
    if(req.url==='/fixture/open') { active=true; opening=randomUUID(); return reply(200,{active}); }
    if(req.url==='/fixture/close') { active=false; return reply(200,{active}); }
    if(req.url==='/fixture/next') { active=true; sessionId=randomUUID(); opening=randomUUID(); return reply(200,{active}); }
    if(req.url==='/fixture/drop-next-ack') { lose=true; return reply(200,{}); }
    if(req.url==='/fixture/drop-next-claim') { loseClaim=true; return reply(200,{}); }
    if(req.url!=='/api/church-gate/managed-arrivals') return reply(404,{});
    let chunks=[],size=0;
    for await(const chunk of req) { size+=chunk.length; if(size>4096)return reply(413,{}); chunks.push(chunk); }
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(!active||body.session_id!==sessionId||body.window_id!==opening) return reply(409,{});
    assert.match(body.request_id,uuid);
    assert.ok(['member','visitor'].includes(body.kind));
    assert.equal(typeof body.name,'string'); assert.equal(typeof body.phone,'string');
    assert.ok(Number.isInteger(body.group_size)&&body.group_size>=1&&body.group_size<=20);
    const keys=['adult_men','adult_women','children','unspecified'];
    const values=body.breakdown ?? {adult_men:0,adult_women:0,children:0,unspecified:body.group_size};
    assert.deepEqual(Object.keys(values).sort(),keys.slice().sort());
    for(const k of keys) assert.ok(Number.isInteger(values[k])&&values[k]>=0&&values[k]<=20);
    assert.equal(keys.reduce((sum,k)=>sum+values[k],0),body.group_size);
    const record=[body.session_id,body.window_id,body.request_id].join('/');
    if(!records.has(record)) records.set(record,values);
    if(lose) {lose=false;res.destroy();return;}
    return reply(200,receipt);
  } catch(error) {return reply(400,{});}
}).listen(38745,'127.0.0.1',()=>console.log('Internal enrollment fixture listening on 127.0.0.1:38745'));
