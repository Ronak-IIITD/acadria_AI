// Run before the app stylesheet loads so the first canvas matches the user's choice.
(() => {
  let theme;
  try {
    theme = localStorage.getItem('theme');
  } catch {
    // Follow the system when storage is blocked.
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const color = theme === 'dark' ? '#101F19' : '#F7F6EF';
  const root = document.documentElement;
  root.classList.add(theme);
  root.style.backgroundColor = color;
  document.querySelector('meta[name="theme-color"]').content = color;
})();
