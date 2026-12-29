// Збирає сайт із даних публікації (spec/SPEC-publish.md, етап 3). Запускається в репозиторії сайту клієнта.
//   node scripts/publish-build.mjs <дані.json> <тека зі статичними файлами> <тека фото зі сховища> <тека-вихід> [--noindex]
// Нічого конкретного про сайт тут нема: шаблони, карти й поля лежать поруч у site/, тож той самий збирач годиться
// кожному клієнту. Будь-яка вада зупиняє все, і на сайті лишається попереднє.
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { alternateTags, checkDictionary, keepLanguage, translateTemplate } from './language-pages.mjs';
import { addSwitcher, checkSpots, versionsOf } from './language-switcher.mjs';
import { enabledLanguages, languageSite } from './languages.mjs';
import { checkPages, listSite } from './live-files.mjs';
import { planMedia } from './media-build.mjs';
import { menuValues, pageProblems, pageStates, pageUrl, sitemap, withPageDefaults } from './pages.mjs';
import { missingImages, siteSources } from './og-cards.mjs';
import { findSecrets } from './secrets-check.mjs';
import { formatRef, KEPT, renderPage, sourcesFrom, withSame } from './site-render.mjs';
import { accentProblem, chosenAccent, recolor, recolorMap } from './theme.mjs';

const here = new URL('../', import.meta.url);
const read = (root, path) => readFileSync(new URL(path, root), 'utf8');
const json = (root, path) => JSON.parse(read(root, path));
const fail = (message) => { throw new Error(message); };

// Дані приходять із мережі: перевіряємо форму й те, що зв'язки однакових написів такі самі, як у репозиторії.
export function checkPayload(payload, same) {
  const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!plain(payload) || !Number.isInteger(payload.publication) || !Number.isInteger(payload.release) || !plain(payload.values)
      || !Array.isArray(payload.links) || (payload.live !== null && !plain(payload.live))) fail('Дані публікації неповні чи зіпсовані');
  const line = (l) => `${l.key} ${l.from} ${l.form ?? '-'}`;
  const theirs = payload.links.map(line).sort().join('\n');
  if (theirs !== same.map(line).sort().join('\n')) fail('Карта однакових написів у базі й репозиторії різна: спершу оновіть репозиторій сайту');
}

// Ціни й контакти, які були на сайті, а тепер інші: у вбудованому вигляді кожного. Значення, яке тепер має інше
// поле, не застаріле. Строки не перевіряємо: «14 днів» стоїть і в гарантії, тобто дало б хибну тривогу.
export function staleValues(files, values, live, currency = '$') {
  if (!live) return [];
  const before = sourcesFrom(live);
  const now = sourcesFrom(values);
  const shown = (sources, key) => {
    if (sources[key] === undefined || sources[key] === null) return [];
    if (/^price\.|^plan\.\d+\.price$/.test(key)) return [formatRef(key, '', sources)];
    if (key === 'contacts.phone') return [sources[key], formatRef(key, 'show', sources)];
    return /^contacts\./.test(key) ? [sources[key]] : [];
  };
  const current = new Set(Object.keys(now).flatMap((key) => shown(now, key)));
  const found = [];
  for (const key of Object.keys(before)) {
    for (const old of shown(before, key)) {
      if (current.has(old)) continue;
      const escaped = old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const money = /^\$\d+$/.test(old);
      const amount = old.slice(1);
      // «3200», «3 200», а в перекладах «3,200» і «3.200», перед назвою валюти чи після UAH; «13 200» це інша сума
      const grouped = amount.replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s.,]?');
      const shownAs = money && currency !== '$'
        ? new RegExp(`(?<!\\d)(?<!\\d[\\s.,])${grouped}(?=\\s?(?:грн|₴|UAH))|(?:UAH|₴)\\s?${grouped}(?![\\s.,]?\\d)`)
        : new RegExp(money ? `${escaped}(?![0-9])` : escaped);
      // у розмітці для пошуковиків ціна стоїть без валюти
      const patterns = money ? [shownAs, new RegExp(`"(?:price|minPrice|maxPrice|lowPrice|highPrice)"\\s*:\\s*"?${amount}(?![0-9])`)] : [shownAs];
      // коментарі в коді відвідувач і пошуковик не бачать (там бувають нотатки розробника з цінами)
      for (const [name, text] of files) if (patterns.some((p) => p.test(text.replace(/<!--[\s\S]*?-->/g, '').replace(/&nbsp;/g, ' ')))) found.push({ page: name, value: old });
    }
  }
  return found;
}

