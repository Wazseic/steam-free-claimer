const GAMERPOWER_API = 'https://www.gamerpower.com/api/giveaways?platform=steam&type=game';
const STEAM_USERDATA_URL = 'https://store.steampowered.com/dynamicstore/userdata/';
const STEAM_APPDETAILS_URL = 'https://store.steampowered.com/api/appdetails';
const STEAM_ADD_LICENSE_URL = 'https://store.steampowered.com/freelicense/addfreelicense/';
const AUTO_ALARM_NAME = 'steam_auto_scan_alarm';
const PACKAGE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const AUTO_SCAN_THROTTLE_MS = 15 * 60 * 1000;

const STORAGE_KEYS = {
  AUTO_CLAIM: 'autoClaimMode',
  HISTORY: 'claimHistory',
  LAST_SCAN: 'lastScanResults',
  LAST_SCAN_AT: 'lastScanAt',
  PACKAGE_CACHE: 'appPackageCache',
  MINIMIZED: 'panelMinimized',
};

const PURCHASE_RESULT_MESSAGES = {
  1: 'Kütüphaneye başarıyla eklendi.',
  9: 'Bu oyun zaten kütüphanenizde bulunuyor.',
  14: 'Steam hesabı bu içerik için uygun değil.',
  24: 'Ücretsiz lisans bu bölge veya hesap için geçersiz.',
  53: 'Steam istek limiti aşıldı, biraz sonra tekrar deneyin.',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options = {}, retries = 3, baseDelayMs = 800) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
        if (attempt < retries) {
          const retryAfter = Number(response.headers.get('Retry-After'));
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : baseDelayMs * Math.pow(2, attempt);
          await sleep(waitMs);
          continue;
        }
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
      }
    }
  }
  throw lastError || new Error('Ağ isteği başarısız oldu.');
}

function extractAppIdFromText(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/store\.steampowered\.com\/app\/(\d+)/i);
  return match ? match[1] : null;
}

async function resolveSteamAppId(giveaway) {
  const candidates = [
    giveaway.open_giveaway_url,
    giveaway.gamerpower_url,
    giveaway.instructions,
    giveaway.description,
  ];

  for (const candidate of candidates) {
    const direct = extractAppIdFromText(candidate);
    if (direct) return direct;
  }

  if (giveaway.open_giveaway_url) {
    try {
      const res = await fetchWithRetry(giveaway.open_giveaway_url, {
        method: 'GET',
        redirect: 'follow',
      }, 1, 500);
      const fromFinalUrl = extractAppIdFromText(res.url);
      if (fromFinalUrl) return fromFinalUrl;
      const html = await res.text();
      const fromBody = extractAppIdFromText(html);
      if (fromBody) return fromBody;
    } catch {
      return null;
    }
  }

  return null;
}

async function getSteamSessionId(fallbackSessionId = null) {
  try {
    const cookie = await chrome.cookies.get({
      url: 'https://store.steampowered.com',
      name: 'sessionid',
    });
    if (cookie && cookie.value) {
      return cookie.value;
    }
  } catch {
  }
  return fallbackSessionId || null;
}

