// Шаблон і готова сторінка іншою мовою (spec/SPEC-languages.md §7). Чистий модуль: текст на вході, текст на виході.
// Написи, яких нема серед полів (календар бронювання, підписи на карті), перекладає словник розробника
// site/lang/<мова>.json: пари [«шматок шаблону», «він же цією мовою»]. Український напис, якого словник не
// знає, зупиняє збірку: напівперекладений сайт не виходить.
import { languageOf } from './languages.mjs';

const CYRILLIC = /[\u0400-\u04ff]/;

export function checkDictionary(pairs) {
  if (!Array.isArray(pairs)) throw new Error('Словник мови: потрібен список пар');
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2 || pair.some((s) => typeof s !== 'string') || !pair[0]) throw new Error('Словник мови: кожна пара це [«було», «стало»]');
    // переклад не приносить на сторінку нової розмітки чи міток: теги й «{{…}}» мусять бути ті самі, що в оригіналі
    const shape = (s) => [...(s.match(/<\/?[a-zA-Z][a-zA-Z0-9-]*|\{\{[^}]*\}\}|\$\{[^}]*\}/g) ?? [])].sort().join();
    if (shape(pair[0]) !== shape(pair[1])) throw new Error(`Словник мови: у «${pair[0].slice(0, 40)}» інші теги чи мітки`);
  }
  return [...pairs].sort((a, b) => b[0].length - a[0].length);
}

// Коментарі й адреси чужих служб відвідувач не читає: їх не перекладаємо.
const unread = (template) => template
  .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[\s;{}])\/\/[^\n]*/g, '$1')
  .replace(/\s(?:src|href)="https?:\/\/[^"]*"/g, ' ')
  .replace(/\{\{[^}]*\}\}/g, ' ');

// Українські написи, що лишились у шаблоні: перші кілька, щоб розробник знав, що дописати.
export function leftovers(template) {
  return unread(template).split('\n').map((line) => line.trim()).filter((line) => CYRILLIC.test(line))
    .map((line) => line.slice(Math.max(0, line.search(CYRILLIC) - 20), line.search(CYRILLIC) + 40));
}

// Файли поруч зі сторінкою мови лежать на теку вище: «img/…» → «../img/…». Лише в шаблоні, не в значеннях людини.
const ASSET = /(?<=["'(=]|,\s|,|url\(\s)(?:\.\/)?(?=(?:img|css|js|fonts)\/|favicon\.|apple-touch-icon|site\.webmanifest)/g;
export const liftAssets = (template) => template.replace(ASSET, '../');

export function translateTemplate(template, code, dictionary, name = '') {
  const language = languageOf(code);
  if (!language) throw new Error(`Невідома мова ${code}`);
  let out = template;
  for (const [from, to] of dictionary) out = out.split(from).join(to);
  const rest = leftovers(out);
  if (rest.length) throw new Error(`Мова ${code}: у ${name} лишились написи не зі словника: ${rest.slice(0, 3).map((s) => `«${s}»`).join(', ')}`);
  out = out.replace(/(<html[^>]*\slang=")uk(")/i, `$1${code}$2`)
    .replace(/(<meta property="og:locale" content=")uk_UA(")/g, `$1${language.locale}$2`)
    .replace(/(['"])uk-UA\1/g, `$1${language.intl}$1`);
  return liftAssets(out);
}

// Посилання на сторінку сайту від кореня («/contacts.html») лишається в межах мови. Файли (css, img…) і чужі
// адреси не чіпаємо.
export const keepLanguage = (html, code) => html.replace(/(\shref=")\/(?!\/|(?:img|css|js|fonts)\/|favicon|apple-touch|site\.webmanifest)([^"]*)(")/g, `$1/${code}/$2$3`);

// canonical і hreflang: кожна версія перелічує себе й решту, набір однаковий усюди; x-default це українська.
export function alternateTags(html, urls, own) {
  const links = Object.entries(urls).map(([code, url]) => `<link rel="alternate" hreflang="${code}" href="${url}">`);
  links.push(`<link rel="alternate" hreflang="x-default" href="${urls.uk}">`);
  const canonical = `<link rel="canonical" href="${urls[own]}">`;
  const cleaned = html.replace(/<link rel="canonical"[^>]*>\n?/g, '');
  const at = cleaned.indexOf('</head>');
  if (at < 0) throw new Error('У сторінці нема </head>');
  return `${cleaned.slice(0, at)}${canonical}\n${links.join('\n')}\n${cleaned.slice(at)}`;
}
