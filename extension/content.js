(() => {
  const ROOT_ID = 'steam-auto-claimer-shadow-host';
  if (document.getElementById(ROOT_ID)) return;

  function readCookieSessionId() {
    const match = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  function sendMessage(payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { ...payload, sessionId: readCookieSessionId() },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: 'Arka plan yanıt vermedi.' });
        }
      );
    });
  }

  const host = document.createElement('div');
  host.id = ROOT_ID;
  host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    * {
      box-sizing: border-box;
    }
    .panel {
      width: 348px;
      max-width: calc(100vw - 24px);
      background: #1b2838;
      color: #c7d5e0;
      border: 1px solid #2a475e;
      border-radius: 8px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
      overflow: hidden;
      font-size: 13px;
      line-height: 1.4;
    }
    .panel.minimized {
      width: auto;
      min-width: 248px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      background: #171a21;
      border-bottom: 1px solid #2a475e;
    }
    .panel.minimized .header {
      border-bottom: none;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 13px;
      color: #ffffff;
      white-space: nowrap;
    }
    .brand-mark {
      width: 10px;
      height: 10px;
      border-radius: 2px;
      background: #66c0f4;
      flex-shrink: 0;
    }
    .toggle-btn {
      background: #2a475e;
      color: #66c0f4;
      border: 1px solid rgba(102, 192, 244, 0.3);
      border-radius: 4px;
      padding: 4px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .toggle-btn:hover {
      background: #365a77;
      color: #ffffff;
    }
    .body {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .panel.minimized .body {
      display: none;
    }
    .session-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: #8f98a0;
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    .session-ok {
      color: #a4d007;
      font-weight: 600;
    }
    .session-warn {
      color: #f59e0b;
      font-weight: 600;
    }
    .auto-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: #16202d;
      border: 1px solid #2a475e;
      border-radius: 6px;
      padding: 8px 10px;
    }
    .auto-label {
      font-size: 12px;
      font-weight: 500;
      color: #e2e8f0;
    }
    .switch-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid #2a475e;
      border-radius: 4px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      background: #233548;
      color: #8f98a0;
    }
    .switch-btn.active {
      background: #66c0f4;
      color: #0f1923;
      border-color: #66c0f4;
    }
    .primary-btn {
      width: 100%;
      padding: 9px 12px;
      border-radius: 5px;
      border: none;
      background: #66c0f4;
      color: #0e1822;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .primary-btn:hover:not(:disabled) {
      background: #84ccf7;
    }
    .primary-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .claim-btn {
      width: 100%;
      padding: 9px 12px;
      border-radius: 5px;
      border: 1px solid #66c0f4;
      background: #2a475e;
      color: #ffffff;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .claim-btn:hover:not(:disabled) {
      background: #365a77;
    }
    .claim-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .status-box {
      font-size: 12px;
      padding: 8px 10px;
      border-radius: 5px;
      background: #16202d;
      border: 1px solid #2a475e;
      color: #c7d5e0;
    }
    .status-box.success {
      border-color: #5c7e10;
      color: #b7e329;
    }
    .status-box.error {
      border-color: #b91c1c;
      color: #fca5a5;
    }
    .games-list {
      max-height: 230px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .game-item {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 7px;
      border-radius: 5px;
      background: #16202d;
      border: 1px solid #263b4f;
      cursor: pointer;
    }
    .game-item:hover {
      border-color: #66c0f4;
    }
    .game-thumb {
      width: 64px;
      height: 30px;
      object-fit: cover;
      border-radius: 3px;
      background: #0e1620;
      flex-shrink: 0;
    }
    .game-info {
      flex: 1;
      min-width: 0;
    }
    .game-title {
      font-size: 12px;
      font-weight: 600;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .game-meta {
      font-size: 11px;
      color: #8f98a0;
    }
    .empty-text {
      text-align: center;
      padding: 12px 6px;
      font-size: 12px;
      color: #8f98a0;
    }
  `;

  const container = document.createElement('div');
  container.className = 'panel';
  container.innerHTML = `
    <div class="header">
      <div class="brand">
        <span class="brand-mark"></span>
        <span>Steam Ücretsiz Oyun Toplayıcı</span>
      </div>
      <button type="button" class="toggle-btn" id="sac-minimize-btn">Küçült</button>
    </div>
    <div class="body">
      <div class="session-row">
        <span>Steam Oturumu</span>
        <span id="sac-session-status" class="session-warn">Kontrol ediliyor</span>
      </div>
      <div class="auto-row">
        <span class="auto-label">Tam Otomatik Ekleme Modu</span>
        <button type="button" class="switch-btn" id="sac-auto-btn">Kapalı</button>
      </div>
      <button type="button" class="primary-btn" id="sac-scan-btn">Ücretsiz Oyunları Tara</button>
      <div id="sac-status" class="status-box" style="display:none;"></div>
      <div id="sac-games-list" class="games-list"></div>
      <button type="button" class="claim-btn" id="sac-claim-btn" style="display:none;">Seçilenleri Kütüphaneye Ekle</button>
    </div>
  `;

  shadow.appendChild(style);
  shadow.appendChild(container);

  const minimizeBtn = shadow.getElementById('sac-minimize-btn');
  const sessionEl = shadow.getElementById('sac-session-status');
  const autoBtn = shadow.getElementById('sac-auto-btn');
  const scanBtn = shadow.getElementById('sac-scan-btn');
  const statusEl = shadow.getElementById('sac-status');
  const gamesListEl = shadow.getElementById('sac-games-list');
  const claimBtn = shadow.getElementById('sac-claim-btn');

  let state = {
    games: [],
    selectedSubIds: new Set(),
    autoClaimMode: false,
    sessionActive: false,
    minimized: false,
    busy: false,
  };

  function setStatus(text, variant = 'info') {
    if (!text) {
      statusEl.style.display = 'none';
      return;
    }
    statusEl.style.display = 'block';
    statusEl.className = `status-box${variant !== 'info' ? ` ${variant}` : ''}`;
    statusEl.textContent = text;
  }

  function render() {
    container.classList.toggle('minimized', state.minimized);
    minimizeBtn.textContent = state.minimized ? 'Aç' : 'Küçült';

    if (state.sessionActive) {
      sessionEl.textContent = 'Aktif (Çerez Hazır)';
      sessionEl.className = 'session-ok';
    } else {
      sessionEl.textContent = 'Giriş Yapılmamış';
      sessionEl.className = 'session-warn';
    }

    autoBtn.textContent = state.autoClaimMode ? 'Açık' : 'Kapalı';
    autoBtn.classList.toggle('active', state.autoClaimMode);

    scanBtn.disabled = state.busy;
    scanBtn.textContent = state.busy ? 'Taranıyor...' : 'Ücretsiz Oyunları Tara';

    gamesListEl.innerHTML = '';
    if (state.games.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-text';
      empty.textContent = 'Henüz listelenen oyun yok. Taramayı başlatabilirsiniz.';
      gamesListEl.appendChild(empty);
      claimBtn.style.display = 'none';
    } else {
      for (const game of state.games) {
        const label = document.createElement('label');
        label.className = 'game-item';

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

        const info = document.createElement('div');
        info.className = 'game-info';

        const title = document.createElement('div');
        title.className = 'game-title';
        title.textContent = game.title;

        const meta = document.createElement('div');
        meta.className = 'game-meta';
        meta.textContent = `Paket: ${game.subId} · ${game.worth}`;

        info.appendChild(title);
        info.appendChild(meta);
        label.appendChild(checkbox);
        label.appendChild(img);
        label.appendChild(info);
        gamesListEl.appendChild(label);
      }

      claimBtn.style.display = 'block';
      claimBtn.disabled = state.busy || state.selectedSubIds.size === 0;
    }
  }

  minimizeBtn.addEventListener('click', async () => {
    state.minimized = !state.minimized;
    render();
    await sendMessage({ type: 'SET_MINIMIZED', minimized: state.minimized });
  });

  autoBtn.addEventListener('click', async () => {
    const next = !state.autoClaimMode;
    const res = await sendMessage({ type: 'SET_AUTO_CLAIM', enabled: next });
    if (res.ok) {
      state.autoClaimMode = next;
      setStatus(
        next
          ? 'Tam Otomatik Ekleme Modu açıldı. Yeni oyunlar sorulmadan eklenecek.'
          : 'Tam Otomatik Ekleme Modu kapatıldı.',
        'info'
      );
      render();
    }
  });

  scanBtn.addEventListener('click', async () => {
    state.busy = true;
    setStatus('Ücretsiz Steam oyunları ve kütüphane veriniz taranıyor...', 'info');
    render();

    const res = await sendMessage({ type: 'SCAN_GIVEAWAYS', triggerAutoClaim: true });
    state.busy = false;

    if (!res.ok) {
      setStatus(res.error || 'Tarama sırasında hata oluştu.', 'error');
      render();
      return;
    }

    state.sessionActive = res.sessionActive;
    state.games = res.autoClaimResults ? res.autoClaimResults.remainingGames : (res.games || []);
    state.selectedSubIds = new Set(state.games.map((g) => g.subId));

    if (res.autoClaimResults) {
      const successCount = res.autoClaimResults.results.filter((r) => r.success).length;
      setStatus(
        `Otomatik Mod: ${successCount} ücretsiz oyun kütüphanenize eklendi.`,
        successCount > 0 ? 'success' : 'info'
      );
    } else if (state.games.length === 0) {
      setStatus('Kütüphanenizde olmayan aktif ücretsiz Steam oyunu bulunamadı.', 'success');
    } else {
      setStatus(`${state.games.length} adet yeni ücretsiz oyun bulundu.`, 'info');
    }
    render();
  });

  claimBtn.addEventListener('click', async () => {
    const selectedGames = state.games.filter((g) => state.selectedSubIds.has(g.subId));
    if (selectedGames.length === 0) return;

    state.busy = true;
    claimBtn.textContent = 'Ekleniyor...';
    setStatus(`${selectedGames.length} oyun kütüphaneye ekleniyor...`, 'info');
    render();

    const res = await sendMessage({ type: 'CLAIM_GAMES', games: selectedGames });
    state.busy = false;
    claimBtn.textContent = 'Seçilenleri Kütüphaneye Ekle';

    if (!res.ok) {
      setStatus(res.error || 'Ekleme sırasında hata oluştu.', 'error');
      render();
      return;
    }

    const okCount = res.results.filter((r) => r.success).length;
    const ownedCount = res.results.filter((r) => r.alreadyOwned).length;
    const failCount = res.results.length - okCount - ownedCount;

    state.games = res.remainingGames || [];
    state.selectedSubIds = new Set(state.games.map((g) => g.subId));

    const summary = `${okCount} eklendi, ${ownedCount} zaten mevcut, ${failCount} başarısız.`;
    setStatus(summary, okCount > 0 ? 'success' : 'info');
    render();
  });

  async function init() {
    const res = await sendMessage({ type: 'GET_STATE' });
    if (res.ok) {
      state.sessionActive = res.sessionActive;
      state.autoClaimMode = res.autoClaimMode;
      state.games = res.games || [];
      state.selectedSubIds = new Set(state.games.map((g) => g.subId));
      state.minimized = Boolean(res.panelMinimized);
    }
    render();

    if (state.autoClaimMode && state.sessionActive) {
      const autoRes = await sendMessage({ type: 'AUTO_SCAN_IF_DUE' });
      if (autoRes.ok && !autoRes.skipped && autoRes.autoClaimResults) {
        const successCount = autoRes.autoClaimResults.results.filter((r) => r.success).length;
        state.games = autoRes.autoClaimResults.remainingGames || [];
        state.selectedSubIds = new Set(state.games.map((g) => g.subId));
        if (successCount > 0) {
          setStatus(`Tam Otomatik Mod: ${successCount} yeni oyun otomatik eklendi.`, 'success');
        }
        render();
      }
    }
  }

  init();
})();
