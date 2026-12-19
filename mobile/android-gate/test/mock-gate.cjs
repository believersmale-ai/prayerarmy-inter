/* Standalone local emulator fixture; never deploy this server. */
const http = require('node:http');
const assert = require('node:assert/strict');
const state = { paired: false, arrivals: new Set() };
const response = { message: "Check-in received. Welcome!" };
http.createServer(async (req,res) => {
  const reply = (status,body) => { res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify(body)); };
  try {
    if(req.method!=='POST') return reply(405,{});
    let chunks=[]; let size=0;
    for await(const chunk of req) {
      size+=chunk.length;
      if(size>4096) return reply(413,{});
      chunks.push(chunk);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(req.url==='/api/church-gate/pair') {
      if(body.setup_code!=='a'.repeat(43)||state.paired) return reply(401,{});
      state.paired=true;
      return reply(200,{device_token:'b'.repeat(43),service:{title:'Sample Sunday Service',location:'Test tablet'}});
    }
    if(req.url==='/api/church-gate/arrivals') {
      if(!state.paired||req.headers.authorization!=='Bearer '+'b'.repeat(43)) return reply(401,{});
      assert.match(body.request_id,/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/);
      assert.ok(['member','visitor'].includes(body.kind));
      assert.equal(typeof body.name,'string'); assert.equal(typeof body.phone,'string');
      assert.ok(Number.isInteger(body.group_size)&&body.group_size>=1&&body.group_size<=20);
      state.arrivals.add(body.request_id);
      return reply(200,response);
    }
    return reply(404,{});
  } catch(error) { return reply(400,{}); }
}).listen(38745,'127.0.0.1',()=>console.log('Internal fixture listening on 127.0.0.1:38745'));
