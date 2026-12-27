// Оголошення з датою: після неї зникає саме, без нової публікації. Дата включно, за годинником відвідувача.
(() => {
  const two = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  for (const banner of document.querySelectorAll('.site-banner[data-until]')) if (banner.dataset.until < today) banner.remove();
})();
