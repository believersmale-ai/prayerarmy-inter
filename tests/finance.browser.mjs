import assert from 'node:assert/strict';
export async function runFinanceBrowser({browser,context,base}){
 for(const role of ['finance_officer','finance_reviewer','finance_auditor']){
  const response=await context.request.post(base+'/api/functions/v1/admin-users',{headers:{Origin:base},data:{action:'create_user',payload:{email:role+'@example.test',password:'browser-test-password',name:role,role}}});
  assert.equal(response.status(),200);
 }
 const sessions=[];
 try{
  async function login(role,width){
   const ctx=await browser.newContext({viewport:{width,height:900}});sessions.push(ctx);
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/finance');await page.locator('#login').waitFor();
   await page.locator('#login [name=email]').fill(role+'@example.test');
   await page.locator('#login [name=password]').fill('browser-test-password');
   await page.locator('#login button').click();await page.locator('#workspace').waitFor();
   return {ctx,page,errors};
  }
  const officer=await login('finance_officer',1440),p=officer.page;
  await p.locator('#record').waitFor();
  await p.locator('#record [name=category]').fill('Browser donation');
  await p.locator('#record [name=amount]').fill('25.50');
  await p.locator('#record [name=transaction_date]').fill('2026-01-01');
  await p.locator('#record button[type=submit]').click();
  await p.locator('#rows tr').filter({hasText:'Browser donation'}).waitFor();
  const reviewer=await login('finance_reviewer',1440),q=reviewer.page;
  assert.equal(await q.locator('#record').isVisible(),false);
  await q.locator('#rows tr').filter({hasText:'Browser donation'}).getByRole('button',{name:'Review'}).click();
  await q.locator('#review-form button[type=submit]').click();
  await q.locator('#rows tr').filter({hasText:'Browser donation'}).getByRole('button',{name:'Receipt'}).click();
  await q.locator('.finance-document[open]').waitFor();
  assert.match(await q.locator('.finance-document').innerText(),/25\.50/);
  await q.locator('.finance-document').getByRole('button',{name:'Close'}).click();
  const auditor=await login('finance_auditor',390),a=auditor.page;
  assert.equal(await a.locator('#record').isVisible(),false);
  assert.equal(await a.locator('#allocation-form').isVisible(),false);
  assert.equal((await auditor.ctx.request.post(base+'/api/finance/transactions',{headers:{Origin:base},data:{}})).status(),403);
  assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Finance mobile overflow');
  await a.locator('#logout').click();await a.locator('#login').waitFor();
  assert.equal(await a.locator('#workspace').isVisible(),false);
  for(const session of [officer,reviewer,auditor])assert.deepEqual(session.errors,[]);
 }finally{for(const ctx of sessions)await ctx.close()}
}
