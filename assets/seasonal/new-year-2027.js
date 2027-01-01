/* Temporary visual-only greeting. Ghana observes UTC year-round.
 * No persistence, account state, API requests or production setting changes. */
(() => {
  const start = Date.UTC(2027, 0, 1);
  const end = Date.UTC(2027, 0, 8);
  const root = document.documentElement;
  let timer;
  let notices = [];
  // Explicit, existing public and workspace surfaces, never forms or tab panels.
  const slots = [
    ['.public-home .hero-content', true, 'Faith, prayer and purpose.'],
    ['.academy-entry-copy', true, 'A new year to learn, grow and serve.'],
    ['.member-intro', false, ''],
    ['.auth-content', false, ''],
    ['.pai-site-manager .auth-card', false, ''],
    ['.pai-site-manager .main-area', false, ''],
    ['.academy-hero', false, ''],
    ['.academy-admin-header > div', false, ''],
    ['.page-heading > div:first-child', false, ''],
    ['.finance > header > div', false, ''],
    ['.public-document .document-main', false, ''],
    ['.blog-page .blog-list', false, ''],
    ['.blog-page .post-banner', false, ''],
  ];
  function show() {
    if (notices.length) return;
    root.setAttribute('data-pai-new-year', '2027');
    const seen = new Set();
    for (const [selector, feature, detail] of slots) {
      for (const target of document.querySelectorAll(selector)) {
        if (seen.has(target)) continue;
        seen.add(target);
        const notice = document.createElement('div');
        notice.className = 'pai-new-year' + (feature ? ' pai-new-year--feature' : '');
        const mark = document.createElement('span');
        mark.className = 'pai-new-year-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '✦';
        const text = document.createElement('span');
        text.className = 'pai-new-year-copy';
        const greeting = document.createElement('strong');
        greeting.textContent = 'Happy New Year 2027';
        text.append(greeting);
        if (detail) {
          const line = document.createElement('span');
          line.className = 'pai-new-year-detail';
          line.textContent = detail;
          text.append(line);
        }
        notice.append(mark, text);
        // Place the greeting after the logo in the centered admin authentication card.
        const logo = target.matches('.auth-card') ? target.querySelector('.auth-logo') : null;
        if (logo) logo.after(notice); else target.prepend(notice);
        notices.push(notice);
      }
    }
  }
  function hide() {
    root.removeAttribute('data-pai-new-year');
    for (const notice of notices) notice.remove();
    notices = [];
  }
  function refresh() {
    clearTimeout(timer);
    const now = Date.now();
    if (now >= start && now < end) show(); else hide();
    if (now < end) timer = setTimeout(refresh, Math.max(1, Math.min(60000, (now < start ? start : end) - now)));
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  refresh();
})();
