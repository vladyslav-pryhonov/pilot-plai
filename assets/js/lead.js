// Форма заявки на сайті клієнта → функція lead (spec/SPEC-site-leads.md). Один файл для всіх сайтів: руками не правити,
// усе своє сайт задає в розмітці форми (site-kit/README.md). Секретів тут нема. «Дякуємо» лише після відповіді ok:
// якщо не вийшло, набране лишається, а людина бачить, куди написати напряму.
const TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const MESSAGES = {
  contact: 'Вкажіть Telegram, телефон або пошту.',
  contactNoEmail: 'Вкажіть телефон або Telegram.',
  phone: 'Перевірте номер, наприклад 097 123 45 67.',
  telegram: 'example_pilot',
  email: 'Перевірте пошту.',
  consent: 'Потрібна згода на обробку даних.',
  sending: 'Надсилаю…',
  tick: 'Поставте галочку у віконці, і заявка відправиться.',
  rate: 'Забагато заявок поспіль. Спробуйте пізніше або напишіть нам напряму.',
  captcha: 'Не вдалося підтвердити, що ви людина. Натисніть кнопку ще раз або напишіть нам напряму.',
  invalid: 'Перевірте поля й спробуйте ще раз.',
  unavailable: 'Не надіслалося. Напишіть нам напряму, контакти є на цій сторінці.',
};

export function normalizePhone(raw, code = '') {
  const text = String(raw ?? '').trim();
  if (!text || /[^\d\s()+-]/.test(text)) return text;
  let digits = text.replace(/\D/g, '');
  if (code) {                                                   // код країни обрано окремо
    const prefix = code.replace(/\D/g, '');
    if (digits.startsWith(prefix) && (text.startsWith('+') || digits.length >= prefix.length + 9)) digits = digits.slice(prefix.length);
    if (['+380', '+44', '+49'].includes(code)) digits = digits.replace(/^0/, '');
    return digits ? code + digits : '';
  }
  if (text.startsWith('+')) return `+${digits}`;
  if (/^0\d{9}$/.test(digits)) return `+38${digits}`;
  return /^380\d{9}$/.test(digits) ? `+${digits}` : digits;
}

export function normalizeTelegram(raw) {
  const nick = String(raw ?? '').trim().replace(/^(https?:\/\/)?(t|telegram)\.me\//i, '').replace(/^@+/, '');
  return nick ? `@${nick}` : '';
}

// Поля за name; послуга: name="service" або натиснута кнопка з data-service; свої поля: data-detail="ключ".
export function collect(form) {
  const value = (name) => { const item = form.elements[name]; return typeof item?.value === 'string' ? item.value.trim() : ''; };
  const details = {};
  for (const field of form.querySelectorAll('[data-detail]')) {
    if (field.value.trim()) details[field.dataset.detail] = field.value.trim();
  }
  const all = {
    name: value('name'),
    telegram: normalizeTelegram(value('telegram')),
    phone: normalizePhone(value('phone'), value('phone_code')),
    email: value('email'),
    message: value('message'),
    service: value('service') || form.querySelector('[data-service][aria-pressed="true"]')?.dataset.service || '',
    website: value('website'),                                  // приманка: людина її не бачить
  };
  const data = Object.fromEntries(Object.entries(all).filter(([, v]) => v));
  data.consent = form.elements.consent?.checked === true;
  if (Object.keys(details).length) data.details = details;
  return data;
}

// null або [поле, що сказати]. Остаточно перевіряє база; тут лише щоб людина не чекала відповіді через описку.
export function check({ telegram, phone, email, consent }, hasEmail = true) {
  if (!telegram && !phone && !email) return hasEmail ? ['telegram', MESSAGES.contact] : ['phone', MESSAGES.contactNoEmail];
  if (phone && !/^\+\d{7,15}$/.test(phone)) return ['phone', MESSAGES.phone];
  if (telegram && !/^@[A-Za-z0-9_]{4,32}$/.test(telegram)) return ['telegram', MESSAGES.telegram];
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return ['email', MESSAGES.email];
  return consent ? null : ['consent', MESSAGES.consent];
}

export function sourceOf({ pathname, search }) {
  const marks = new URLSearchParams([...new URLSearchParams(search)].filter(([key]) => key.startsWith('utm_'))).toString();
  return marks ? `${pathname}?${marks}` : pathname;
}

// Відправка: 'ok' | 'rate' | 'captcha' | 'invalid' | 'unavailable'. Номер заявки той самий, доки не змінились поля:
// повтор після обриву не створить дубля.
export function createSender({ endpoint, consentVersion, fetch, randomId }) {
  let last = null;
  return async (data, token, source) => {
    const print = JSON.stringify(data);
    if (last?.print !== print) last = { print, id: randomId() };
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, request_id: last.id, consent_version: consentVersion, source, token }),
        signal: AbortSignal.timeout(15000),
      });
      const answer = await response.json();
      if (response.ok && answer.result === 'ok') { last = null; return 'ok'; }
      return ['rate', 'captcha', 'invalid'].includes(answer.error) ? answer.error : 'unavailable';
    } catch { return 'unavailable'; }
  };
}

