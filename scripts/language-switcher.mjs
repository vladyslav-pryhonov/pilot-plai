// Перемикач мови на сайті клієнта (spec/SPEC-languages.md): кнопка з переліком у шапці й рядок у меню телефону.
// Чистий модуль: розмітка складається з назв мов і наших адрес, значень людини тут нема. Вигляд і місця свої в
// кожного сайту: sites/<id>/lang/switcher.css і switcher.json; поведінка спільна: site-kit/lang.js.
const NAMES = {
  uk: { code: 'UA', name: 'Українська', label: 'Мова сайту' },
  en: { code: 'EN', name: 'English', label: 'Site language' },
  es: { code: 'ES', name: 'Español', label: 'Idioma del sitio' },
};

const GLOBE = '<svg class="lang__globe" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.4 3.9 5.4 3.9 9S14.6 18.6 12 21c-2.6-2.4-3.9-5.4-3.9-9S9.4 5.4 12 3z"/></svg>';
const CHEVRON = '<svg class="lang__chevron" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5"/></svg>';

// Де на сторінці стати: header — одразу після цього тега, menu — перед кінцем цього блоку (у ньому нема вкладених).
export function checkSpots(spots) {
  for (const key of ['header', 'menu']) {
    if (typeof spots?.[key] !== 'string' || !/^<div [^<>]+>$/.test(spots[key])) throw new Error(`Перемикач мови: у switcher.json нема місця «${key}»`);
  }
  return spots;
}

// Адреси відносні, щоб працювали і в підтеці (/pilot-site). Мови, якою цієї сторінки нема, ведемо на її головну.
export function versionsOf(name, own, codes, has) {
  const up = own === 'uk' ? '' : '../';
  return ['uk', ...codes].map((code) => {
    const folder = code === 'uk' ? '' : `${code}/`;
    const href = `${up}${folder}${has(`${folder}${name}`) ? name : 'index.html'}`;
    return { code, href, current: code === own };
  });
}

const link = (v, inner, extra = '') => `<a href="${v.href}" hreflang="${v.code}" lang="${v.code}"${extra}${v.current ? ' aria-current="true"' : ''}>${inner}</a>`;

export function switcherHtml(versions) {
  const own = versions.find((v) => v.current);
  const { code, label } = NAMES[own.code];
  const items = versions.map((v) => `<li>${link(v, `<span>${NAMES[v.code].name}</span><b aria-hidden="true">${NAMES[v.code].code}</b>`)}</li>`).join('');
  return `<details class="lang"><summary aria-label="${code}, ${label}">${GLOBE}<span class="lang__code">${code}</span>${CHEVRON}</summary><ul class="lang__list">${items}</ul></details>`;
}

export function menuHtml(versions) {
  const { label } = NAMES[versions.find((v) => v.current).code];
  return `<div class="lang-row" role="group" aria-label="${label}">${versions.map((v) => link(v, NAMES[v.code].name)).join('')}</div>`;
}

export function addSwitcher(html, versions, spots) {
  const own = versions.find((v) => v.current);
  const up = own.code === 'uk' ? '' : '../';
  const cut = (at, what, text) => {
    if (at < 0) throw new Error(`Перемикач мови: на сторінці нема місця (${what})`);
    return `${html.slice(0, at)}${text}${html.slice(at)}`;
  };
  let from = html.indexOf(spots.header);
  html = cut(from < 0 ? -1 : from + spots.header.length, spots.header, switcherHtml(versions));
  from = html.indexOf(spots.menu);
  html = cut(from < 0 ? -1 : html.indexOf('</div>', from), spots.menu, menuHtml(versions));
  html = cut(html.indexOf('</head>'), '</head>', `<link rel="stylesheet" href="${up}css/lang.css">\n`);
  return cut(html.lastIndexOf('</body>'), '</body>', `<script src="${up}js/lang.js" defer></script>\n`);
}
