// Перемикач мови (scripts/language-switcher.mjs). Без скрипта перелік і так відкривається: це <details>.
// Тут лише звичне закриття: Escape, клік поза ним і вихід фокусом.
for (const box of document.querySelectorAll('details.lang')) {
  const close = () => { box.open = false; };
  document.addEventListener('click', (event) => { if (!box.contains(event.target)) close(); });
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !box.open) return;
    close();
    box.querySelector('summary').focus();
  });
  box.addEventListener('focusout', (event) => { if (event.relatedTarget && !box.contains(event.relatedTarget)) close(); });
}
