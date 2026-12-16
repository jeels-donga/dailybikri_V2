(function () {
  try {
    if (!localStorage.getItem('ezo_token')) return;
    var raw = localStorage.getItem('ezo_theme_prefs');
    if (!raw) return;
    var parsed = JSON.parse(raw);
    var mode = parsed && parsed.themeMode;
    var isDark =
      mode === 'dark' ||
      (mode === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
    }
  } catch (e) {}
})();
