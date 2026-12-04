// Menú de inicio (el HTML está en index.html; los modos añaden sus propios botones) y auto-actualización.
export function initStartMenu() {
  document.getElementById('play-button').addEventListener('click', () => {
    document.getElementById('start-menu').remove();
  });
}

/** Si GitHub Actions publica un build nuevo (version.json cambia), recarga la página. */
export function initAutoUpdate() {
  const cur = document.querySelector('meta[name="build-id"]').content;
  if (cur === 'dev') return;
  setInterval(() => {
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (j.build && j.build !== cur) location.reload(); })
      .catch(() => {});
  }, 20000);
}