// Лишене людиною як є («інша сума») перевірці старих значень не показуємо: замість нього крапка, щоб сусіди не злиплись.
const blank = (v) => (typeof v === 'string' ? v.replace(KEPT, '·') : v);
export const withoutKept = (values) => Object.fromEntries(Object.entries(values).map(([key, v]) => [key,
  Array.isArray(v) ? v.map((item) => (item && typeof item === 'object' ? Object.fromEntries(Object.entries(item).map(([k, x]) => [k, blank(x)])) : item)) : blank(v)]));

// Налаштування сайту клієнта (site/publish.json): де він живе. Підшлях (/pilot-site) і своя адреса переписуються
// в готових файлах, шаблони лишаються тими самими. Без налаштування сайт збирається для кореня, як є.
export function placeSite(text, { base = '', sourceOrigin, origin } = {}) {
  let out = text;
  if (sourceOrigin && origin) out = out.split(sourceOrigin).join(origin);
  if (base) {
    // адреси від кореня: атрибути (не «//чужий.сайт») і кожна адреса в srcset
    out = out.replace(/(\s(?:href|src|poster|action)=")\/(?!\/)/g, `$1${base}/`)
      .replace(/(\s(?:image)?srcset=")([^"]*)/g, (all, name, list) => name + list.replace(/(^|,\s*)\/(?!\/)/g, `$1${base}/`));
  }
  return out;
}

const templates = (root, dir) => readdirSync(new URL(dir, root), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? templates(root, `${dir}${e.name}/`) : [`${dir}${e.name}`]));
const EXTRA = ['llms.txt', 'js/page.js', 'js/site.js', 'site.webmanifest'];

// ---------- нові сторінки (spec/SPEC-pages.md) ----------
const WRONG = { required: 'не заповнено', page_any: 'бракує головного вмісту', slug_bad: 'адреса не годиться', slug_taken: 'адреса вже зайнята' };

// Значення й адреси файлів: меню і те, які місця стали сторінками (для мови місць буває менше).
const placed = (manifest, values) => ({
  values: { ...values, ...menuValues(manifest, values) },
  files: new Map(pageStates(manifest, values).map((s) => [s.file, s.on ? `${s.slug}.html` : null])),
});

// Місця є лише в сайту, якому їх завели. Вади на сторінках «на сайті» зупиняють усю публікацію.
function pagesOf(root, values) {
  if (!existsSync(new URL('site/pages.json', root))) return null;
  const manifest = json(root, 'site/pages.json');
  const filled = withPageDefaults(manifest, values);
  const states = pageStates(manifest, filled);
  const wrong = pageProblems(manifest, filled).map((p) => {
    const page = states.find((s) => s.slot === p.slot);
    return `${page.typeName} «${page.name || page.n}»: ${WRONG[p.problem]} (${p.key})`;
  });
  if (wrong.length) fail(`Сторінку не можна опублікувати: ${wrong.slice(0, 5).join('; ')}`);
  return { manifest, filled, ...placed(manifest, filled) };
}

