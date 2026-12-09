'use strict';

const themeModes = {system: 'Sistem', light: 'Açık', dark: 'Koyu'};
const systemColor = matchMedia('(prefers-color-scheme: dark)');
let themeChoice = 'system';
try {
  const savedTheme = localStorage.getItem('hizir-tema');
  if (Object.hasOwn(themeModes, savedTheme)) themeChoice = savedTheme;
} catch {}

function applyTheme(mode) {
  if (!Object.hasOwn(themeModes, mode)) return;
  themeChoice = mode;
  const dark = mode === 'dark' || mode === 'system' && systemColor.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#121d18' : '#163e33';
}

function chooseTheme(mode) {
  applyTheme(mode);
  try { localStorage.setItem('hizir-tema', themeChoice); } catch {}
}

systemColor.addEventListener('change', () => applyTheme(themeChoice));
applyTheme(themeChoice);