async function fetchOwnedLibraryData() {
  const res = await fetchWithRetry(STEAM_USERDATA_URL, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Steam kütüphane verisi alınamadı (HTTP ${res.status}).`);
  }

  const data = await res.json();
  const ownedPackages = new Set(
    Array.isArray(data?.rgOwnedPackages) ? data.rgOwnedPackages.map((id) => Number(id)) : []
  );
  const ownedApps = new Set(
    Array.isArray(data?.rgOwnedApps) ? data.rgOwnedApps.map((id) => Number(id)) : []
  );

  return { ownedPackages, ownedApps };
}

async function getPackageCache() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.PACKAGE_CACHE);
  return stored[STORAGE_KEYS.PACKAGE_CACHE] || {};
}

async function savePackageCache(cache) {
  await chrome.storage.local.set({ [STORAGE_KEYS.PACKAGE_CACHE]: cache });
}

async function fetchAppSubIds(appId, packageCache) {
  const cached = packageCache[appId];
  const now = Date.now();
  if (cached && now - cached.updatedAt < PACKAGE_CACHE_TTL_MS && Array.isArray(cached.packages)) {
    return {
      packages: cached.packages,
      title: cached.title || null,
      headerImage: cached.headerImage || null,
    };
  }

  await sleep(250);
  const url = `${STEAM_APPDETAILS_URL}?appids=${encodeURIComponent(appId)}&l=turkish`;
  const res = await fetchWithRetry(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Steam appdetails hatası (App ${appId}, HTTP ${res.status})`);
  }

  const json = await res.json();
  const entry = json?.[appId];
  if (!entry?.success || !entry.data) {
    return { packages: [], title: null, headerImage: null };
  }

  const rawPackages = Array.isArray(entry.data.packages) ? entry.data.packages : [];
  const subIds = new Set(rawPackages.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0));

  if (Array.isArray(entry.data.package_groups)) {
    for (const group of entry.data.package_groups) {
      if (Array.isArray(group.subs)) {
        for (const sub of group.subs) {
          if (sub.is_free_license || sub.percent_savings_text === '-100%' || sub.price_in_cents_with_discount === 0) {
            const pkgId = Number(sub.packageid);
            if (Number.isFinite(pkgId) && pkgId > 0) {
              subIds.add(pkgId);
            }
          }
        }
      }
    }
  }

  const result = {
    packages: Array.from(subIds),
    title: entry.data.name || null,
    headerImage: entry.data.header_image || null,
  };

  packageCache[appId] = {
    ...result,
    updatedAt: now,
  };

  return result;
}

async function scanFreeGames({ fallbackSessionId = null, triggerAutoClaim = true } = {}) {
  const sessionId = await getSteamSessionId(fallbackSessionId);

  const gpRes = await fetchWithRetry(GAMERPOWER_API, {
    method: 'GET',
    cache: 'no-store',
  });

  let giveaways = [];
  if (gpRes.status === 404) {
    giveaways = [];
  } else if (!gpRes.ok) {
    throw new Error(`GamerPower API yanıt vermedi (HTTP ${gpRes.status}).`);
  } else {
    const raw = await gpRes.json();
    if (Array.isArray(raw)) {
      giveaways = raw;
    } else if (raw && raw.status === 0) {
      giveaways = [];
    }
  }

  const { ownedPackages, ownedApps } = await fetchOwnedLibraryData();
  const packageCache = await getPackageCache();
  const unownedGames = [];
  const seenAppIds = new Set();

  for (const item of giveaways) {
    if (item.status && String(item.status).toLowerCase() !== 'active') {
      continue;
    }

    const appId = await resolveSteamAppId(item);
    if (!appId || seenAppIds.has(appId)) {
      continue;
    }
    seenAppIds.add(appId);

    const appIdNum = Number(appId);
    if (ownedApps.has(appIdNum)) {
      continue;
    }

    const details = await fetchAppSubIds(appId, packageCache);
    const availableSubIds = details.packages.filter((subId) => !ownedPackages.has(subId));

    if (details.packages.length > 0 && availableSubIds.length === 0) {
      continue;
    }

    if (availableSubIds.length === 0) {
      continue;
    }

    unownedGames.push({
      giveawayId: item.id,
      appId,
      subId: availableSubIds[0],
      allSubIds: availableSubIds,
      title: details.title || item.title || `Steam Oyunu #${appId}`,
      thumbnail: item.thumbnail || item.image || details.headerImage || '',
      worth: item.worth || 'Ücretsiz',
      endDate: item.end_date || 'Süreli',
      storeUrl: `https://store.steampowered.com/app/${appId}`,
    });
  }

  await savePackageCache(packageCache);
  await chrome.storage.local.set({
    [STORAGE_KEYS.LAST_SCAN]: unownedGames,
    [STORAGE_KEYS.LAST_SCAN_AT]: Date.now(),
  });

  const stored = await chrome.storage.local.get(STORAGE_KEYS.AUTO_CLAIM);
  const autoClaimMode = Boolean(stored[STORAGE_KEYS.AUTO_CLAIM]);

  let autoClaimResults = null;
  if (triggerAutoClaim && autoClaimMode && sessionId && unownedGames.length > 0) {
    autoClaimResults = await claimGames(unownedGames, sessionId);
  }

  return {
    sessionActive: Boolean(sessionId),
    games: unownedGames,
    scannedCount: giveaways.length,
    autoClaimMode,
    autoClaimResults,
  };
}

