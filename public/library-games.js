(function () {
  if (window.__libraryGamesInit) return;
  window.__libraryGamesInit = true;

  const grid = document.querySelector('.library-grid');
  if (!grid) return;

  const games = [
    { id: 'openTreeCard', icon: '🎄', title: 'Ялиночка', url: '/tree.html', game: 'tree', status: 'ready' },
    { id: 'openSnowballCard', icon: '⛄', title: 'Сніжний бій', url: '/snowball.html', game: 'snowball', status: 'ready' },
    { id: 'openAuctionCard', icon: '💰', title: 'Таємний Аукціон', url: '/auction.html', game: 'auction', status: 'soon' },
    { id: 'openPixelCard', icon: '🌈', title: 'Піксельна стіна', url: '/pixel.html', game: 'pixel', status: 'soon' },
    { id: 'openCameraCard', icon: '📸', title: 'Камера правди', url: '/camera.html', game: 'camera', status: 'soon' }
  ];

  const authGames = new Set(games.map(g => g.game));

  games.forEach(game => {
    if (document.getElementById(game.id)) return;
    const isSoon = game.status === 'soon';
    const card = document.createElement('div');
    card.id = game.id;
    card.className = `game-card${isSoon ? ' disabled' : ''}`;
    card.innerHTML = `<div class="game-card-icon">${game.icon}</div><span class="game-badge ${isSoon ? 'badge-soon' : 'badge-ready'}">${isSoon ? 'У розробці' : 'Готово'}</span><div class="game-card-title">${game.title}</div>`;
    grid.appendChild(card);

    card.addEventListener('click', () => {
      if (isSoon) {
        const notice = document.getElementById('libraryNotice');
        if (notice) notice.textContent = `${game.icon} ${game.title} зараз у розробці. База готова, реліз буде пізніше.`;
        return;
      }
      const frame = document.getElementById('tunnelFrame');
      if (!frame) return;
      const notice = document.getElementById('libraryNotice');
      if (notice) notice.textContent = '';
      try { sessionStorage.setItem('host_active_game', game.game); } catch (_) {}
      frame.dataset.game = game.game;
      frame.src = game.url;
      frame.classList.add('open');
    });
  });

  // Фіксуємо точний горизонтальний порядок 4×2 (обробники кліків зберігаються)
  const cardOrder = [
    'openLoudRaceCard',
    'openTreeCard',
    'openSnowballCard',
    'openLaserTunnelCard',
    'openShakeCard',
    'openAuctionCard',
    'openPixelCard',
    'openCameraCard'
  ];
  cardOrder.forEach(id => {
    const el = document.getElementById(id);
    if (el) grid.appendChild(el);
  });

  const frame = document.getElementById('tunnelFrame');
  if (!frame) return;
  frame.addEventListener('load', () => {
    const game = frame.dataset.game;
    if (authGames.has(game) && frame.contentWindow) {
      let password = '';
      try { password = sessionStorage.getItem('host_session_pass') || ''; } catch (_) {}
      frame.contentWindow.postMessage({ type: `${game}:auth`, password }, '*');
    }
  });
})();