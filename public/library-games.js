(function () {
  const grid = document.querySelector('.library-grid');
  if (!grid) return;

  const games = [
    { id: 'openAuctionCard', icon: '💰', title: 'Грошовий аукціон / Блеф', url: '/auction.html', game: 'auction' },
    { id: 'openPixelCard', icon: '🌈', title: 'Піксельна стіна', url: '/pixel.html', game: 'pixel' }
  ];

  games.forEach(game => {
    if (document.getElementById(game.id)) return;
    const card = document.createElement('div');
    card.id = game.id;
    card.className = 'game-card';
    card.innerHTML = `<div class="game-card-icon">${game.icon}</div><span class="game-badge badge-ready">Готово</span><div class="game-card-title">${game.title}</div>`;
    grid.appendChild(card);

    card.addEventListener('click', () => {
      const frame = document.getElementById('tunnelFrame');
      if (!frame) return;
      try { sessionStorage.setItem('host_active_game', game.game); } catch (_) {}
      frame.dataset.game = game.game;
      frame.src = game.url;
      frame.classList.add('open');
    });
  });

  const frame = document.getElementById('tunnelFrame');
  if (!frame) return;
  frame.addEventListener('load', () => {
    const game = frame.dataset.game;
    if ((game === 'auction' || game === 'pixel') && frame.contentWindow) {
      let password = '';
      try { password = sessionStorage.getItem('host_session_pass') || ''; } catch (_) {}
      frame.contentWindow.postMessage({ type: `${game}:auth`, password }, '*');
    }
  });
})();
