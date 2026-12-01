const toggle = document.getElementById('theme');
const preference = matchMedia('(prefers-color-scheme: dark)');
let choice;
try { choice = localStorage.getItem('mate-cabinet-theme'); } catch {}

function syncTheme() {
  const dark = choice === 'dark' || (choice !== 'light' && preference.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  toggle.setAttribute('aria-pressed', String(dark));
}
syncTheme();
toggle.hidden = false;
preference.addEventListener('change', syncTheme);
toggle.addEventListener('click', () => {
  choice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  syncTheme();
  try { localStorage.setItem('mate-cabinet-theme', choice); } catch {}
});
