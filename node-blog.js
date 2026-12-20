// Only published, repository-authored articles belong here. The same pages are
// served by Express and rendered into the public static preview.
const origin = "https://prayerarmyinternational.com";
const ministry = "Prayer Army International";
const posts = [{
  url: "/blog/consistent-prayer-life",
  title: "How to Build a Consistent Prayer Life: 7 Practices for Growing Closer to God",
  description: "Discover seven practical, Bible-rooted ways to build a consistent prayer life and grow closer to God through prayer, faith and obedience.",
  date: "2026-12-20",
  category: "Prayer",
  image: "/assets/images/FB_IMG_1790281482379.jpg",
  alt: "The Prayer Army International congregation praying together",
  body: `
    <p>A consistent prayer life is not built through pressure or perfection. It grows through a daily decision to draw near to God, listen to His Word and bring every part of life before Him.</p>
    <p>Prayer is more than presenting a list of requests. It is fellowship with God. It is where we receive strength, surrender our plans, seek wisdom and learn to walk in faith. Whether you are beginning again or looking for a deeper relationship with God, small and faithful practices can help you grow.</p>
    <p>Here are seven ways to build a consistent prayer life.</p>
    <h2>1. Set a regular time to pray</h2>
    <p>A regular time gives prayer a clear place in your day. Choose a time when you can be attentive, whether that is early in the morning, during a quiet afternoon or before you rest at night.</p>
    <p>The goal is not to create a rigid routine that becomes a burden. The goal is to protect time for communion with God. Start with a period you can maintain, then allow your time with Him to grow naturally.</p>
    <h2>2. Begin with worship and thanksgiving</h2>
    <p>Prayer changes when we begin by remembering who God is and what He has done. Thank Him for His faithfulness, mercy, protection and presence.</p>
    <p>Worship helps move our attention from the size of a problem to the greatness of God. Even in a difficult season, there is always a reason to honour Him. Thanksgiving strengthens faith because it reminds us that God has been faithful before and remains faithful today.</p>
    <h2>3. Pray with the Bible open</h2>
    <p>God’s Word gives direction to our prayers. Read a short passage, reflect on it and turn its truth into a personal prayer.</p>
    <p>You can pray for wisdom when reading Proverbs, surrender when reading the Psalms, courage when reading the Gospels or spiritual growth when reading the letters of the New Testament. Scripture keeps prayer rooted in God’s character rather than only in our changing emotions.</p>
    <h2>4. Bring your real concerns to God</h2>
    <p>Prayer does not require you to hide your fears, questions or disappointments. Bring your whole heart to God with honesty and reverence.</p>
    <p>Tell Him where you need strength. Ask for wisdom in your family, work, ministry and decisions. Pray for healing, provision, direction and peace. God cares about every area of your life, and He invites you to cast your cares on Him.</p>
    <h2>5. Make room to listen</h2>
    <p>Prayer is not only speaking. It also includes quietness before God and a willingness to obey what He reveals through His Word and the guidance of the Holy Spirit.</p>
    <p>After you pray, remain still for a few moments. Write down a verse, conviction or direction that stands out to you. Test every impression against Scripture and pursue counsel from mature believers when you need wisdom.</p>
    <h2>6. Keep a prayer record</h2>
    <p>Writing down prayer requests and answers can help you recognise God’s faithfulness. Record the date, the request and what you are trusting God to do.</p>
    <p>Over time, your notes become a testimony. They can encourage you when you face a new challenge and remind you that God has carried you through previous seasons.</p>
    <h2>7. Pray with other believers</h2>
    <p>Personal prayer is essential, and so is praying together with the body of Christ. Corporate prayer creates unity, strengthens faith and helps us carry one another’s burdens.</p>
    <p>Join a prayer gathering, pray with your family or connect with trusted believers during the week. When believers seek God together, they encourage one another to remain faithful and expectant.</p>
    <h2>When your prayer life feels difficult</h2>
    <p>There will be seasons when prayer feels easy and seasons when it feels difficult. Do not measure God’s presence only by your feelings. Return to Him with simple, honest prayers.</p>
    <p>You can begin with a sentence: “Lord, help me draw near to You today.” You can pray a Psalm, sit quietly before God or ask another believer to pray with you. Consistency is not never struggling. It is returning to God again and again.</p>
    <section class="closing-prayer">
    <h2>A simple prayer to begin today</h2>
    <p>Father, thank You for inviting me into Your presence. Teach me to seek You with a sincere heart. Help me to build a consistent prayer life, understand Your Word and obey Your direction. Strengthen my faith, guide my decisions and make my life a witness of Your love. In Jesus’ name, amen.</p>
    </section>
    <h2>Conclusion</h2>
    <p>A consistent prayer life grows one faithful moment at a time. Set aside time, open God’s Word, pray honestly, listen carefully and stay connected to other believers.</p>
    <p>As you seek God, remember the promise of Jeremiah 29:13: “You will seek me and find me when you seek me with all your heart.” Keep drawing near. God is faithful to meet you.</p>
    <p><strong>Ready to take the next step?</strong> Set aside a quiet moment today, write down one prayer request and begin seeking God with expectation. Then <a href="/#connect">connect with Prayer Army International</a> for messages, prayer and fellowship as you grow in faith.</p>`,
}];

