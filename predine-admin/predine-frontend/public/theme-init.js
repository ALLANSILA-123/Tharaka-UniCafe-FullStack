try {
  const savedTheme = localStorage.getItem('predine_theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle(
    'dark',
    savedTheme === 'dark' || (!savedTheme && prefersDark),
  );
} catch {
  // Theme initialization is optional when browser storage is unavailable.
}
