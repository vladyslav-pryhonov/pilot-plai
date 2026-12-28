// Акцентний колір і логотип сайту (spec/SPEC-theme.md). Чистий модуль без диска й без сторінки: ним користуються
// onboard (позначки під логотип), publish-build (у репозиторії сайту клієнта) і кабінет (перевірка кольору).
// Опис у sites/<id>/site.json: "theme": { "accent", "shades": { "#…": частка }, "dark", "ink", "vars", "colors", "logo" }
//   shades: інші записи того самого акценту: від’ємна частка темніша за нього, додатна світліша.
//   dark: найсвітліший темний фон, на якому стоїть акцент; ink: колір напису на кнопці акценту.

export const HEX = /^#[0-9a-fA-F]{6}$/;
export const MIN_CONTRAST = 4.5;

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (list) => `#${list.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

// Контраст за WCAG (те саме рахує база: supabase/036_theme.sql).
export function luminance(hex) {
  const [r, g, b] = channels(hex).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
const mix = (hex, to, part) => toHex(channels(hex).map((v, i) => v * (1 - part) + channels(to)[i] * part));

// '' — колір годиться; 'bad' — це не код кольору; 'contrast' — на темному його не видно.
export function accentProblem(config, value) {
  if (typeof value !== 'string' || !HEX.test(value)) return 'bad';
  return contrast(value, config.dark) >= MIN_CONTRAST ? '' : 'contrast';
}

// Обраний колір або той, що на сайті. Порожнє значення означає «як на сайті».
export const chosenAccent = (config, values) => (values['theme.accent'] ? values['theme.accent'].toUpperCase() : config.accent.toUpperCase());

// Відтінок: темніший настільки, щоб напис на ньому лишався читабельним.
function shade(config, accent, part) {
  if (part >= 0) return mix(accent, '#FFFFFF', part);
  for (let step = -part; step > 0.001; step -= 0.02) {
    const out = mix(accent, '#000000', step);
    if (contrast(out, config.ink) >= MIN_CONTRAST) return out;
  }
  return accent.toUpperCase();
}

// Що на що міняти: { '#DDA23F': '#74B3C4', '#BA8329': … }. Порожньо, коли колір той самий, що на сайті.
export function recolorMap(config, accent) {
  const wanted = accent.toUpperCase();
  if (wanted === config.accent.toUpperCase()) return {};
  return Object.fromEntries([[config.accent, wanted], ...Object.entries(config.shades ?? {}).map(([from, part]) => [from, shade(config, wanted, part)])]
    .map(([from, to]) => [from.toUpperCase(), to]));
}

// Усі записи кольору в готовому файлі: #RRGGBB, %23RRGGBB (значок вкладки) і rgb()/rgba(). Один прохід.
export function recolor(text, map) {
  const list = Object.entries(map);
  if (!list.length) return text;
  const hexes = new Map(list.map(([from, to]) => [from.slice(1), to.slice(1)]));
  const triples = new Map(list.map(([from, to]) => [channels(from).join(','), channels(to).join(',')]));
  return text
    .replace(new RegExp(`(#|%23)(${[...hexes.keys()].join('|')})(?![0-9a-fA-F])`, 'gi'), (all, sign, hex) => `${sign}${hexes.get(hex.toUpperCase())}`)
    .replace(/(rgba?\(\s*)(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?=\s*[,)])/g, (all, head, r, g, b) => {
      const to = triples.get(`${r},${g},${b}`);
      return to ? `${head}${to}` : all;
    });
}

// Обчислені під час збірки (у базі їх нема): чим показати знак і чи писати назву поруч.
export function themeValues(values) {
  const own = Boolean(values['photo.logo']);
  return {
    'theme.logo': own ? 'так' : '',
    'theme.mark': own ? '' : 'так',
    'theme.name': own && values['theme.logo_name'] === true ? '' : 'так',
  };
}

// ---------- позначки під логотип (для onboard) ----------
const fail = (why) => { throw new Error(`Тема: ${why}`); };

// Місця зі знаком сайту: within — початок блоку, name — початок напису назви поруч. Без вибору сторінка
// лишається знак у знак: позначки прибирає збірка.
export function wrapLogo(template, spots, nameKey, page = '') {
  let out = template;
  // значок вкладки: той самий вибір, що й знак
  out = out.replace(/<link rel="icon"[^>]*>/, (icon) => `{{show:theme.mark}}${icon}{{/show}}{{show:theme.logo}}<link rel="icon" href="img/{{m:logo|w576}}">{{/show}}`);
  for (const spot of spots) {
    const from = out.indexOf(spot.within);
    if (from < 0) continue;                                             // не на кожній сторінці є кожне місце
    const svg = /<svg[\s\S]*?<\/svg>/.exec(out.slice(from));
    if (!svg) fail(`у ${page} після «${spot.within}» нема знака <svg>`);
    const start = from + svg.index;
    const end = start + svg[0].length;
    const size = /\sheight="(\d+)"/.exec(svg[0].slice(0, svg[0].indexOf('>')))?.[1] ?? '34';
    const img = `<img src="img/{{m:logo|w576}}" alt="{{a:${nameKey}}}" height="${size}" style="width:auto;max-width:180px;height:${size}px;object-fit:contain">`;
    out = `${out.slice(0, start)}{{show:theme.mark}}${svg[0]}{{/show}}{{show:theme.logo}}${img}{{/show}}${out.slice(end)}`;
    const at = out.indexOf(spot.name, start);
    const tag = /^<([a-z0-9]+)/.exec(spot.name)?.[1];
    if (at < 0 || !tag) fail(`у ${page} нема напису назви «${spot.name}»`);
    const close = closing(out, at, tag);
    out = `${out.slice(0, at)}{{show:theme.name}}${out.slice(at, close)}{{/show}}${out.slice(close)}`;
  }
  return out;
}

// Кінець елемента з вкладеними такими самими тегами.
function closing(html, start, tag) {
  const step = new RegExp(`<${tag}(?=[\\s>/])|</${tag}>`, 'g');
  step.lastIndex = start;
  let depth = 0;
  for (let m = step.exec(html); m; m = step.exec(html)) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return fail(`тег <${tag}> не закрито`);
}

// Поля теми для бази: колір і «в логотипі вже є назва». Фото логотипа заводиться окремо (тип image).
export function themeFields(pages) {
  const group = { key: 'site_theme', label: 'Колір і логотип', write_cap: 'settings.edit', category: 'theme' };
  const base = { pages, area: 'theme.look', section: 'theme', title: 'Колір і логотип', tokens: [], required: false, group };
  return [
    { key: 'theme.accent', type: 'token', label: 'Колір сайту', max_len: 7, pattern: '#[0-9A-Fa-f]{6}', help: 'Код кольору, наприклад #74B3C4.', ...base },
    { key: 'theme.logo_name', type: 'bool', label: 'У логотипі вже є назва', example: 'Так / Ні', ...base },
  ];
}
export const LOGO_SLOT = { id: 'logo', name: 'Логотип', kind: 'logo', where: 'Шапка, низ сторінок і значок вкладки', empty: true, files: [{ w: 576, h: 576 }] };