async function claimSinglePackage(subId, sessionId) {
  const endpoint = `${STEAM_ADD_LICENSE_URL}${encodeURIComponent(subId)}`;
  const body = new URLSearchParams({
    ajax: '1',
    sessionid: sessionId,
  });

  const res = await fetchWithRetry(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    return {
      success: false,
      detailCode: res.status,
      message: `HTTP ${res.status} hatası oluştu.`,
    };
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    return {
      success: false,
      detailCode: -1,
      message: 'Steam geçersiz bir yanıt döndürdü. Oturumunuzu kontrol edin.',
    };
  }

  const detailCode = typeof data?.purchaseresultdetail === 'number'
    ? data.purchaseresultdetail
    : (Array.isArray(data) && data.length === 0 ? 1 : Number(data?.purchaseresultdetail ?? -1));

  const isSuccess = detailCode === 1 || data?.success === 1;
  const message = PURCHASE_RESULT_MESSAGES[detailCode]
    || (isSuccess ? 'Kütüphaneye başarıyla eklendi.' : `Eklenemedi (Kod: ${detailCode}).`);

  return {
    success: isSuccess,
    alreadyOwned: detailCode === 9,
    detailCode,
    message,
  };
}

async function appendHistoryEntries(entries) {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  const current = Array.isArray(stored[STORAGE_KEYS.HISTORY]) ? stored[STORAGE_KEYS.HISTORY] : [];
  const merged = [...entries, ...current].slice(0, 50);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: merged });
  return merged;
}

async function claimGames(games, fallbackSessionId = null) {
  const sessionId = await getSteamSessionId(fallbackSessionId);
  if (!sessionId) {
    throw new Error('Aktif Steam oturumu bulunamadı. Lütfen store.steampowered.com üzerinden giriş yapın.');
  }

  const results = [];
  const historyEntries = [];
  const claimedSubIds = new Set();

  for (const game of games) {
    await sleep(350);
    const outcome = await claimSinglePackage(game.subId, sessionId);
    results.push({
      appId: game.appId,
      subId: game.subId,
      title: game.title,
      ...outcome,
    });

    if (outcome.success || outcome.alreadyOwned) {
      claimedSubIds.add(Number(game.subId));
    }

    historyEntries.push({
      appId: game.appId,
      subId: game.subId,
      title: game.title,
      thumbnail: game.thumbnail || '',
      success: outcome.success,
      alreadyOwned: Boolean(outcome.alreadyOwned),
      detailCode: outcome.detailCode,
      message: outcome.message,
      claimedAt: new Date().toISOString(),
    });
  }

  const history = await appendHistoryEntries(historyEntries);

  const stored = await chrome.storage.local.get(STORAGE_KEYS.LAST_SCAN);
  const currentGames = Array.isArray(stored[STORAGE_KEYS.LAST_SCAN]) ? stored[STORAGE_KEYS.LAST_SCAN] : [];
  const remainingGames = currentGames.filter((g) => !claimedSubIds.has(Number(g.subId)));
  await chrome.storage.local.set({ [STORAGE_KEYS.LAST_SCAN]: remainingGames });

  return {
    results,
    remainingGames,
    history,
  };
}

