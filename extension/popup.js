(() => {
  const sessionBadge = document.getElementById('session-badge');
  const autoToggleBtn = document.getElementById('auto-toggle-btn');
  const scanBtn = document.getElementById('scan-btn');
  const statusBanner = document.getElementById('status-banner');
  const gamesCount = document.getElementById('games-count');
  const gamesList = document.getElementById('games-list');
  const claimBtn = document.getElementById('claim-btn');
  const historyList = document.getElementById('history-list');
  const clearHistoryBtn = document.getElementById('clear-history-btn');

  let state = {
    sessionActive: false,
    autoClaimMode: false,
    games: [],
    selectedSubIds: new Set(),
    history: [],
    busy: false,
  };

  function sendMessage(payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { ok: false, error: 'Arka plan yanıt vermedi.' });
      });
    });
  }

  function showStatus(text, type = 'info') {
    if (!text) {
      statusBanner.className = 'status-banner hidden';
      statusBanner.textContent = '';
      return;
    }
    statusBanner.className = `status-banner${type !== 'info' ? ` ${type}` : ''}`;
    statusBanner.textContent = text;
  }

  function formatDate(isoString) {
    try {
      return new Intl.DateTimeFormat('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(isoString));
    } catch {
      return '';
    }
  }

  function render() {
    if (state.sessionActive) {
      sessionBadge.textContent = 'Oturum Aktif';
      sessionBadge.className = 'session-badge active';
    } else {
      sessionBadge.textContent = 'Oturum Yok';
      sessionBadge.className = 'session-badge inactive';
    }

    autoToggleBtn.textContent = state.autoClaimMode ? 'Açık' : 'Kapalı';
    autoToggleBtn.setAttribute('aria-pressed', String(state.autoClaimMode));
    autoToggleBtn.classList.toggle('active', state.autoClaimMode);

    scanBtn.disabled = state.busy;
    scanBtn.textContent = state.busy ? 'Taranıyor...' : 'Ücretsiz Oyunları Tara';

    gamesCount.textContent = `${state.games.length} oyun`;
    gamesList.innerHTML = '';

    if (state.games.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-box';
      empty.textContent = 'Bekleyen ücretsiz oyun bulunmuyor.';
      gamesList.appendChild(empty);
      claimBtn.classList.add('hidden');
    } else {
      for (const game of state.games) {
        const row = document.createElement('label');
        row.className = 'game-row';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = state.selectedSubIds.has(game.subId);
        checkbox.addEventListener('change', () => {
          if (checkbox.checked) {
            state.selectedSubIds.add(game.subId);
          } else {
            state.selectedSubIds.delete(game.subId);
          }
          claimBtn.disabled = state.busy || state.selectedSubIds.size === 0;
        });

        const img = document.createElement('img');
        img.className = 'game-thumb';
        img.src = game.thumbnail || '';
        img.alt = game.title;
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
          img.style.visibility = 'hidden';
        });

        const wrap = document.createElement('div');
        wrap.className = 'game-meta-wrap';

        const title = document.createElement('div');
        title.className = 'game-title';
        title.textContent = game.title;

        const sub = document.createElement('div');
        sub.className = 'game-sub';
        sub.textContent = `Paket ID: ${game.subId} · ${game.worth}`;

        wrap.appendChild(title);
        wrap.appendChild(sub);
        row.appendChild(checkbox);
        row.appendChild(img);
        row.appendChild(wrap);
        gamesList.appendChild(row);
      }

      claimBtn.classList.remove('hidden');
      claimBtn.disabled = state.busy || state.selectedSubIds.size === 0;
    }

    historyList.innerHTML = '';
    if (state.history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-box';
      empty.textContent = 'Henüz kütüphaneye eklenen oyun geçmişi yok.';
      historyList.appendChild(empty);
    } else {
      for (const item of state.history.slice(0, 15)) {
        const row = document.createElement('div');
        row.className = 'history-row';

        const top = document.createElement('div');
        top.className = 'history-top';

        const title = document.createElement('span');
        title.className = 'history-title';
        title.textContent = item.title;

        const date = document.createElement('span');
        date.className = 'history-date';
        date.textContent = formatDate(item.claimedAt);

        top.appendChild(title);
        top.appendChild(date);

        const msg = document.createElement('div');
        msg.className = `history-msg ${item.success || item.alreadyOwned ? 'ok' : 'err'}`;
        msg.textContent = item.message;

        row.appendChild(top);
        row.appendChild(msg);
        historyList.appendChild(row);
      }
    }
  }

  autoToggleBtn.addEventListener('click', async () => {
    const next = !state.autoClaimMode;
    const res = await sendMessage({ type: 'SET_AUTO_CLAIM', enabled: next });
    if (res.ok) {
      state.autoClaimMode = next;
      showStatus(
        next
          ? 'Tam Otomatik Ekleme Modu açıldı.'
          : 'Tam Otomatik Ekleme Modu kapatıldı.',
        'info'
      );
      render();
    }
  });

  scanBtn.addEventListener('click', async () => {
    state.busy = true;
    showStatus('Aktif ücretsiz Steam oyunları taranıyor...', 'info');
    render();

    const res = await sendMessage({ type: 'SCAN_GIVEAWAYS', triggerAutoClaim: true });
    state.busy = false;

    if (!res.ok) {
      showStatus(res.error || 'Tarama sırasında bir hata oluştu.', 'error');
      render();
      return;
    }

    state.sessionActive = res.sessionActive;
    state.games = res.autoClaimResults ? res.autoClaimResults.remainingGames : (res.games || []);
    state.selectedSubIds = new Set(state.games.map((g) => g.subId));
    if (res.autoClaimResults?.history) {
      state.history = res.autoClaimResults.history;
    }

    if (res.autoClaimResults) {
      const okCount = res.autoClaimResults.results.filter((r) => r.success).length;
      showStatus(
        `Otomatik Mod: ${okCount} ücretsiz oyun kütüphanenize eklendi.`,
        okCount > 0 ? 'success' : 'info'
      );
    } else if (state.games.length === 0) {
      showStatus('Kütüphanenizde olmayan yeni ücretsiz oyun bulunamadı.', 'success');
    } else {
      showStatus(`${state.games.length} adet ücretsiz oyun bulundu.`, 'info');
    }

    render();
  });

  claimBtn.addEventListener('click', async () => {
    const selected = state.games.filter((g) => state.selectedSubIds.has(g.subId));
    if (selected.length === 0) return;

    state.busy = true;
    claimBtn.textContent = 'Ekleniyor...';
    showStatus(`${selected.length} oyun kütüphaneye ekleniyor...`, 'info');
    render();

    const res = await sendMessage({ type: 'CLAIM_GAMES', games: selected });
    state.busy = false;
    claimBtn.textContent = 'Seçilenleri Kütüphaneye Ekle';

    if (!res.ok) {
      showStatus(res.error || 'Oyunlar eklenemedi.', 'error');
      render();
      return;
    }

    state.games = res.remainingGames || [];
    state.selectedSubIds = new Set(state.games.map((g) => g.subId));
    state.history = res.history || state.history;

    const okCount = res.results.filter((r) => r.success).length;
    const ownedCount = res.results.filter((r) => r.alreadyOwned).length;
    const failCount = res.results.length - okCount - ownedCount;
    showStatus(
      `İşlem tamamlandı: ${okCount} eklendi, ${ownedCount} zaten mevcut, ${failCount} hata.`,
      okCount > 0 ? 'success' : 'info'
    );
    render();
  });

  clearHistoryBtn.addEventListener('click', async () => {
    const res = await sendMessage({ type: 'CLEAR_HISTORY' });
    if (res.ok) {
      state.history = [];
      render();
    }
  });

  async function init() {
    const res = await sendMessage({ type: 'GET_STATE' });
    if (res.ok) {
      state.sessionActive = res.sessionActive;
      state.autoClaimMode = res.autoClaimMode;
      state.games = res.games || [];
      state.selectedSubIds = new Set(state.games.map((g) => g.subId));
      state.history = res.history || [];
    }
    render();
  }

  init();
})();
