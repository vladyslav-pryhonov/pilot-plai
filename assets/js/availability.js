// Зайняті ночі для календаря сайту (spec/SPEC-crm-bookings.md). Однаковий для всіх сайтів, копіюється в
// js/availability.js. Адресу бере з форми заявки (data-endpoint): та сама функція, лише «availability».
// Календар сайту слухає подію «availability»: detail = { код: [[заїзд, виїзд], …] }, дати «РРРР-ММ-ДД».
// Не прочиталось: дати лишаються доступними, а під календарем написано, що вільність підтвердять у відповідь
// (заявка однаково не бронює сама).

const WORDS = {
  uk: 'Не вдалося перевірити зайнятість: вільність дат підтвердимо у відповідь.',
  en: 'We could not check availability: we will confirm your dates in our reply.',
  es: 'No hemos podido comprobar la disponibilidad: confirmaremos las fechas al responder.',
};

export const availabilityUrl = (endpoint) => (/^https:\/\/[^\s?#]+\/functions\/v1\/lead$/.test(endpoint ?? '') ? endpoint.replace(/lead$/, 'availability') : null);

// Лише коди й пари дат: чуже в календар не потрапляє.
export function readBusy(body) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const busy = body?.busy;
  if (!busy || typeof busy !== 'object' || Array.isArray(busy)) return null;
  return Object.fromEntries(Object.entries(busy).filter(([, ranges]) => Array.isArray(ranges))
    .map(([code, ranges]) => [code, ranges.filter((r) => Array.isArray(r) && day.test(r[0]) && day.test(r[1]) && r[0] < r[1])]));
}

async function start(doc) {
  const form = doc.querySelector('form[data-lead]');
  const url = availabilityUrl(form?.dataset.endpoint);
  if (!url) return;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const busy = response.ok ? readBusy(await response.json()) : null;
    if (!busy) throw new Error(String(response.status));
    doc.dispatchEvent(new CustomEvent('availability', { detail: busy }));
  } catch {
    const after = doc.getElementById('calRangeText');
    if (!after) return;
    const note = doc.createElement('p');
    note.className = 'cal-note';
    note.setAttribute('role', 'status');
    note.textContent = WORDS[doc.documentElement.lang] ?? WORDS.uk;
    after.after(note);
  }
}

if (typeof document !== 'undefined') start(document);
