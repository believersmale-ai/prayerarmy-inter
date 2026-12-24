import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('footer links are unique, complete and have distinct ministry and developer identities', async ()=>{
 const html = await readFile(new URL('../index.html',import.meta.url),'utf8');
 const footer=html.match(/<footer id="footer"[\s\S]*?<\/footer>/)[0];
 const links=[...footer.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m=>m[1]);
 for(const href of ['#top','#about','#sermons','#events','#gallery','/blog/','/academy','#live','#contact','#give','/member','/privacy','/terms'])
   assert.equal(links.filter(link=>link===href).length,1,href);
 assert.match(footer,/aria-label="Prayer Army International"/);
 assert.match(footer,/bmle-tech-invoice-logo.jpg/);
 assert.match(footer,/Designed and developed by <strong>BMLE Tech<\/strong>/);
 assert.match(footer,/id="cookie-settings"/);
 const script = await readFile(new URL('../script.js',import.meta.url),'utf8');
 assert.match(script,/hqEl\.innerHTML = escapeHtml\(String\(s\.contact\.address\)\.replace\(/);
});