async function syncAutoAlarm(enabled) {
  await chrome.alarms.clear(AUTO_ALARM_NAME);
  if (enabled) {
    chrome.alarms.create(AUTO_ALARM_NAME, { periodInMinutes: 60 });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.AUTO_CLAIM);
  if (typeof stored[STORAGE_KEYS.AUTO_CLAIM] === 'undefined') {
    await chrome.storage.local.set({ [STORAGE_KEYS.AUTO_CLAIM]: false });
  }
  await syncAutoAlarm(Boolean(stored[STORAGE_KEYS.AUTO_CLAIM]));
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== AUTO_ALARM_NAME) return;
  const stored = await chrome.storage.local.get(STORAGE_KEYS.AUTO_CLAIM);
  if (!stored[STORAGE_KEYS.AUTO_CLAIM]) return;
  try {
    await scanFreeGames({ triggerAutoClaim: true });
  } catch {
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_STATE': {
          const stored = await chrome.storage.local.get([
            STORAGE_KEYS.AUTO_CLAIM,
            STORAGE_KEYS.HISTORY,
            STORAGE_KEYS.LAST_SCAN,
            STORAGE_KEYS.LAST_SCAN_AT,
            STORAGE_KEYS.MINIMIZED,
          ]);
          const sessionId = await getSteamSessionId(message.sessionId || null);
          sendResponse({
            ok: true,
            sessionActive: Boolean(sessionId),
            autoClaimMode: Boolean(stored[STORAGE_KEYS.AUTO_CLAIM]),
            history: Array.isArray(stored[STORAGE_KEYS.HISTORY]) ? stored[STORAGE_KEYS.HISTORY] : [],
            games: Array.isArray(stored[STORAGE_KEYS.LAST_SCAN]) ? stored[STORAGE_KEYS.LAST_SCAN] : [],
            lastScanAt: stored[STORAGE_KEYS.LAST_SCAN_AT] || null,
            panelMinimized: Boolean(stored[STORAGE_KEYS.MINIMIZED]),
          });
          break;
        }
        case 'SET_AUTO_CLAIM': {
          const enabled = Boolean(message.enabled);
          await chrome.storage.local.set({ [STORAGE_KEYS.AUTO_CLAIM]: enabled });
          await syncAutoAlarm(enabled);
          sendResponse({ ok: true, autoClaimMode: enabled });
          break;
        }
        case 'SET_MINIMIZED': {
          const minimized = Boolean(message.minimized);
          await chrome.storage.local.set({ [STORAGE_KEYS.MINIMIZED]: minimized });
          sendResponse({ ok: true, panelMinimized: minimized });
          break;
        }
        case 'SCAN_GIVEAWAYS': {
          const data = await scanFreeGames({
            fallbackSessionId: message.sessionId || null,
            triggerAutoClaim: message.triggerAutoClaim !== false,
          });
          sendResponse({ ok: true, ...data });
          break;
        }
        case 'AUTO_SCAN_IF_DUE': {
          const stored = await chrome.storage.local.get([
            STORAGE_KEYS.AUTO_CLAIM,
            STORAGE_KEYS.LAST_SCAN_AT,
          ]);
          if (!stored[STORAGE_KEYS.AUTO_CLAIM]) {
            sendResponse({ ok: true, skipped: true });
            break;
          }
          const lastScanAt = Number(stored[STORAGE_KEYS.LAST_SCAN_AT] || 0);
          if (Date.now() - lastScanAt < AUTO_SCAN_THROTTLE_MS) {
            sendResponse({ ok: true, skipped: true });
            break;
          }
          const data = await scanFreeGames({
            fallbackSessionId: message.sessionId || null,
            triggerAutoClaim: true,
          });
          sendResponse({ ok: true, skipped: false, ...data });
          break;
        }
        case 'CLAIM_GAMES': {
          const games = Array.isArray(message.games) ? message.games : [];
          if (games.length === 0) {
            sendResponse({ ok: false, error: 'Lütfen en az bir oyun seçin.' });
            break;
          }
          const outcome = await claimGames(games, message.sessionId || null);
          sendResponse({ ok: true, ...outcome });
          break;
        }
        case 'CLEAR_HISTORY': {
          await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [] });
          sendResponse({ ok: true, history: [] });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Bilinmeyen işlem isteği.' });
      }
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : 'Beklenmeyen bir hata oluştu.',
      });
    }
  })();

  return true;
});