// ---------- мови (spec/SPEC-languages.md) ----------
// Увімкнені мови зі словником розробника й значеннями, накладеними перекладом.
function languagesOf(root, fields, values, pages) {
  const codes = enabledLanguages(values);
  if (codes.length && ['switcher.json', 'switcher.css', 'switcher.js'].some((name) => !existsSync(new URL(`site/lang/${name}`, root)))) {
    fail('Мови увімкнені, а перемикача site/lang/switcher.* нема: спершу оновіть репозиторій сайту');
  }
  return codes.map((code) => {
    if (!existsSync(new URL(`site/lang/${code}.json`, root))) fail(`Мова ${code} увімкнена, а словника site/lang/${code}.json нема: спершу оновіть репозиторій сайту`);
    if (EXTRA.some((name) => name.endsWith('.js') && existsSync(new URL(`site/linked/${name}`, root)))) fail('Мови для цього сайту ще не підтримуються: у нього спільні скрипти з написами');
    const site = languageSite(fields, pages ? pages.filled : values, code, pages?.manifest);
    return { code, dictionary: checkDictionary(json(root, `site/lang/${code}.json`)), ...(pages ? placed(pages.manifest, site.values) : { values: site.values, files: null }) };
  });
}

// ---------- колір (spec/SPEC-theme.md) ----------
// Що на що міняти в готових файлах. Порожньо, коли сайт без теми чи колір не міняли.
export function accentMap(root, values) {
  if (!existsSync(new URL('site/theme.json', root))) return {};
  const theme = json(root, 'site/theme.json');
  const accent = chosenAccent(theme, values);
  const wrong = accentProblem(theme, accent);
  if (wrong) fail(wrong === 'contrast' ? `Колір ${accent} на темному не читається: оберіть світліший` : 'Колір записано не так: потрібен код на зразок #74B3C4');
  return recolorMap(theme, accent);
}

// Мовні версії однієї сторінки: перемикач на кожній і, коли відома адреса сайту, canonical з hreflang.
function addLanguageLinks(root, files, codes, origin) {
  const spots = checkSpots(json(root, 'site/lang/switcher.json'));
  for (const name of [...files.keys()].filter((n) => n.endsWith('.html') && !codes.some((code) => n.startsWith(`${code}/`)))) {
    const versions = [['uk', name], ...codes.map((code) => [code, `${code}/${name}`]).filter(([, file]) => files.has(file))];
    const urls = origin ? Object.fromEntries(versions.map(([code, file]) => [code, pageUrl(origin, file)])) : null;
    for (const [code, file] of versions) {
      const html = addSwitcher(files.get(file), versionsOf(name, code, codes, (other) => files.has(other)), spots);
      files.set(file, urls ? alternateTags(html, urls, code) : html);
    }
  }
  files.set('css/lang.css', read(root, 'site/lang/switcher.css'));
  files.set('js/lang.js', read(root, 'site/lang/switcher.js'));
}

