import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { createContent } from '../node-content.js';
import { blogPages, blogArticlePaths } from '../node-blog.js';
import { hmac, check } from '../node-common.js';

test('every article exposes its own discussion and keeps public listing free of forms', () => {
  for (const path of blogArticlePaths) {
    const html = blogPages.get(path);
    assert.ok(html.includes('data-article="' + path + '"'));
    assert.match(html, /id="comment-form" hidden/);
    assert.match(html, /public-blog-interaction\.js/);
    assert.match(html, /id="section-1"/);
    assert.match(html, /href="#section-1"/);
  }
  assert.doesNotMatch(blogPages.get('/blog/'), /id="comment-form"/);
});

test('article comments require a form token, remain private until staff moderates, and are scoped to the article', async (t) => {
  const posts = [...blogArticlePaths];
  const rows = [];
  const rateCalls = [];
  let n=0;
  const config=async()=>({formSecret:'synthetic-test-secret'});
  const store = {
    config, rate: async (...args) => rateCalls.push(args.slice(1)),
    insert: async (table, data) => { assert.equal(table,'site_content_blog_comments'); const row={id:'id'+(++n),...data};rows.push(row);return row.id; },
    one: async (sql,args) => rows.find(r=>r.id===args[0]),
    transaction: async fn=>fn({}),
    query: async (sql,args=[]) => {
      if (/SELECT.*blog_comments WHERE article_path=\? AND is_approved=1/.test(sql)) return rows.filter(row=>row.article_path===args[0] && row.is_approved).map(({is_approved,...r})=>r);
      if (/SELECT.*blog_comments ORDER BY is_approved/.test(sql)) return rows;
      if (/UPDATE site_content_blog_comments SET/.test(sql)) { const row=rows.find(r=>r.id===args[1]);row.is_approved=args[0];return {affectedRows:1}; }
      if (/DELETE FROM site_content_blog_comments/.test(sql)) { const i=rows.findIndex(r=>r.id===args[0]);if(i>=0)rows.splice(i,1);return {affectedRows:i>=0?1:0}; }
      throw Error('Unexpected fixture query: '+sql);
    }
  };
  const staff = {
    authorize: async (req,res,next) => {
      if (!req.get('authorization')) return res.status(401).json({error:'Sign in'});
      req.staff={permissions:req.get('authorization')==='Bearer test-moderator'?['messages']:[]};next();
    },
    allowed:(req,permission)=>check(req.staff.permissions.includes(permission),403,'Not allowed')
  };
  const app=express();app.use(express.json());createContent(store,staff,async()=>({settings:{}})).register(app);
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const ts=String(Math.floor(Date.now()/1000)-3);
  const token=ts+'.'+hmac((await config()).formSecret,'form|'+ts).slice(0,32);
  const endpoint='/api/rest/v1/blog_comments';
  const send=(path,body,auth)=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},body:JSON.stringify(body)});
  const read=async article=>{const res=await fetch(origin+endpoint+'?article_path='+encodeURIComponent(article));return {status:res.status,rows:await res.json()};};
  const mod=(action,payload,auth)=>send('/api/functions/v1/manage-content',{action,payload},auth);
  assert.equal((await send(endpoint,{article_path:posts[0],name:'Reader',comment:'Hello'})).status,400);
  assert.equal((await send(endpoint,{_ft:token,article_path:'/blog/no-post',name:'Reader',comment:'Hello'})).status,404);
  assert.equal((await send(endpoint,{_ft:token,article_path:posts[0],name:'<img src=x onerror=alert(1)>',comment:'<script>bad</script>',is_approved:true})).status,201);
  assert.equal(rows.length,1);assert.equal(rows[0].is_approved,0);
  assert.deepEqual((await read(posts[0])).rows,[]);assert.equal((await read('/blog/no-post')).status,404);
  assert.equal((await mod('list_blog_comments',{})).status,401);
  assert.equal((await mod('list_blog_comments',{},'Bearer test-other')).status,403);
  assert.equal((await mod('set_blog_comment_approved',{id:'id1',is_approved:true},'Bearer test-other')).status,403);
  const review=await mod('list_blog_comments',{},'Bearer test-moderator');
  assert.equal((await review.json()).comments[0].is_approved,false);
  assert.equal((await mod('set_blog_comment_approved',{id:'id1',is_approved:true},'Bearer test-moderator')).status,200);
  assert.equal((await read(posts[0])).rows[0].comment,'<script>bad</script>');
  assert.deepEqual((await read(posts[1])).rows,[]);
  assert.equal((await mod('set_blog_comment_approved',{id:'id1',is_approved:false},'Bearer test-moderator')).status,200);
  assert.deepEqual((await read(posts[0])).rows,[]);
  assert.equal((await mod('delete_blog_comment',{id:'id1'},'Bearer test-moderator')).status,200);
  assert.equal(rows.length,0);assert.ok(rateCalls.some(r=>r[0]==='blog-comments'&&r[1]===6));
});
