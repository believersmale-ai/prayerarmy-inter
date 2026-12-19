/* Standalone local emulator fixture; never deploy this server. */
const http = require('node:http');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
let sessionId=randomUUID(), opening=randomUUID(), active=false, lose=false;
const records=new Set(), uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/;
const receipt={message:"Check-in received. Welcome!"};
http.createServer(async (req,res) => {
  const reply=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
  try {
    if(req.url.startsWith('/api/church-gate/') && req.headers.authorization !== 'Bearer '+'b'.repeat(43)) return reply(401,{});
    if(req.method==='GET'&&req.url==='/api/church-gate/current')
      return reply(200,active?{active:true,session_id:sessionId,window_id:opening}:{active:false});
    if(req.method==='GET'&&req.url==='/fixture/count') return reply(200,{count:records.size});
    if(req.method!=='POST') return reply(405,{});
    if(req.url==='/fixture/open') { active=true; opening=randomUUID(); return reply(200,{active}); }
    if(req.url==='/fixture/close') { active=false; return reply(200,{active}); }
    if(req.url==='/fixture/next') { active=true; sessionId=randomUUID(); opening=randomUUID(); return reply(200,{active}); }
    if(req.url==='/fixture/drop-next-ack') { lose=true; return reply(200,{}); }
    if(req.url!=='/api/church-gate/managed-arrivals') return reply(404,{});
    let chunks=[],size=0;
    for await(const chunk of req) { size+=chunk.length; if(size>4096)return reply(413,{}); chunks.push(chunk); }
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(!active||body.session_id!==sessionId||body.window_id!==opening) return reply(409,{});
    assert.match(body.request_id,uuid);
    assert.ok(['member','visitor'].includes(body.kind));
    assert.equal(typeof body.name,'string'); assert.equal(typeof body.phone,'string');
    assert.ok(Number.isInteger(body.group_size)&&body.group_size>=1&&body.group_size<=20);
    records.add([body.session_id,body.window_id,body.request_id].join('/'));
    if(lose) { lose=false; res.destroy(); return; }
    return reply(200,receipt);
  } catch(error) {return reply(400,{});}
}).listen(38745,'127.0.0.1',()=>console.log('Internal fixture listening on 127.0.0.1:38745'));