// Текстові файли сайту: сторінки, llms.txt, скрипти, манифест. Без запису на диск, щоб перевіряти тестами.
// sitemapSource: власний sitemap.xml сайту, якщо є (до нього дописуються лише нові адреси).
// asis: сторінки без полів, які копіюються як є (spec/SPEC-publish-live.md): у sitemap вони теж мають бути.
export function buildPages(root, payload, { noindex = false, place = null, currency = place?.currency, sitemapSource = '', asis = place?.live?.asis ?? [] } = {}) {
  const same = json(root, 'site/same.json');
  checkPayload(payload, same);
  const fields = withSame(json(root, 'site/linked/fields.json'), same);
  const pages = pagesOf(root, payload.values);
  const values = pages ? pages.values : payload.values;
  const chosen = Object.fromEntries(Object.entries(values).filter(([k, v]) => k.startsWith('photo.') && v !== null).map(([k, v]) => [k.slice(6), v]));
  const sources = siteSources(json(root, 'site/media.json'), json(root, 'site/og.json'), sourcesFrom(values), chosen);
  const languages = languagesOf(root, fields, payload.values, pages);
  const origin = place?.origin;
  // shown: значення однією мовою; lang: null для української, інакше сторінки йдуть у теку мови
  const renderSite = (files, shown, names, lang, originals) => {
    const prefix = lang ? `${lang.code}/` : '';
    for (const file of templates(root, 'site/linked/templates/')) {
      const source = file.slice('site/linked/templates/'.length);
      const own = names?.has(source) ? names.get(source) : source;
      if (!own) continue;                                                      // місце без сторінки
      const name = `${prefix}${own}`;
      if (files.has(name)) fail(`Дві сторінки з однією адресою: ${name}`);
      let template = read(root, file);
      if (noindex) template = template.replace(/<head>/, '<head>\n<meta name="robots" content="noindex, nofollow">');
      template = template.replace(/\{\{page:url\}\}/g, () => (origin ? pageUrl(origin, name) : own))
        .replace(/\{\{page:base\}\}/g, () => (origin ? `${origin}/` : ''));
      if (lang) template = translateTemplate(template, lang.code, lang.dictionary, own);
      const html = renderPage(template, fields, shown, sources, originals);
      files.set(name, lang ? keepLanguage(html, lang.code) : html);
    }
  };
  // strip: прибрати «інші суми» перед перевіркою старих значень
  const render = (strip) => {
    const files = new Map();
    const plain = strip(values);
    renderSite(files, plain, pages?.files, null);
    for (const lang of languages) renderSite(files, strip(lang.values), lang.files, lang, plain);
    // є не в кожного сайту: у того, чиї скрипти стоять прямо в сторінках, цих файлів нема
    for (const file of EXTRA.filter((name) => existsSync(new URL(`site/linked/${name}`, root)))) files.set(file, renderPage(read(root, `site/linked/${file}`), [], {}, sources));
    return files;
  };
  const files = render((v) => v);
  if (languages.length) addLanguageLinks(root, files, languages.map((l) => l.code), origin);
  const map = (pages || languages.length) && origin
    ? sitemap([...files.keys(), ...asis].filter((name) => name.endsWith('.html') && !/(^|\/)404\.html$/.test(name)).map((name) => pageUrl(origin, name)), sitemapSource)
    : null;
  const kept = [values, ...languages.map((l) => l.values)].some((v) => JSON.stringify(withoutKept(v)) !== JSON.stringify(v));
  const stale = staleValues(kept ? render(withoutKept) : files, values, payload.live, currency);
  if (stale.length) fail(`Лишились старі значення: ${stale.slice(0, 5).map((s) => `${s.value} (${s.page})`).join(', ')}`);
  const colors = accentMap(root, values);
  const out = new Map([...files].map(([name, text]) => {
    const painted = recolor(text, colors);
    return [name, place ? placeSite(painted, place) : painted];
  }));
  if (map) out.set('sitemap.xml', map);
  return out;
}

// Справжній сайт клієнта (spec/SPEC-publish-live.md): його теку копіюємо файл за файлом, як є; сторінки з полями
// складаються з шаблонів. Невідомий файл чи сторінка зупиняють збірку, а не зникають.
function copySite(source, out, live, rendered) {
  const { files } = listSite(source, live);
  checkPages(source, files, live);
  // нові сторінки й sitemap складає збірка сама: у переліку наявних їх нема й не може бути файла з такою назвою
  const all = [...rendered];
  const added = all.filter((name) => !Object.hasOwn(live.pages, name) && name !== 'sitemap.xml');
  const known = all.filter((name) => Object.hasOwn(live.pages, name));
  if (known.sort().join() !== Object.keys(live.pages).sort().join()) fail('Шаблони й перелік сторінок різні: підключіть сайт знову');
  const taken = added.filter((name) => files.includes(name));
  if (taken.length) fail(`Адреса нової сторінки вже є серед файлів сайту: ${taken.join(', ')}`);
  for (const file of files.filter((name) => !Object.hasOwn(live.pages, name))) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    copyFileSync(join(source, file), join(out, file));
  }
}
const walk = (dir, parent = '') => readdirSync(join(dir, parent), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(dir, `${parent}${e.name}/`) : [`${parent}${e.name}`]));

