import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { registerPages } from "../node-pages.js";

const origin = "https://prayerarmyinternational.com";

test("robots and sitemap use the public origin and expose only canonical public destinations", async (t) => {
  const app = express();
  registerPages(app, {
    content: {
      settings: async () => ({seo: {contentSignals: "search=yes, ai-input=no, ai-train=no"}}),
      publicRows: async (kind) => {
        assert.equal(kind, "messages");
        return [{id: "public&id", created_at: "2026-12-19T10:00:00Z"}];
      },
    },
    root: process.cwd(),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const local = `http://127.0.0.1:${server.address().port}`;
  const robots = await fetch(local + "/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get("content-type"), /^text\/plain/);
  const directives = await robots.text();
  assert.match(directives, /Content-Signal: search=yes, ai-input=no, ai-train=no/);
  assert.ok(directives.includes(`Sitemap: ${origin}/sitemap.xml`));
  for (const route of ["/admin", "/manage", "/portal", "/member", "/church", "/api/"]) {
    assert.ok(directives.split("\n").includes("Disallow: " + route));
  }
  assert.doesNotMatch(directives, /Disallow: \/academy(?:\n|$)/);

  const sitemap = await fetch(local + "/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get("content-type"), /^application\/xml/);
  const xml = await sitemap.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?><urlset /);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ["/", "/about", "/contact", "/privacy", "/terms", "/academy", "/blog/", "/blog/11-signs-your-life-is-a-mess", "/blog/seven-battles-pastors-fight-privately", "/blog/ten-types-of-church-members", "/blog/consistent-prayer-life", "/?m=public%26id"].map((p) => origin + p));
  assert.match(xml, /<lastmod>2026-12-19<\/lastmod>/);
  const landingHtml = await readFile(new URL("../academy-landing.html", import.meta.url), "utf8");
  assert.ok(landingHtml.includes(`rel="canonical" href="${origin}/academy"`));
  assert.doesNotMatch(landingHtml, /name="robots" content="[^"]*noindex/);
});

test("homepage marks up only eligible videos and both public hosts declare the apex canonical", async (t) => {
  const app = express();
  const created_at = "2026-11-18T20:15:09.000Z";
  registerPages(app, {
    content: {
      settings: async () => ({
        event: {title: "Historic programme", start: "2020-01-01T10:00:00Z", end: "2020-01-01T12:00:00Z"},
        events: [{title: "Upcoming programme", start: "2099-01-01T10:00:00Z", published: true}, {title: "Private programme", start: "2099-01-01T10:00:00Z", published: false}],
      }),
      publicRows: async () => [
        {id: "historical-live", title: "Prophetic & Prayer Service Live", created_at, link: "https://www.youtube.com/live/abcdefghijk"},
        {id: "channel", title: "Live channel", created_at, link: "https://www.youtube.com/channel/UCLiveChannelExamplexyz/live", thumbnail_url: "/uploads/preview.jpg"},
        {id: "recorded", title: "Published recording", description: "A Sunday message", created_at, media_type: "video", thumbnail_url: "/uploads/published.jpg", media_url: "/uploads/published.mp4"},
        {id: "youtube", title: "Published YouTube recording", created_at, thumbnail_url: "/uploads/youtube.jpg", link: "https://www.youtube.com/watch?v=abcdefghijk"},
        {id: "unknown-date", title: "Missing real date", thumbnail_url: "/uploads/preview.jpg", media_url: "/uploads/content.mp4"},
        {id: "audio", title: "Audio recording", created_at, media_type: "audio", media_url: "/uploads/recording.mp3"},
        {id: "direct-no-thumb", title: "Direct file without thumbnail", created_at, media_url: "/uploads/content.mp4"},
        {id: "playlist", title: "Playlist without thumbnail", created_at, link: "https://www.youtube.com/playlist?list=PLexample"},
      ],
    },
    root: process.cwd(),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const local = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, host) => {
    // Use HTTP requests and a virtual Host header, without resolving live DNS.
    const { request } = await import("node:http");
    return new Promise((resolve, reject) => {
      const req = request(local + path, {headers: {host}}, (res) => {
        let html = "";
        res.setEncoding("utf8").on("data", (chunk) => html += chunk);
        res.on("end", () => resolve(html));
      });
      req.on("error", reject);
      req.end();
    });
  };
  for (const host of ["www.prayerarmyinternational.com", "prayerarmyinternational.com"]) {
    const html = await request("/", host);
    assert.ok(html.includes(`rel="canonical" href="${origin}/"`));
    assert.ok(html.includes(`property="og:url" content="${origin}/"`));
    assert.ok((await request("/about", host)).includes(`rel="canonical" href="${origin}/about"`));
  }
  const staging = await request("/", "staging.example.test:8080");
  assert.ok(staging.includes('rel="canonical" href="http://staging.example.test:8080/"'));
  assert.ok(staging.includes('property="og:url" content="http://staging.example.test:8080/"'));
  const structured = JSON.parse(staging.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const entries = structured["@graph"].find((entry) => entry.name === "Sermons").itemListElement;
  assert.equal(entries.length, 8);
  for (const index of [1, 4, 6, 7]) assert.equal(entries[index].item, undefined);
  assert.equal(entries[0].item.thumbnailUrl, "https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg");
  assert.equal(entries[0].item.embedUrl, "https://www.youtube.com/embed/abcdefghijk");
  assert.equal(entries[0].item.uploadDate, created_at);
  assert.equal(structured["@graph"].some(entry => entry["@type"] === "Event"), false);
  const summary = await request("/index.md", "staging.example.test:8080");
  assert.match(summary, /Historic programme/);
  assert.match(summary, /Upcoming programme/);
  assert.doesNotMatch(summary, /Private programme/);
  assert.deepEqual(entries[2].item, {
    "@type": "VideoObject", name: "Published recording", description: "A Sunday message",
    url: "http://staging.example.test:8080/?m=recorded",
    thumbnailUrl: "http://staging.example.test:8080/uploads/published.jpg",
    uploadDate: created_at, contentUrl: "http://staging.example.test:8080/uploads/published.mp4",
  });
  assert.equal(entries[3].item.embedUrl, "https://www.youtube.com/embed/abcdefghijk");
  assert.equal(entries[3].item.thumbnailUrl, "http://staging.example.test:8080/uploads/youtube.jpg");
  assert.equal(entries[5].item["@type"], "AudioObject");
});

test("the public blog links to the full prayer article without exposing editorial notes", async (t) => {
  const app = express();
  registerPages(app, { content: {}, root: process.cwd() });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const local = `http://127.0.0.1:${server.address().port}`;
  const article = "/blog/consistent-prayer-life";
  const legacy = await fetch(local + "/blog?from=website", {redirect: "manual"});
  assert.equal(legacy.status, 301);
  assert.equal(legacy.headers.get("location"), "/blog/?from=website");
  const listing = await fetch(local + "/blog/", {redirect: "manual"});
  assert.equal(listing.status, 200);
  const listingHtml = await listing.text();
  assert.ok(listingHtml.includes(`href="${article}"`));
  assert.ok(listingHtml.includes(`rel="canonical" href="${origin}/blog/"`));
  assert.ok(listingHtml.includes(`property="og:url" content="${origin}/blog/"`));
  const listingSchema = JSON.parse(listingHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(listingSchema.url, origin + "/blog/");
  const response = await fetch(local + article);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  const html = await response.text();
  assert.ok(html.includes(`rel="canonical" href="${origin + article}"`));
  assert.doesNotMatch(html, /Primary keyword|Audience:|Tone:|Meta description:/);
  assert.deepEqual([...html.matchAll(/<h2 id="section-\d+">(\d)\./g)].map(m => m[1]), [..."1234567"]);
  assert.match(html, /In Jesus’ name, amen\./);
  assert.match(html, /Jeremiah 29:13/);
  assert.match(html, /href="\/#connect">connect with Prayer Army International/);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(schema["@type"], "BlogPosting");
  assert.equal(schema.url, origin + article);
  assert.ok(html.includes(`<h1>${schema.headline}</h1>`));
  assert.equal((await fetch(local + "/blog/unpublished")).status, 404);
});

test("public search returns the post once for its topic and leaves unrelated searches alone", async () => {
  const { createContent } = await import("../node-content.js");
  const content = createContent({ query: async () => [] }, {}, async () => ({ settings: {} }));
  const { results } = await content.searchData("Consistent prayer life");
  assert.equal(results.length, 1);
  assert.equal(results[0].type, "blog");
  assert.equal(results[0].url, "/blog/consistent-prayer-life");
  assert.equal((await content.searchData("unrelated")).results.length, 0);
});

test("the membership article credits Prophet Suglo Prosper and preserves the ministry byline on the prayer post", async () => {
  const { blogPages } = await import("../node-blog.js");
  const { createContent } = await import("../node-content.js");
  const path = "/blog/ten-types-of-church-members";
  const name = "Prophet Suglo Prosper";
  const listing = blogPages.get("/blog/");
  const html = blogPages.get(path);
  assert.ok(listing.includes(`href="${path}"`));
  assert.ok(listing.includes("By " + name));
  assert.ok(html.includes("By " + name));
  assert.ok(html.includes(`rel="canonical" href="${origin + path}"`));
  assert.ok(html.includes(`name="author" content="${name}"`));
  assert.doesNotMatch(html, /17\/12|Prophet Soglo|👇/);
  const schema = text => JSON.parse(text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(schema(html).author, { "@type": "Person", name });
  assert.equal(schema(html).publisher.name, "Prayer Army International");
  assert.equal(schema(blogPages.get("/blog/consistent-prayer-life")).author["@type"], "Organization");
  assert.deepEqual([...html.matchAll(/<h2 id="section-\d+">(\d+)\./g)].map(m => Number(m[1])), [1,2,3,4,5,6,7,8,9,10]);
  assert.equal([...html.matchAll(/<p class="scripture-refs">[^<]+; [^<]+<\/p>/g)].length, 10);
  assert.match(html, /Become part of what God is building\./);
  const content = createContent({ query: async () => [] }, {}, async () => ({ settings: {} }));
  const { results } = await content.searchData(name);
  assert.deepEqual(results.map(r => r.url), ["/blog/11-signs-your-life-is-a-mess", "/blog/seven-battles-pastors-fight-privately", path]);
});

test("seven battles article preserves the seven sections, author, scripture and reflection", async () => {
  const {blogPages, blogResults} = await import("../node-blog.js");
  const path = "/blog/seven-battles-pastors-fight-privately";
  const html = blogPages.get(path);
  assert.ok(blogPages.get("/blog/").includes('href="' + path + '"'));
  assert.deepEqual([...html.matchAll(/<h2 id="section-\d+">(\d)\./g)].map(m=>m[1]), [..."1234567"]);
  assert.equal((html.match(/class="scripture-refs"/g)||[]).length, 8);
  assert.match(html, /Loyalty does not mean covering wrongdoing/);
  assert.match(html, /Galatians 6:2/);
  assert.match(html, /When last did you genuinely check on your pastor/);
  assert.equal(blogResults.find(r=>r.url===path).meta,"Prophet Suglo Prosper");
});

test("eleven signs article is published with all sections, correct author and discussion", async () => {
  const {blogPages, blogResults, blogArticlePaths} = await import("../node-blog.js");
  const path = "/blog/11-signs-your-life-is-a-mess";
  const html = blogPages.get(path);
  assert.ok(blogArticlePaths.has(path));
  assert.ok(blogPages.get("/blog/").includes('href="' + path + '"'));
  assert.deepEqual([...html.matchAll(/<h2 id="section-\d+">(\d+)\./g)].map(m=>Number(m[1])), [1,2,3,4,5,6,7,8,9,10,11]);
  assert.match(html, /id="comment-form"/);
  assert.match(html, /Which of these areas would you like to work on/);
  assert.equal(blogResults.find(r=>r.url===path).meta,"Prophet Suglo Prosper");
});
