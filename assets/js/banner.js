// Оголошення з датою: після неї зникає саме, без нової публікації. Дата включно, за годинником відвідувача.
(() => {
  const two = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  // усе з data-until (оголошення, пропозиція, її пункт меню) після дати зникає; з data-after навпаки, з'являється
  for (const el of document.querySelectorAll('[data-until]')) if (el.dataset.until && el.dataset.until < today) el.remove();
  for (const el of document.querySelectorAll('[data-after]')) if (el.dataset.after && el.dataset.after < today) el.hidden = false;
})();
