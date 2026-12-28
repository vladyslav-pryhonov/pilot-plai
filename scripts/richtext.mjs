// Проста розмітка сайту (SPEC-content §5): **жирний**, *курсив*, [текст](посилання), абзаци, рядки списку «- ».
// Чисті функції без сторінки: розбір у блоки, збирання назад, читання з вузлів редактора. HTML не зберігається й не вставляється.

const LINK = /\[([^[\]\n]+)\]\(([^)\s]*)\)/;
const BOLD = /\*\*(?=\S)([\s\S]*?\S)\*\*/;
const ITALIC = /\*(?=[^\s*])([^*\n]*?[^\s*])\*/;
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200C\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

// Лише дозволене: http(s) без логіна перед хостом, mailto з доменом, tel з плюсом, шлях сайту.
export function safeHref(href) {
  const s = String(href ?? '');
  if (s === '' || /[\s\\]/.test(s)) return false;
  if (/^https?:\/\/[^/?#@]+\.[^/?#@]+([/?#].*)?$/.test(s)) return true;
  if (/^mailto:[^\s@<>?]+@[^\s@<>?]+\.[A-Za-z]{2,}$/.test(s)) return true;
  if (/^tel:\+[0-9]{7,15}$/.test(s)) return true;
  return /^\/(?!\/)[A-Za-z0-9/_-]*(#[a-z][a-z0-9_-]{0,49})?$/.test(s);
}

function inline(source) {
  const out = [];
  let rest = source;
  const push = (v) => {
    if (!v) return;
    if (out.at(-1)?.t === 'text') out.at(-1).v += v;
    else out.push({ t: 'text', v });
  };
  while (rest) {
    const found = [['link', LINK], ['bold', BOLD], ['italic', ITALIC]]
      .map(([kind, re]) => ({ kind, m: re.exec(rest) })).filter((x) => x.m)
      .sort((a, b) => a.m.index - b.m.index)[0];
    if (!found) { push(rest); break; }
    const { kind, m } = found;
    push(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
    if (kind !== 'link') out.push({ t: kind, c: inline(m[1]) });
    else if (safeHref(m[2])) out.push({ t: 'link', href: m[2], c: inline(m[1]) });
    else push(m[0]);                                               // небезпечне чи незрозуміле лишається звичайним текстом
  }
  return out;
}

export function parseRich(value) {
  const blocks = [];
  let lines = [];
  const flush = () => {
    if (!lines.length) return;
    const nodes = [];
    lines.forEach((line, i) => { if (i) nodes.push({ t: 'br' }); nodes.push(...inline(line)); });
    blocks.push({ type: 'p', inline: nodes });
    lines = [];
  };
  for (const line of String(value ?? '').split('\n')) {
    if (line.startsWith('- ')) {
      flush();
      if (blocks.at(-1)?.type !== 'ul') blocks.push({ type: 'ul', items: [] });
      blocks.at(-1).items.push(inline(line.slice(2)));
    } else if (line.trim() === '') flush();
    else lines.push(line);
  }
  flush();
  return blocks;
}

const clean = (v) => String(v).replace(/\u00a0/g, ' ').replace(HIDDEN, '');

function write(nodes) {
  let out = '';
  for (const node of nodes) {
    if (node.t === 'text') out += clean(node.v);
    else if (node.t === 'br') out += '\n';
    else {
      const body = write(node.c ?? []);
      const [, lead, core, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(body);
      if (!core) { out += body; continue; }                        // порожнє виділення не лишає зірочок
      if (node.t === 'bold') out += `${lead}**${core}**${tail}`;
      else if (node.t === 'italic') out += `${lead}*${core}*${tail}`;
      else out += safeHref(node.href) ? `${lead}[${core.replace(/[[\]\n]/g, '')}](${node.href})${tail}` : body;
    }
  }
  return out;
}

export function toRich(blocks) {
  let out = '';
  let last = null;
  for (const block of blocks) {
    const body = block.type === 'ul'
      ? block.items.map((item) => write(item).replace(/\n+/g, ' ').trim()).filter(Boolean).map((t) => `- ${t}`).join('\n')
      : write(block.inline).split('\n').map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/^\s+|\s+$/g, '').replace(/\n{2,}/g, '\n');
    if (!body) continue;
    if (last) out += last === 'p' && block.type === 'ul' ? '\n' : '\n\n';
    out += body;
    last = block.type;
  }
  return out.normalize('NFC');
}

// Читання з редактора: дозволені вузли стають блоками, усе інше розгортається до тексту; скрипти й стилі відкидаються.
export function readNodes(root) {
  const blocks = [];
  let open = null;
  const paragraph = () => { if (!open) { open = { type: 'p', inline: [] }; blocks.push(open); } return open; };

  const inlineOf = (node) => {
    if (node.nodeType === 3) return [{ t: 'text', v: node.textContent }];
    if (node.nodeType !== 1 || node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE') return [];
    if (node.nodeName === 'BR') return [{ t: 'br' }];
    const children = [...node.childNodes].flatMap(inlineOf);
    if (node.nodeName === 'B' || node.nodeName === 'STRONG') return [{ t: 'bold', c: children }];
    if (node.nodeName === 'I' || node.nodeName === 'EM') return [{ t: 'italic', c: children }];
    if (node.dataset?.href) return [{ t: 'link', href: node.dataset.href, c: children }];
    return children;
  };

  const walk = (node) => {
    if (node.nodeType === 1 && (node.nodeName === 'UL' || node.nodeName === 'OL')) {
      open = null;
      blocks.push({ type: 'ul', items: [...node.childNodes].filter((n) => n.nodeType === 1).map((li) => [...li.childNodes].flatMap(inlineOf)) });
      return;
    }
    if (node.nodeType === 1 && (node.nodeName === 'P' || node.nodeName === 'DIV')) {
      open = null;
      for (const child of node.childNodes) walk(child);
      open = null;
      return;
    }
    const nodes = inlineOf(node);
    if (nodes.length) paragraph().inline.push(...nodes);
  };

  for (const child of root.childNodes) walk(child);
  return blocks;
}

// Звичайний текст без розмітки: для «було → стало», схеми сайту й пошуку.
export function plainRich(value) {
  const flat = (nodes) => nodes.map((n) => (n.t === 'text' ? n.v : n.t === 'br' ? ' ' : flat(n.c))).join('');
  return parseRich(value).map((b) => (b.type === 'ul' ? b.items.map(flat).join(' ') : flat(b.inline))).join(' ').replace(/\s+/g, ' ').trim();
}

// Швидка підказка людині; остаточно вирішує база.
export function richIssue(value, maxLen) {
  if (value.length > maxLen) return 'too_long';
  if (/<[A-Za-z/!?]/.test(value)) return 'looks_like_tag';
  const links = [...value.matchAll(new RegExp(LINK, 'g'))];
  if (links.length !== value.split('](').length - 1 || links.length > 50) return 'bad_markup';
  return links.some((m) => !safeHref(m[2])) ? 'bad_link' : null;
}
