// Loaded before the page is drawn so a dark theme never flashes light first.
(() => {
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const root = document.documentElement;
  root.dataset.theme = read('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  // The markup is written in Chinese, so unless Chinese was chosen it stays hidden until translated, never for long.
  if (read('lang') !== 'zh') {
    root.classList.add('translating');
    setTimeout(() => root.classList.remove('translating'), 3000);
  }
})();