export const blogResults = posts.map(({ url, title, description }) => ({
  type: "blog", title, text: description, url,
}));

const listing = {
  url: "/blog",
  title: "Blog",
  description: "Read reflections on prayer, faith and Christian living from Prayer Army International.",
  image: posts[0].image,
  alt: posts[0].alt,
};

function postHeader(post, full) {
  const date = new Date(post.date).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });
  const heading = full ? "h1" : "h2";
  return `<div class="post-feature">
    <div>
      <p class="post-meta">${post.category} <time datetime="${post.date}">${date}</time></p>
      <${heading}>${post.title}</${heading}>
      ${full ? "" : `<p class="post-summary">${post.description}</p><span class="read-link">Read article <span aria-hidden="true">→</span></span>`}
    </div>
    <img src="${post.image}" alt="${full ? post.alt : ""}" width="2048" height="1365" fetchpriority="high">
  </div>`;
}

function render(page) {
  const full = page !== listing;
  const url = origin + page.url;
  const organization = { "@type": "Organization", name: ministry, url: origin + "/" };
  const schema = {
    "@context": "https://schema.org", url, description: page.description, publisher: organization,
    ...(full ? {
      "@type": "BlogPosting", headline: page.title, datePublished: page.date, author: organization,
      image: origin + page.image, mainEntityOfPage: url,
    } : {
      "@type": "Blog", name: ministry + " Blog",
      blogPost: posts.map(p => ({ "@type": "BlogPosting", headline: p.title, url: origin + p.url })),
    }),
  };
  return `<!doctype html>
<html lang="en-GH">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${page.title} | ${ministry}</title>
  <meta name="description" content="${page.description}">
  <link rel="canonical" href="${url}">
  <meta property="og:site_name" content="${ministry}">
  <meta property="og:type" content="${full ? "article" : "website"}">
  <meta property="og:title" content="${page.title}">
  <meta property="og:description" content="${page.description}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${origin + page.image}">
  <meta property="og:image:alt" content="${page.alt}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/assets/images/prayer-army-logo.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&amp;family=Playfair+Display:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/public-polish.css?v=20261220-visit">
  <link rel="stylesheet" href="/public-blog.css">
  <script src="/public-brand.js?v=20261220-blog" defer></script>
  <script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
</head>
<body class="public-document blog-page">
  <a class="skip" href="#main">Skip to content</a>
  <header class="document-header" data-public-document-header>
    <div class="document-nav">
      <a class="document-brand" data-logo-kind="crest" data-pai-brand-settings href="/" aria-label="${ministry} home">
        <span class="document-emblem"><img src="/assets/images/prayer-army-logo.png" alt="" width="191" height="115"></span>
        <span class="document-wordmark"><strong>Prayer Army</strong><small>International</small></span>
      </a>
      <nav aria-label="Blog navigation">
        <a href="/#sermons">Sermons</a><a href="/#connect">Connect</a>
        ${full ? '<a class="document-home" href="/blog">All posts</a>' : '<a class="document-home" href="/">Home</a>'}
      </nav>
    </div>
  </header>
  <main id="main">${full ? `
    <article>
      <div class="post-banner">${postHeader(page, true)}</div>
      <div class="post-body">${page.body}
      </div>
    </article>` : `
    <div class="blog-list">
      <h1>Prayer Army Blog</h1>
      ${posts.map(p => `<article><a href="${p.url}">${postHeader(p, false)}</a></article>`).join("\n")}
    </div>`}
  </main>
  <footer class="blog-footer"><div>
    <a href="/">${ministry}</a>
    <a href="#main">Back to top <span aria-hidden="true">↑</span></a>
  </div></footer>
</body>
</html>
`;
}

export const blogPages = new Map([listing, ...posts].map(page => [page.url, render(page)]));
