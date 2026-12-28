// Мови сайту (spec/SPEC-languages.md). Чистий модуль без диска й без сторінки: ним користуються publish-build
// (у репозиторії сайту клієнта), кабінет і тести. Переклад це звичайне поле «en.home.page.h1_1» з lang і source_key;
// пункти списку прив'язані за id, а порядок і склад списку задає лише оригінал.
import { REF } from './site-render.mjs';

export const LANGUAGES = [
  { code: 'en', label: 'Англійська', name: 'English', locale: 'en_US', intl: 'en-GB' },
  { code: 'es', label: 'Іспанська', name: 'Español', locale: 'es_ES', intl: 'es-ES' },
];
export const languageOf = (code) => LANGUAGES.find((l) => l.code === code) ?? null;
export const switchKey = (code) => `settings.lang_${code}`;
export const translationKey = (code, key) => `${code}.${key}`;
export const enabledLanguages = (values) => LANGUAGES.filter((l) => values[switchKey(l.code)] === true).map((l) => l.code);

const TEXT = new Set(['text', 'richtext']);
const typeOf = (field) => field.type ?? 'text';
export const textColumns = (field) => (field.item_schema ?? []).filter((column) => TEXT.has(column.type ?? 'text')).map((column) => column.key);
// Що взагалі перекладається: написи й списки з написами. Дубль іде за головним полем (spec/SPEC-same.md).
export const isTranslatable = (field) => !field.lang && !field.same_as
  && (TEXT.has(typeOf(field)) || (typeOf(field) === 'list' && textColumns(field).length > 0));

// Перекладати треба лише те, де є українські слова: «24/7», «Wi-Fi» чи саме посилання на ціну лишаються як є.
const CYRILLIC = /[\u0400-\u04ff]/;
export const needsTranslation = (value) => typeof value === 'string' && CYRILLIC.test(value.replace(new RegExp(REF.source, 'g'), ''));
const filled = (value) => typeof value === 'string' && value.trim() !== '';
// скопійований і не змінений український оригінал перекладом не вважається
const translated = (source, translation) => filled(translation) && translation !== source;

// Які ціни, строки й контакти згадано: переклад мусить згадувати ті самі (формат посилання може бути інший).
export const refKeys = (value) => [...new Set(Array.from(String(value ?? '').matchAll(new RegExp(REF.source, 'g')), (m) => m[1]))].sort();
export const sameRefs = (source, translation) => refKeys(source).join() === refKeys(translation).join();

const itemsById = (list) => new Map((Array.isArray(list) ? list : []).map((item) => [item.id, item]));

// Значення сайту однією мовою: переклад лягає поверх оригіналу. Порожній оригінал лишається порожнім (нема
// оголошення українською, то нема й перекладеного); без перекладу стоїть оригінал.
export function languageValues(fields, values, code) {
  const out = { ...values };
  for (const field of fields) {
    if (!isTranslatable(field)) continue;
    const source = values[field.key];
    const translation = values[translationKey(code, field.key)];
    if (typeOf(field) !== 'list') {
      if (filled(source) && filled(translation)) out[field.key] = translation;
      continue;
    }
    if (!Array.isArray(source)) continue;
    const known = itemsById(translation);
    const columns = textColumns(field);
    out[field.key] = source.map((item) => {
      const own = known.get(item.id);
      if (!own) return item;
      const merged = { ...item };
      for (const column of columns) if (filled(item[column]) && filled(own[column])) merged[column] = own[column];
      return merged;
    });
  }
  return out;
}

// Чого бракує мові: [{ key, item?, column? }]. keys: перевіряти лише ці поля (або всі, крім skip).
export function missingTranslations(fields, values, code, { keys = null, skip = null } = {}) {
  const missing = [];
  for (const field of fields) {
    if (!isTranslatable(field) || (keys && !keys.has(field.key)) || skip?.has(field.key)) continue;
    const source = values[field.key];
    const translation = values[translationKey(code, field.key)];
    if (typeOf(field) !== 'list') {
      if (needsTranslation(source) && !translated(source, translation)) missing.push({ key: field.key });
      continue;
    }
    const known = itemsById(translation);
    for (const item of Array.isArray(source) ? source : []) {
      for (const column of textColumns(field)) {
        if (needsTranslation(item[column]) && !translated(item[column], known.get(item.id)?.[column])) missing.push({ key: field.key, item: item.id, column });
      }
    }
  }
  return missing;
}

// ---------- місця під нові сторінки (scripts/pages.mjs) ----------
const slotKeys = (slot) => new Set([slot.nameKey, ...slot.content]);
export const allSlotKeys = (manifest) => new Set((manifest?.slots ?? []).flatMap((slot) => [...slotKeys(slot)]));

// Значення для збірки цією мовою. Нова сторінка, перекладена не вся, цією мовою не з'являється зовсім (і в меню
// теж); решта сторінок показує оригінал там, де перекладу ще нема.
export function languageSite(fields, values, code, manifest = null) {
  const out = languageValues(fields, values, code);
  const dropped = [];
  for (const slot of manifest?.slots ?? []) {
    if (values[slot.onKey] !== true) continue;
    if (!missingTranslations(fields, values, code, { keys: slotKeys(slot) }).length) continue;
    out[slot.onKey] = false;
    dropped.push(slot.file);
  }
  return { values: out, dropped };
}