// Запуск у репозиторії сайту: сторінки, фото, картинки для соцмереж, version.json.
function main(args) {
  const noindex = args.includes('--noindex');
  const [dataFile, assets, photos, outDir] = args.filter((a) => a !== '--noindex');
  if (!outDir) fail('Треба: node scripts/publish-build.mjs <дані.json> <статичні файли> <фото> <тека-вихід> [--noindex]');
  const payload = JSON.parse(readFileSync(dataFile, 'utf8'));
  const place = existsSync(new URL('site/publish.json', here)) ? json(here, 'site/publish.json') : null;
  const live = place?.live ?? null;
  const out = resolve(outDir);
  const source = resolve(assets);
  const own = join(source, 'sitemap.xml');
  const files = buildPages(here, payload, { noindex: noindex || Boolean(place?.noindex), place, sitemapSource: existsSync(own) ? readFileSync(own, 'utf8') : '' });
  // теку виходу прибираємо перед збіркою, тож вона не може бути самою текою сайту чи містити її
  if (source === out || source.startsWith(out + sep)) fail('Тека виходу не може містити теку сайту');
  rmSync(out, { recursive: true, force: true });
  // статичні файли без сторінок і старих картинок для соцмереж: їх складаємо самі, інакше стара ціна лишилась би файлом.
  // CNAME не переносимо ніколи (пілот не має забрати чужий домен). Сайт без своїх карток лишає картинки як є.
  const cards = json(here, 'site/og.json').length > 0;
  const skip = cards ? /\.html$|(^|[\\/])CNAME$|[\\/]og-[^\\/]+\.jpg$/ : /\.html$|(^|[\\/])CNAME$/;
  if (live) copySite(source, out, live, files.keys());
  else cpSync(source, out, { recursive: true, filter: (path) => !skip.test(path) });
  const node = (script, list) => {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...list], { stdio: 'inherit' });
    if (run.status !== 0) fail(`Не вдалось: ${script}`);
  };
  const tmp = mkdtempSync(join(tmpdir(), 'publish-'));
  try {
    const values = join(tmp, 'values.json');
    writeFileSync(values, JSON.stringify(payload.values));
    if (planMedia(json(here, 'site/media.json'), payload.values).length) node('media-build.mjs', [resolve(photos), values, join(out, 'img')]);
    const sources = join(tmp, 'sources.json');
    const flat = sourcesFrom(payload.values);
    writeFileSync(sources, JSON.stringify(flat));
    const hero = payload.values['photo.hero'];
    const photo = hero ? ['--photo', join(resolve(photos), 'hero', `${hero.id}-928.webp`)] : [];
    if (photo.length) { flat['photo.hero'] = hero.id; writeFileSync(sources, JSON.stringify(flat)); }
    if (cards) {
      node('og-build.mjs', [resolve(assets), join(tmp, 'og'), '--sources', sources, ...photo]);
      cpSync(join(tmp, 'og'), join(out, 'img'), { recursive: true });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // той самий колір у стилях і скриптах сайту, які копіюються як є
  const colors = accentMap(here, payload.values);
  if (Object.keys(colors).length) {
    for (const file of walk(out).filter((name) => /\.(css|js|svg|webmanifest)$/.test(name) && !files.has(name))) {
      const path = join(out, file);
      const text = readFileSync(path, 'utf8');
      const painted = recolor(text, colors);
      if (painted !== text) writeFileSync(path, painted);
    }
  }
  for (const [name, text] of files) {
    const path = join(out, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  const images = existsSync(join(out, 'img')) ? readdirSync(join(out, 'img')) : [];
  for (const [name, text] of files) {
    const missing = missingImages(text, images);
    if (missing.length) fail(`${name}: немає картинки ${missing.join(', ')}`);
  }
  if (live) {
    const secrets = findSecrets(out, walk(out));
    if (secrets.length) fail(`У сайті секрет (${secrets[0].kind}) у ${secrets[0].file}: публікацію зупинено`);
  }
  writeFileSync(join(out, 'version.json'), JSON.stringify({ release: payload.release, publication: payload.publication }));
  console.log(`Зібрано: ${files.size} файлів, версія ${payload.release}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
