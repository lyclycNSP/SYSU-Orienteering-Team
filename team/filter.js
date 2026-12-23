const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('#site-nav');
menu?.addEventListener('click', () => {
  const expanded = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded', String(expanded));
  nav.classList.toggle('is-open', expanded);
});
function closeMenu() {
  menu.setAttribute('aria-expanded', 'false');
  nav.classList.remove('is-open');
}
nav?.addEventListener('click', event => {
  if (event.target.closest('a')) closeMenu();
});
menu?.closest('header').addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    menu.focus();
  }
});
nav?.querySelectorAll('a').forEach(link => {
  const target = new URL(link.href);
  if (!target.hash && target.pathname.replace(/index\.html$/, '') === location.pathname.replace(/index\.html$/, '')) link.setAttribute('aria-current', 'page');
});
const buttons = [...document.querySelectorAll('[data-filter]')];
const cards = [...document.querySelectorAll('[data-category]')];
const input = document.querySelector('#article-search');
const normalize = value => value.normalize('NFKC').toLocaleLowerCase();

if (input) {
  const entries = cards.map(card => {
    const body = card.dataset.search || '';
    const fields = ['.tag', 'h3', '.card-body > p'].map(selector => card.querySelector(selector)?.textContent || '');
    return { card, body, text: normalize([...fields, body].join(' ')) };
  });
  let selected = 'all';

  function update() {
    const terms = normalize(input.value).trim().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const { card, body, text } of entries) {
      card.hidden = (selected !== 'all' && card.dataset.category !== selected) || !terms.every(term => text.includes(term));
      if (card.hidden) continue;
      count++;
      const index = terms.length ? normalize(body).indexOf(terms[0]) : -1;
      let excerpt = card.querySelector('.search-excerpt');
      if (index < 0) {
        excerpt?.remove();
        continue;
      }
      if (!excerpt) {
        excerpt = document.createElement('p');
        excerpt.className = 'search-excerpt';
        card.querySelector('.card-body').append(excerpt);
      }
      excerpt.textContent = '…' + body.slice(Math.max(0, index - 25), index + 100) + '…';
    }
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === selected)));
    document.querySelector('#result-count').textContent = '共 ' + count + ' 篇';
    document.querySelector('#search-empty').hidden = count !== 0;
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    const category = params.get('category');
    selected = buttons.some(button => button.dataset.filter === category) ? category : 'all';
    input.value = params.get('q') || '';
    update();
  }

  function save() {
    const url = new URL(location.href);
    for (const [key, value] of [['q', input.value], ['category', selected === 'all' ? '' : selected]]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, '', url);
    update();
  }

  buttons.forEach(button => button.addEventListener('click', () => {
    selected = button.dataset.filter;
    save();
  }));
  input.addEventListener('input', save);
  window.addEventListener('pageshow', restore);
  window.addEventListener('popstate', restore);
  restore();
}
