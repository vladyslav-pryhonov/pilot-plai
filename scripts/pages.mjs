// Нові сторінки за готовим типом (spec/SPEC-pages.md). Чистий модуль без диска й без сторінки: ним користуються
// onboard (складає місця), publish-build (у репозиторії сайту клієнта) і кабінет (адреса, перевірки).
// Розробник наперед заводить кілька «місць» на тип; людина займає вільне, а не створює поля в базі.
// Опис у sites/<id>/site.json:
//   "pageTypes": { "base": "kedryna.html", "count": 5, "types": ["offer", "article"], "menu": [{ "within", "after", "item" }] }
// Макет типу sites/<id>/types/<тип>.html (лише вміст між шапкою й низом; «page.» стане назвою місця),
// його поля sites/<id>/types/<тип>.json. Шапка, низ, стилі й скрипт меню беруться зі сторінки base.

export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MIN = 3;
export const SLUG_MAX = 60;
export const MENU_EACH = 'pages.menu';
export const MENU_TIMED = 'pages.timed';
const RESERVED_ALWAYS = ['index', '404', 'sitemap', 'robots'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- адреса з назви: українська латиницею (постанова КМУ №55) ----------
const LETTERS = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia' };
const AT_START = { є: 'ye', ї: 'yi', й: 'y', ю: 'yu', я: 'ya' };

export function slugify(name) {
  const words = String(name ?? '').normalize('NFC').toLowerCase().replace(/['’ʼ`]/g, '').replace(/зг/g, 'zgh')
    .split(/[^a-z0-9а-щьюяєіїґ]+/).filter(Boolean)
    .map((word) => Array.from(word, (c, i) => (i === 0 && AT_START[c]) || (LETTERS[c] ?? c)).join(''));
  return words.join('-').slice(0, SLUG_MAX).replace(/-+$/, '');
}

// '' — адреса годиться; 'slug_bad' — не той вигляд; 'slug_taken' — зайнята.
export function slugProblem(slug, { reserved = [], taken = [] } = {}) {
  if (typeof slug !== 'string' || slug.length < SLUG_MIN || slug.length > SLUG_MAX || !SLUG.test(slug)) return 'slug_bad';
  return reserved.includes(slug) || RESERVED_ALWAYS.includes(slug) || taken.includes(slug) ? 'slug_taken' : '';
}

// ---------- стан місць ----------
const filled = (v) => (typeof v === 'string' ? v.trim() !== '' : Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== false);
const text = (v) => (typeof v === 'string' ? v.trim() : '');

export const pageStates = (manifest, values) => manifest.slots.map((slot) => ({
  ...slot,
  on: values[slot.onKey] === true,
  inMenu: values[slot.menuKey] === true,
  name: text(values[slot.nameKey]),
  slug: text(values[slot.slugKey]),
  used: [slot.onKey, slot.nameKey, slot.slugKey, ...slot.content].some((key) => filled(values[key])),
}));

// Що заважає опублікувати сторінки «на сайті». Те саме рахує база (supabase/035_pages.sql).
export function pageProblems(manifest, values) {
  const on = pageStates(manifest, values).filter((p) => p.on);
  const problems = [];
  for (const page of on) {
    const add = (key, problem) => problems.push({ slot: page.slot, key, problem });
    for (const key of page.required) if (!filled(values[key])) add(key, 'required');
    if (page.requiredAny && !page.requiredAny.some((key) => filled(values[key]))) add(page.requiredAny[0], 'page_any');
    const others = on.filter((p) => p !== page).map((p) => p.slug);
    const slug = page.slug && slugProblem(page.slug, { reserved: page.reserved, taken: others });
    if (slug) add(page.slugKey, slug);
  }
  return problems;
}

// ---------- меню (обчислюється під час збірки, у базі його нема) ----------
export function menuValues(manifest, values) {
  if (!manifest) return {};
  const pages = pageStates(manifest, values).filter((p) => p.on);
  const until = (p) => (DATE.test(text(values[p.untilKey])) ? text(values[p.untilKey]) : '');
  return {
    [MENU_EACH]: pages.filter((p) => p.inMenu && p.name && !slugProblem(p.slug, { reserved: p.reserved }))
      .map((p) => ({ id: p.slot, href: `${p.slug}.html`, label: p.name, until: until(p) })),
    // скрипт, що ховає прострочене, потрібен лише коли є сторінка зі строком
    [MENU_TIMED]: pages.some(until) ? 'так' : '',
  };
}

// Порожні значення списків і перемикачів місця: у версії порожнього поля нема зовсім.
export function withPageDefaults(manifest, values) {
  if (!manifest) return values;
  const out = { ...values };
  for (const slot of manifest.slots) {
    for (const key of slot.lists) if (!Array.isArray(out[key])) out[key] = [];
    for (const key of [slot.onKey, slot.menuKey]) if (typeof out[key] !== 'boolean') out[key] = false;
  }
  return out;
}

// ---------- sitemap ----------
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const pageUrl = (origin, file) => `${origin}/${file.replace(/(^|\/)index\.html$/, '$1')}`;

// existing: власний файл сайту, якщо є: його рядки лишаються, дописуємо тільки нові адреси.
export function sitemap(urls, existing = '') {
  const line = (url) => `  <url><loc>${xml(url)}</loc></url>\n`;
  if (!existing) return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(line).join('')}</urlset>\n`;
  const end = existing.lastIndexOf('</urlset>');
  if (end < 0) throw new Error('У sitemap.xml сайту нема </urlset>: дописати сторінки нікуди');
  const added = urls.filter((url) => !existing.includes(`>${xml(url)}<`)).map(line).join('');
  return `${existing.slice(0, end)}${added}${existing.slice(end)}`;
}

// ---------- складання місць із типу (для onboard) ----------
const fail = (why) => { throw new Error(`Нові сторінки: ${why}`); };
const WHERE = { page: 'Сторінка', body: 'Вміст', search: 'Для пошуковиків' };

// Поля, які є в кожного типу. Порядок тут це порядок на екрані.
const COMMON = [
  { key: 'show_page', type: 'bool', label: 'Показувати на сайті', part: 'page', example: 'На сайті / Чернетка' },
  { key: 'show_menu', type: 'bool', label: 'Пункт у меню', part: 'page', example: 'Показано / Сховано' },
  { key: 'name', label: 'Назва в меню', max: 24, required: true, part: 'page' },
  { key: 'slug', type: 'token', label: 'Адреса', max: 60, required: true, part: 'page', pattern: '[a-z0-9]+(-[a-z0-9]+)*', help: 'Малі латинські літери, цифри й дефіс. Після зміни старе посилання з реклами й месенджерів перестане відкриватися.' },
  { key: 'h1', label: 'Головний заголовок', max: 80, required: true, part: 'page' },
  { key: 'photo_alt', label: 'Опис головного фото', max: 120, required: true, part: 'page' },
];
const SEARCH = [
  { key: 'title', label: 'Назва вкладки', max: 70, required: true, part: 'search' },
  { key: 'description', label: 'Опис для Google', max: 170, required: true, part: 'search' },
];

const fieldOf = (slot, typeTitle, n, group, f) => ({
  key: `${slot}.${f.key}`,
  ...(f.type && f.type !== 'text' ? { type: f.type } : {}),
  label: `${typeTitle} ${n}: ${f.label}`,
  pages: [`${slot}.html`],
  area: `${slot}.${f.part}`,
  section: f.part,
  title: WHERE[f.part] ?? fail(`невідома частина «${f.part}»`),
  tokens: [],
  required: false,                                                  // обов'язковість лише для сторінок «на сайті»
  group,
  ...(f.max ? { max_len: f.max } : {}),
  ...(f.example ? { example: f.example } : {}),
  ...(f.pattern ? { pattern: f.pattern, help: f.help } : {}),
  ...(f.type === 'list' ? { min_items: 0, max_items: f.maxItems ?? 8, item_schema: f.items } : {}),
});

// Голову сторінки беремо з base (значки, шрифти, стилі), але назву, опис і картинку ставимо свої.
function headOf(base) {
  const head = base.slice(0, base.indexOf('<body'))
    .replace(/<title>[\s\S]*?<\/title>\n?/, '')
    .replace(/<meta (?:name="description"|property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\n?/g, '')
    .replace(/<link rel="canonical"[^>]*>\n?/g, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, '');
  const meta = '<title>{{t:page.title}}</title>\n'
    + '<meta name="description" content="{{a:page.description}}">\n'
    + '<meta property="og:type" content="article">\n'
    + '<meta property="og:title" content="{{a:page.title}}">\n'
    + '<meta property="og:description" content="{{a:page.description}}">\n'
    + '<meta property="og:image" content="{{page:base}}img/{{m:page_hero|w1600}}">\n'
    + '<link rel="canonical" href="{{page:url}}">\n';
  const at = head.lastIndexOf('</head>');
  if (at < 0) fail('у сторінці base нема </head>');
  return `${head.slice(0, at)}${meta}${head.slice(at)}`;
}

function composed(base, body) {
  const part = (from, to) => {
    const a = base.indexOf(from);
    const b = base.indexOf(to, a);
    if (a < 0 || b < 0) fail(`у сторінці base нема «${from}…${to}»`);
    return base.slice(a, b + to.length);
  };
  const header = part('<header', '</header>').replace(/ class="active"/g, '');
  const footer = part('<footer', '</footer>');
  const after = base.indexOf(footer) + footer.length;
  const end = base.lastIndexOf('</body>');
  if (end < after) fail('у сторінці base нема </body> після </footer>');
  return `${headOf(base)}<body>\n\n${header}\n\n<main>\n${body.trim()}\n</main>\n\n${footer}${base.slice(after, end)}</body>\n</html>\n`;
}

const forSlot = (template, slot) => template
  .replace(/\{\{(t|a|j|r|d|show|each):page\./g, `{{$1:${slot}.`)
  .replace(/\{\{m:page_hero\|/g, `{{m:${slot}_hero|`);

// Пункти меню: порожній список не лишає на сторінці нічого, тож сайт без нових сторінок той самий знак у знак.
// Місце: у куску, що починається з within, після тексту after або перед посиланням з написом beforeLink.
export function menuMarks(template, spots, page = '') {
  let out = template;
  for (const spot of spots) {
    const from = out.indexOf(spot.within);
    const found = from < 0 ? -1 : out.indexOf(spot.after ?? spot.beforeLink, from);
    const cut = found < 0 ? -1 : spot.after ? found + spot.after.length : out.lastIndexOf('<a ', found);
    if (cut < 0) fail(`у ${page} нема місця для меню (${spot.within} … ${spot.after ?? spot.beforeLink})`);
    out = `${out.slice(0, cut)}{{each:${MENU_EACH}}}${spot.item}{{/each}}${out.slice(cut)}`;
  }
  const end = out.lastIndexOf('</body>');
  return `${out.slice(0, end)}{{show:${MENU_TIMED}}}<script src="js/banner.js" defer></script>{{/show}}${out.slice(end)}`;
}

export const slotNames = (spec) => (spec?.types ?? []).flatMap((type) => Array.from({ length: spec.count }, (_, i) => ({ slot: `${type}${i + 1}`, type, n: i + 1, file: `${type}${i + 1}.html` })));

// templates, fields, values: сайт після цін і списків. types: { offer: { title, photoWhere, fields, html } }.
// reserved: назви вже наявних сторінок сайту (без .html). Нічого не міняє на місці.
export function applyPages(spec, { templates, fields, values, types, reserved = [] }) {
  if (!Number.isInteger(spec?.count) || spec.count < 1 || spec.count > 20) fail('"count": від 1 до 20 місць на тип');
  const base = templates[spec.base] ?? fail(`нема сторінки base «${spec.base}»`);
  const taken = [...new Set([...reserved, ...Object.keys(templates).map((name) => name.replace(/\.html$/, ''))])].sort();
  const out = { templates: { ...templates }, fields: [...fields], values: { ...values } };
  const manifest = { slots: [] };
  const media = [];

  for (const { slot, type, n, file } of slotNames(spec)) {
    const def = types[type] ?? fail(`нема опису типу «${type}»`);
    if (!/^[a-z]+$/.test(type) || Object.hasOwn(templates, file)) fail(`тип «${type}» називається як наявна сторінка`);
    const group = { key: `page_${slot}`, label: `${def.title} ${n}`, write_cap: 'content.edit', category: 'pages' };
    const all = [...COMMON, ...def.fields, ...SEARCH];
    out.templates[file] = forSlot(composed(base, def.html), slot);
    for (const f of all) {
      out.fields.push(fieldOf(slot, def.title, n, group, f));
      out.values[`${slot}.${f.key}`] = f.type === 'bool' ? false : f.type === 'list' ? [] : null;
    }
    const key = (name) => `${slot}.${name}`;
    const photoKey = `photo.${slot}_hero`;
    manifest.slots.push({
      slot, type, typeName: def.title, n, file, group: group.key,
      onKey: key('show_page'), menuKey: key('show_menu'), nameKey: key('name'), slugKey: key('slug'), photoKey,
      ...(all.some((f) => f.key === 'until') ? { untilKey: key('until') } : {}),
      required: [...all.filter((f) => f.required).map((f) => key(f.key)), photoKey],
      requiredAny: def.requiredAny ? def.requiredAny.map(key) : null,
      content: [...all.filter((f) => !['show_page', 'show_menu', 'name', 'slug'].includes(f.key)).map((f) => key(f.key)), photoKey],
      lists: all.filter((f) => f.type === 'list').map((f) => key(f.key)),
      reserved: taken,
    });
    media.push({
      id: `${slot}_hero`, name: `${def.title} ${n}: головне фото`, kind: 'photo', shelf: 'Фото нових сторінок',
      alt: key('photo_alt'), where: `Нова сторінка «${def.title} ${n}»`, empty: true, files: [{ w: 1600, h: 1067 }],
    });
  }

  // меню на всіх сторінках, разом із новими
  for (const [name, template] of Object.entries(out.templates)) out.templates[name] = menuMarks(template, spec.menu ?? [], name);
  return { ...out, manifest, media };
}
