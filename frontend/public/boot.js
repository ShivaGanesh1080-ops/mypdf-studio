// Runs before first paint: restores the theme and skips the home page flash on #studio links.
try {
  const t = localStorage.getItem('mypdf_theme');
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
} catch {}
if (location.hash === '#studio' || location.hash === '#media')
  document.documentElement.classList.add('studio-first');
