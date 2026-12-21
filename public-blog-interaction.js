(() => {
  const discussion = document.querySelector('[data-article]');
  if (!discussion) return;
  const form = document.querySelector('#comment-form'), comments = document.querySelector('#blog-comments');
  const status = document.querySelector('#discussion-status'), feedback = document.querySelector('#feedback');
  const share = document.querySelector('#blog-share'), size = document.querySelector('#blog-textsize');
  const post = document.querySelector('.post-body'), progress = document.querySelector('.progress i');
  const path = discussion.dataset.article;
  const endpoint = '/api/rest/v1/blog_comments';
  const control = form.querySelector('button[type=submit]');
  const updateProgress = () => {
    const top = post.getBoundingClientRect().top, height = Math.max(1, post.offsetHeight - innerHeight);
    progress.style.width = Math.min(100, Math.max(0, -top / height * 100)) + '%';
  };
  addEventListener('scroll', updateProgress, {passive: true}); addEventListener('resize', updateProgress); updateProgress();
  size.hidden = false; share.hidden = false;
  size.onclick = () => {
    const enlarged = post.classList.toggle('large-text');
    size.setAttribute('aria-pressed', String(enlarged)); size.setAttribute('aria-label', enlarged ? 'Normal text' : 'Larger text');
    updateProgress();
  };
  share.onclick = async () => {
    const url = document.querySelector('link[rel=canonical]')?.href || location.href;
    try {
      if (navigator.share) { await navigator.share({title: document.title, url}); return; }
      await navigator.clipboard.writeText(url);
      share.textContent = 'Copied'; setTimeout(() => {share.textContent = 'Share';}, 2000);
    } catch (error) {
      if (error.name !== 'AbortError') window.prompt('Copy this article link:', url);
    }
  };
  document.querySelectorAll('.reader-toc a').forEach(link => link.addEventListener('click', () => {
    link.closest('details').open = false;
  }));
  async function responseJson(url, init) {
    const res = await fetch(url, {cache: 'no-store', ...init});
    if (!res.ok) throw new Error(res.status === 429 ? 'Too many comments. Please try again later.' : 'The discussion could not be reached. Please try again.');
    return res.json();
  }
  let token = '', tokenTime = 0;
  async function loadToken() {
    const data = await responseJson('/api/form-token');
    if (typeof data.token !== 'string') throw new Error('Comments are not available right now.');
    token = data.token; tokenTime = Date.now();
  }
  function render(rows) {
    if (!Array.isArray(rows)) throw new Error('Comments are unavailable.');
    comments.replaceChildren();
    status.textContent = rows.length ? '' : 'Be the first to share a reflection.';
    for (const row of rows) {
      const item = document.createElement('div'); item.className = 'reader-comment';
      const avatar = document.createElement('span'); avatar.className = 'initials'; avatar.setAttribute('aria-hidden','true');
      const name = String(row.name || 'Reader'); avatar.textContent = name.trim().split(/\s+/).slice(0,2).map(x => Array.from(x)[0] || '').join('').toUpperCase();
      const detail = document.createElement('div'), author = document.createElement('strong'), date = document.createElement('small'), body = document.createElement('p');
      author.textContent = name; body.textContent = String(row.comment || '');
      const stamp = new Date(row.created_at); date.textContent = Number.isNaN(stamp.getTime()) ? '' : stamp.toLocaleDateString('en-GH',{dateStyle:'medium',timeZone:'Africa/Accra'});
      detail.append(author,date,body); item.append(avatar,detail); comments.append(item);
    }
  }
  async function loadComments() {
    render(await responseJson(endpoint + '?article_path=' + encodeURIComponent(path)));
  }
  Promise.all([loadComments(),loadToken()]).then(()=> {form.hidden = false;}).catch(() => {
    status.textContent = 'Reader discussions are unavailable right now. You can continue reading.';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (control.disabled) return;
    control.disabled = true; feedback.textContent = 'Submitting for review…';
    try {
      if (!token || Date.now() - tokenTime > 3 * 3600000) await loadToken();
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 2100 - (Date.now() - tokenTime))));
      const data = Object.fromEntries(new FormData(form));
      const res = await fetch(endpoint, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,article_path:path,_ft:token})});
      if (!res.ok) {
        if (res.status === 400) token = '';
        throw new Error(res.status === 429 ? 'Too many comments. Please try again later.' : 'Could not submit your comment. Please try again.');
      }
      form.reset(); feedback.textContent = 'Thank you. Your comment has been submitted for review.';
    } catch (err) { feedback.textContent = err.message || 'Could not submit the comment. Please try again.'; }
    finally { control.disabled = false; }
  });
})();