// Перевірку людини вантажимо лише коли почали заповнювати форму: хто не пише, того Cloudflare не бачить.
let turnstileScript;
function loadTurnstile() {
  turnstileScript ??= new Promise((done, fail) => {
    const script = document.createElement('script');
    script.src = TURNSTILE;
    script.onload = () => done(window.turnstile);
    script.onerror = () => { turnstileScript = undefined; script.remove(); fail(new Error('turnstile')); };
    document.head.append(script);
  });
  return turnstileScript;
}

export function attach(form) {
  const { endpoint, sitekey, consent } = form.dataset;
  const status = form.querySelector('[data-lead-status]');
  const box = form.querySelector('[data-lead-captcha]');
  const button = form.querySelector('[type="submit"]');
  const done = document.querySelector(form.dataset.done || '[data-lead-done]');
  const send = createSender({ endpoint, consentVersion: consent, fetch: (...args) => fetch(...args), randomId: () => crypto.randomUUID() });
  let widget = null;
  let token = '';
  let waiting = null;                                           // хто чекає на токен
  let interactive = false;
  let busy = false;
  // state: info (чекаємо) чи error; колір задає сайт за [data-state]
  const say = (text, state = 'error') => { status.textContent = text; status.dataset.state = state; };
  const give = (value) => { token = value; waiting?.(value); };

  async function prepare() {
    if (widget !== null) return;
    widget = undefined;                                         // вже вантажиться
    try {
      const turnstile = await loadTurnstile();
      widget = turnstile.render(box, {
        sitekey,
        action: 'lead',
        appearance: 'interaction-only',                         // віконце видно лише за підозри
        callback: give,
        'expired-callback': () => { token = ''; },
        'error-callback': () => give(''),
        'before-interactive-callback': () => { interactive = true; if (busy) say(MESSAGES.tick, 'info'); },
      });
    } catch { widget = null; give(''); }
  }

  const waitToken = () => new Promise((resolve) => {
    if (token) return resolve(token);
    const end = (value) => { clearTimeout(timer); waiting = null; resolve(value); };
    const timer = setTimeout(() => end(''), interactive ? 90000 : 20000);
    waiting = end;
    return undefined;
  });

  form.addEventListener('focusin', prepare, { once: true });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    for (const field of form.querySelectorAll('[aria-invalid="true"]')) field.removeAttribute('aria-invalid');
    const data = collect(form);
    const wrong = check(data, Boolean(form.elements.email));
    if (wrong) {
      const [name, message] = wrong;
      say(message);
      let field = form.elements[name];
      // поле Telegram на телефоні може бути сховане перемикачем: тоді ведемо на телефон
      if (name === 'telegram' && field && !field.getClientRects().length) field = form.elements.phone ?? field;
      field?.setAttribute?.('aria-invalid', 'true');
      return field?.focus?.();
    }
    if (!endpoint || !sitekey) return say(MESSAGES.unavailable);
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    say(interactive ? MESSAGES.tick : MESSAGES.sending, 'info');
    await prepare();
    const value = await waitToken();
    say(MESSAGES.sending, 'info');
    const result = value ? await send(data, value, sourceOf(location)) : 'captcha';
    busy = false;
    button.removeAttribute('aria-disabled');
    token = '';                                                 // токен одноразовий
    if (widget) window.turnstile.reset(widget);
    if (result !== 'ok') return say(MESSAGES[result]);
    say('', 'info');
    form.hidden = true;
    if (done) { done.hidden = false; done.tabIndex = -1; done.focus(); }
    form.dispatchEvent(new CustomEvent('lead:sent', { bubbles: true, detail: { service: data.service ?? '' } }));
    return undefined;
  });
}

if (typeof document !== 'undefined') for (const form of document.querySelectorAll('form[data-lead]')) attach(form);
