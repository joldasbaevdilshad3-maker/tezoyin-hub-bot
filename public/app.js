const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

const state = {
  user: null,
  botUsername: '',
  dailyAvailable: false,
  activeGameCleanup: null,
  topMode: 'coins'
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.add('hidden'), 2800);
}

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  return res.json();
}

function getGuestId() {
  const params = new URLSearchParams(window.location.search);
  const uidFromUrl = params.get('uid');
  if (uidFromUrl) return uidFromUrl;
  let stored = localStorage.getItem('tezoyin_guest_id');
  if (!stored) {
    stored = 'guest_' + Math.random().toString(36).slice(2, 9);
    localStorage.setItem('tezoyin_guest_id', stored);
  }
  return stored;
}

function getRefParam() {
  const params = new URLSearchParams(window.location.search);
  return params.get('ref') || tg?.initDataUnsafe?.start_param || '';
}

function renderWallet() {
  const u = state.user;
  if (!u) return;
  $('playerName').textContent = u.firstName || "O'yinchi";
  $('walletCoins').textContent = u.coins;
  $('walletXp').textContent = u.xp;
  $('modalCoins').textContent = u.coins;

  $('statReaction').textContent = u.bestReactionMs ? `${u.bestReactionMs} ms` : '—';
  $('statCrash').textContent = u.bestCrashMult ? `${u.bestCrashMult}x` : '—';
  $('statLudo').textContent = u.ludoWins || 0;
  $('statLogistics').textContent = u.logisticsDeliveries || 0;
  $('statRedline').textContent = u.bestRedLineScore || 0;

  $('statReferrals').textContent = u.referralCount || 0;
  $('statGamesPlayed').textContent = u.gamesPlayed || 0;
  $('statBestReactProfile').textContent = u.bestReactionMs ? `${u.bestReactionMs} ms` : '—';
  $('statBestCrashProfile').textContent = u.bestCrashMult ? `${u.bestCrashMult}x` : '—';
  $('statLudoProfile').textContent = u.ludoWins || 0;

  const refUrl = state.botUsername
    ? `https://t.me/${state.botUsername}?start=ref_${u.id}`
    : `${window.location.origin}?ref=${encodeURIComponent(u.id)}`;
  $('refLinkInput').value = refUrl;

  const btnDaily = $('btnDailyClaim');
  if (state.dailyAvailable) {
    btnDaily.disabled = false;
    btnDaily.textContent = 'Olish (+50)';
    $('dailySub').textContent = 'Bugungi +50 tanga tayyor!';
  } else {
    btnDaily.disabled = true;
    btnDaily.textContent = 'Olindi ✓';
    $('dailySub').textContent = 'Ertaga yana +50 tanga olishingiz mumkin.';
  }
}

async function initAuth() {
  const tgUser = tg?.initDataUnsafe?.user;
  const payload = {
    initData: tg?.initData || '',
    userId: tgUser ? String(tgUser.id) : getGuestId(),
    username: tgUser?.username || '',
    firstName: tgUser?.first_name || "Mehmon O'yinchi",
    ref: getRefParam()
  };
  const data = await api('/api/auth', 'POST', payload);
  if (data.ok) {
    state.user = data.user;
    state.botUsername = data.botUsername || '';
    state.dailyAvailable = Boolean(data.dailyAvailable);
    renderWallet();
    if (data.referralRewarded) {
      showToast('🤝 Referal bonusi: +100 tanga!');
    }
  }
}

async function submitGameResult(game, payload) {
  const data = await api('/api/game/result', 'POST', {
    userId: state.user.id,
    game,
    payload
  });
  if (data.ok) {
    state.user = data.user;
    renderWallet();
  }
  return data;
}

function shareResult(resultText) {
  const shareUrl = $('refLinkInput').value || window.location.origin;
  const fullText = `${resultText}\nMen shu natija qildim, yuta olasanmi? 🔥\nTezO‘yin Hub da o‘yna:`;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(fullText)}`;
  if (tg && tg.openTelegramLink) {
    tg.openTelegramLink(tgShare);
  } else {
    window.open(tgShare, '_blank');
  }
}

function makeShareButtonHtml(text) {
  return `<button class="share-btn" data-share="${text.replace(/"/g, '&quot;')}">📤 Natijani guruhga ulashish ("Yuta olasanmi?")</button>`;
}

function attachShareHandlers(container) {
  container.querySelectorAll('.share-btn').forEach((btn) => {
    btn.onclick = () => shareResult(btn.dataset.share);
  });
}

// --- TAB NAVIGATION ---
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    $(`tab-${tab}`).classList.add('active');
    if (tab === 'top') loadLeaderboard();
  };
});

document.querySelectorAll('.subtab').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.subtab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.topMode = btn.dataset.top;
    loadLeaderboard();
  };
});

async function loadLeaderboard() {
  const listEl = $('leaderboardList');
  listEl.innerHTML = '<div class="empty-state">Yuklanmoqda...</div>';
  const data = await api('/api/leaderboard');
  if (!data.ok) return;
  const rows = state.topMode === 'coins' ? data.topCoins : data.topReaction;
  if (!rows.length) {
    listEl.innerHTML = '<div class="empty-state">Hozircha natijalar yo‘q.</div>';
    return;
  }
  listEl.innerHTML = rows
    .map((u) => {
      const medal = u.rank === 1 ? '🥇' : u.rank === 2 ? '🥈' : u.rank === 3 ? '🥉' : `${u.rank}.`;
      const isMe = state.user && u.id === state.user.id ? 'me' : '';
      const val = state.topMode === 'coins' ? `${u.coins} 🪙` : `${u.bestReactionMs} ms`;
      return `
        <div class="lb-row ${isMe}">
          <div class="lb-left">
            <div class="lb-rank">${medal}</div>
            <div class="lb-name">${u.firstName}</div>
          </div>
          <div class="lb-val">${val}</div>
        </div>
      `;
    })
    .join('');
}

$('btnDailyClaim').onclick = async () => {
  if (!state.user) return;
  const data = await api('/api/daily', 'POST', { userId: state.user.id });
  if (data.ok) {
    state.user = data.user;
    state.dailyAvailable = false;
    renderWallet();
    showToast('🎁 +50 tanga va +15 XP qo‘shildi!');
  } else {
    state.dailyAvailable = false;
    renderWallet();
    showToast(data.message || 'Allaqachon olingan');
  }
};

$('btnCopyRef').onclick = async () => {
  const val = $('refLinkInput').value;
  try {
    await navigator.clipboard.writeText(val);
    showToast('🔗 Havola nusxalandi!');
  } catch {
    $('refLinkInput').select();
    document.execCommand('copy');
    showToast('🔗 Havola nusxalandi!');
  }
};

$('btnShareRef').onclick = () => {
  shareResult('🎮 TezO‘yin Hub da 5 ta zo‘r o‘yin bor ekan! Mening havolam bilan kirsang, ikkalamizga ham +100 tanga beriladi!');
};

// --- MODAL CONTROL ---
function openGame(gameId) {
  if (state.activeGameCleanup) {
    state.activeGameCleanup();
    state.activeGameCleanup = null;
  }
  $('gameModal').classList.remove('hidden');
  renderWallet();

  const body = $('modalBody');
  body.innerHTML = '';

  if (gameId === 'reaction') initReactionGame(body);
  else if (gameId === 'crash') initCrashGame(body);
  else if (gameId === 'ludo') initLudoGame(body);
  else if (gameId === 'logistics') initLogisticsGame(body);
  else if (gameId === 'redline') initRedLineGame(body);
}

$('btnCloseGame').onclick = () => {
  if (state.activeGameCleanup) {
    state.activeGameCleanup();
    state.activeGameCleanup = null;
  }
  $('gameModal').classList.add('hidden');
};

document.querySelectorAll('.game-card').forEach((card) => {
  card.onclick = () => openGame(card.dataset.game);
});

// ==========================================
// 1. REAKSIYA DUELI
// ==========================================
function initReactionGame(body) {
  $('modalGameTitle').textContent = '⚡ Reaksiya Dueli';
  let phase = 'idle'; // idle | wait | go
  let timer = null;
  let greenTime = 0;

  body.innerHTML = `
    <div id="reactPad" class="reaction-pad reaction-idle">
      Boshlash uchun bosing ⚡
      <small style="font-size:13px;font-weight:500;color:#cbd5e1;margin-top:8px;">
        Qizil rang yashilga aylanganda eng tez bosing!
      </small>
    </div>
    <div id="reactResult" class="result-box">Rekord: <strong>${state.user.bestReactionMs ? state.user.bestReactionMs + ' ms' : 'Hali yo‘q'}</strong></div>
  `;

  const pad = $('reactPad');
  const resBox = $('reactResult');

  const startWait = () => {
    phase = 'wait';
    pad.className = 'reaction-pad reaction-wait';
    pad.innerHTML = 'KUTING... 🔴<small style="font-size:13px;margin-top:8px;">Yashil chiqmaguncha bosmang!</small>';
    const delay = 1400 + Math.random() * 2600;
    timer = setTimeout(() => {
      phase = 'go';
      greenTime = performance.now();
      pad.className = 'reaction-pad reaction-go';
      pad.innerHTML = 'BOSING! 🟢';
    }, delay);
  };

  pad.onpointerdown = async () => {
    if (phase === 'idle') {
      startWait();
    } else if (phase === 'wait') {
      clearTimeout(timer);
      phase = 'idle';
      pad.className = 'reaction-pad reaction-idle';
      pad.innerHTML = 'Erta bosdingiz! 😅<small style="font-size:13px;margin-top:8px;">Qayta urinish uchun bosing</small>';
    } else if (phase === 'go') {
      const ms = Math.round(performance.now() - greenTime);
      phase = 'idle';
      pad.className = 'reaction-pad reaction-idle';
      pad.innerHTML = `${ms} ms ⚡<small style="font-size:13px;margin-top:8px;">Yana o‘ynash uchun bosing</small>`;
      const r = await submitGameResult('reaction', { reactionMs: ms });
      resBox.innerHTML = `
        <div><strong>${ms} ms</strong> — +${r.coinsDelta} 🪙 | +${r.xpDelta} ⭐ XP</div>
        ${r.isNewRecord ? '<div style="color:#34d399;font-weight:700;margin-top:4px;">🏆 YANGI SHAXSIY REKORD!</div>' : ''}
        ${makeShareButtonHtml(`⚡ Reaksiya Duelida ${ms} ms natija qildim!`)}
      `;
      attachShareHandlers(resBox);
    }
  };

  state.activeGameCleanup = () => clearTimeout(timer);
}

// ==========================================
// 2. 10s RISK (CRASH)
// ==========================================
function initCrashGame(body) {
  $('modalGameTitle').textContent = '🚀 10s Risk (Crash)';
  let selectedBet = Math.min(25, state.user.coins || 10);
  let running = false;
  let rafId = null;
  let startTs = 0;
  let crashAt = 2.0;

  body.innerHTML = `
    <div class="crash-display">
      <div class="crash-mult" id="crashMult">1.00x</div>
      <div id="crashStatus" style="font-size:13px;color:#93a1be;margin-top:6px;">Tikishni tanlang va boshlang</div>
    </div>
    <div class="bet-chips" id="crashChips">
      <button class="chip" data-bet="10">10 🪙</button>
      <button class="chip active" data-bet="25">25 🪙</button>
      <button class="chip" data-bet="50">50 🪙</button>
      <button class="chip" data-bet="100">100 🪙</button>
    </div>
    <button class="btn btn-gold btn-full" id="btnCrashAction">🚀 BOSHLASH</button>
    <div id="crashResult" class="result-box">10 soniya ichida portlashdan oldin TO‘XTAT ni bosing!</div>
  `;

  const chips = body.querySelectorAll('.chip');
  chips.forEach((c) => {
    c.onclick = () => {
      if (running) return;
      chips.forEach((x) => x.classList.remove('active'));
      c.classList.add('active');
      selectedBet = Number(c.dataset.bet);
    };
  });

  const actionBtn = $('btnCrashAction');
  const multEl = $('crashMult');
  const statusEl = $('crashStatus');
  const resBox = $('crashResult');

  function finishCrash(cashedOut, mult) {
    running = false;
    cancelAnimationFrame(rafId);
    actionBtn.className = 'btn btn-gold btn-full';
    actionBtn.textContent = '🚀 QAYTA BOSHLASH';
    submitGameResult('crash', { bet: selectedBet, multiplier: mult, cashedOut }).then((r) => {
      if (!r.ok) {
        resBox.innerHTML = r.error || 'Xatolik';
        return;
      }
      if (cashedOut) {
        resBox.innerHTML = `
          <div style="color:#34d399;font-weight:800;">✅ ${mult.toFixed(2)}x da to‘xtatdingiz! (+${r.coinsDelta} 🪙 sof foyda)</div>
          ${makeShareButtonHtml(`🚀 10s Risk o‘yinida ${mult.toFixed(2)}x koeffitsient ushladim!`)}
        `;
        attachShareHandlers(resBox);
      } else {
        resBox.innerHTML = `<div style="color:#f87171;font-weight:800;">💥 ${crashAt.toFixed(2)}x da portladi! (-${selectedBet} 🪙)</div>`;
      }
    });
  }

  actionBtn.onclick = () => {
    if (!running) {
      if (state.user.coins < selectedBet || selectedBet <= 0) {
        showToast('🪙 Tangangiz yetarli emas!');
        return;
      }
      running = true;
      startTs = performance.now();
      // Adolatli tasodifiy portlash nuqtasi (1.10x - 8.50x)
      const r = Math.random();
      crashAt = r < 0.15 ? 1.1 + Math.random() * 0.3 : 1.3 + Math.pow(Math.random(), 1.8) * 7.2;

      actionBtn.className = 'btn btn-green btn-full';
      actionBtn.textContent = '✋ TO‘XTATISH (OLISH)';
      statusEl.textContent = `Tikish: ${selectedBet} 🪙 — Raketa uchmoqda...`;
      multEl.style.color = '#34d399';

      const tick = (now) => {
        if (!running) return;
        const elapsed = (now - startTs) / 1000;
        const mult = 1 + elapsed * 0.45 + Math.pow(elapsed, 1.5) * 0.18;
        if (mult >= crashAt || elapsed >= 10) {
          multEl.textContent = `${crashAt.toFixed(2)}x`;
          multEl.style.color = '#ef4444';
          statusEl.textContent = '💥 PORTLADI!';
          finishCrash(false, crashAt);
          return;
        }
        multEl.textContent = `${mult.toFixed(2)}x`;
        actionBtn.textContent = `✋ TO‘XTAT (+${Math.round(selectedBet * mult)} 🪙)`;
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } else {
      const currentMult = parseFloat(multEl.textContent) || 1.01;
      statusEl.textContent = '🎉 Muvaffaqiyatli olindi!';
      finishCrash(true, currentMult);
    }
  };

  state.activeGameCleanup = () => cancelAnimationFrame(rafId);
}

// ==========================================
// 3. TEZKOR LUDO POYGA
// ==========================================
function initLudoGame(body) {
  $('modalGameTitle').textContent = '🎲 Tezkor Ludo Poyga';
  const BONUS_TILES = { 4: 3, 11: 3, 15: 3 };
  const TRAP_TILES = { 7: -2, 13: -2, 18: -2 };
  let playerPos = 0;
  let botPos = 0;
  let gameOver = false;
  let bet = 25;

  function renderBoard() {
    let cells = '';
    for (let i = 1; i <= 20; i++) {
      let cls = '';
      let tag = i;
      if (BONUS_TILES[i]) { cls = 'bonus'; tag = `${i} +3`; }
      else if (TRAP_TILES[i]) { cls = 'trap'; tag = `${i} -2`; }
      else if (i === 20) { cls = 'finish'; tag = '20 🏁'; }
      const pMark = playerPos === i ? '🔵' : '';
      const bMark = botPos === i ? '🤖' : '';
      cells += `<div class="ludo-cell ${cls}"><span>${tag}</span><span style="font-size:14px;">${pMark}${bMark}</span></div>`;
    }
    $('ludoTrack').innerHTML = cells;
    $('ludoPositions').textContent = `Siz (🔵): ${playerPos}/20  |  Bot (🤖): ${botPos}/20`;
  }

  body.innerHTML = `
    <div id="ludoPositions" style="text-align:center;font-weight:700;font-size:14px;">Siz (🔵): 0/20 | Bot (🤖): 0/20</div>
    <div id="ludoTrack" class="ludo-track"></div>
    <div id="ludoLog" class="result-box">Zarni tashlang! Bonus kataklar (+3), tuzoqlar (-2). Tikish: 25 🪙 (yutsangiz +25 sof foyda).</div>
    <button class="btn btn-primary btn-full" id="btnRollDice">🎲 ZAR TASHLASH</button>
  `;
  renderBoard();

  $('btnRollDice').onclick = async () => {
    if (gameOver) {
      playerPos = 0;
      botPos = 0;
      gameOver = false;
      $('btnRollDice').textContent = '🎲 ZAR TASHLASH';
      $('ludoLog').textContent = 'Yangi poyga boshlandi!';
      renderBoard();
      return;
    }

    if (state.user.coins < bet && playerPos === 0 && botPos === 0) {
      bet = 0; // Bepul rejim
    }

    const pRoll = 1 + Math.floor(Math.random() * 6);
    playerPos = Math.min(20, playerPos + pRoll);
    let extraMsg = `Siz ${pRoll} tashladingiz.`;
    if (BONUS_TILES[playerPos]) {
      playerPos = Math.min(20, playerPos + BONUS_TILES[playerPos]);
      extraMsg += ' ⚡ Bonus +3!';
    } else if (TRAP_TILES[playerPos]) {
      playerPos = Math.max(0, playerPos + TRAP_TILES[playerPos]);
      extraMsg += ' 🕳️ Tuzoq -2!';
    }

    if (playerPos >= 20) {
      gameOver = true;
      renderBoard();
      const r = await submitGameResult('ludo', { won: true, bet });
      $('ludoLog').innerHTML = `
        <div style="color:#34d399;font-weight:800;">🏆 G‘ALABA! +${r.coinsDelta} 🪙 | +${r.xpDelta} ⭐ XP</div>
        ${makeShareButtonHtml('🎲 Tezkor Ludo Poygada botni mag‘lub etdim!')}
      `;
      attachShareHandlers($('ludoLog'));
      $('btnRollDice').textContent = '🔄 QAYTA O‘YNASH';
      return;
    }

    const bRoll = 1 + Math.floor(Math.random() * 6);
    botPos = Math.min(20, botPos + bRoll);
    if (BONUS_TILES[botPos]) botPos = Math.min(20, botPos + BONUS_TILES[botPos]);
    else if (TRAP_TILES[botPos]) botPos = Math.max(0, botPos + TRAP_TILES[botPos]);
    extraMsg += ` Bot ${bRoll} tashladi.`;

    if (botPos >= 20) {
      gameOver = true;
      renderBoard();
      const r = await submitGameResult('ludo', { won: false, bet });
      $('ludoLog').innerHTML = `<div style="color:#f87171;font-weight:800;">🤖 Bot marraga birinchi yetib bordi! (${r.coinsDelta} 🪙)</div>`;
      $('btnRollDice').textContent = '🔄 QAYTA O‘YNASH';
      return;
    }

    renderBoard();
    $('ludoLog').textContent = extraMsg;
  };
}

// ==========================================
// 4. DISPETCHER (LOGISTIKA)
// ==========================================
function initLogisticsGame(body) {
  $('modalGameTitle').textContent = '🚚 Dispetcher (Logistika)';
  const ROUTES = [
    { name: 'Toshkent → Samarqand', dist: '300 km', fuel: 28, profit: 45 },
    { name: 'Andijon → Toshkent', dist: '360 km', fuel: 35, profit: 58 },
    { name: 'Buxoro → Navoiy', dist: '110 km', fuel: 14, profit: 24 },
    { name: 'Farg‘ona → Namangan', dist: '95 km', fuel: 12, profit: 20 },
    { name: 'Qarshi → Termiz', dist: '250 km', fuel: 25, profit: 40 },
    { name: 'Nukus → Urganch', dist: '175 km', fuel: 19, profit: 32 },
    { name: 'Jizzax → Guliston', dist: '105 km', fuel: 13, profit: 22 }
  ];

  let fuel = 100;
  let shiftProfit = 0;
  let deliveries = 0;
  const maxDeliveries = 5;

  function pickOrders() {
    return [...ROUTES].sort(() => Math.random() - 0.5).slice(0, 3);
  }

  function renderLogistics() {
    const orders = pickOrders();
    body.innerHTML = `
      <div class="result-box">
        <div style="display:flex;justify-content:space-between;font-weight:700;margin-bottom:6px;">
          <span>⛽ Yoqilg‘i: ${fuel}%</span>
          <span>🚚 Reyslar: ${deliveries}/${maxDeliveries}</span>
          <span style="color:#fbbf24;">+${shiftProfit} 🪙</span>
        </div>
        <div class="fuel-bar-wrap"><div class="fuel-bar-fill" style="width:${fuel}%"></div></div>
      </div>
      <div class="section-heading">Mavjud buyurtmalar</div>
      <div id="ordersList" style="display:flex;flex-direction:column;gap:8px;">
        ${orders
          .map(
            (o, idx) => `
          <div class="order-card">
            <div>
              <div style="font-weight:700;font-size:14px;">${o.name}</div>
              <div style="font-size:12px;color:#93a1be;">${o.dist} • ⛽ -${o.fuel}% • Foyda: <strong style="color:#34d399">+${o.profit} 🪙</strong></div>
            </div>
            <button class="btn btn-primary" data-order="${idx}" ${fuel < o.fuel ? 'disabled' : ''}>Olish</button>
          </div>
        `
          )
          .join('')}
      </div>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-gold" style="flex:1;" id="btnRefuel" ${fuel >= 100 ? 'disabled' : ''}>⛽ Zapravka (+40% = 15 🪙)</button>
        <button class="btn btn-green" style="flex:1;" id="btnFinishShift" ${deliveries === 0 ? 'disabled' : ''}>✅ Smenani yopish</button>
      </div>
    `;

    body.querySelectorAll('[data-order]').forEach((btn) => {
      btn.onclick = async () => {
        const order = orders[Number(btn.dataset.order)];
        fuel = Math.max(0, fuel - order.fuel);
        shiftProfit += order.profit;
        deliveries += 1;
        showToast(`🚚 ${order.name} yetkazildi! +${order.profit} 🪙`);
        if (deliveries >= maxDeliveries) {
          await closeShift();
        } else {
          renderLogistics();
        }
      };
    });

    $('btnRefuel').onclick = () => {
      if (shiftProfit >= 15) {
        shiftProfit -= 15;
        fuel = Math.min(100, fuel + 40);
        renderLogistics();
      } else {
        showToast('Zapravka uchun smena foydasi kamida 15 🪙 bo‘lishi kerak!');
      }
    };

    $('btnFinishShift').onclick = closeShift;
  }

  async function closeShift() {
    const r = await submitGameResult('logistics', { profit: shiftProfit, deliveries });
    body.innerHTML = `
      <div class="result-box">
        <h3>🚚 Smena yakunlandi!</h3>
        <p>${deliveries} ta reys bajarildi. Hamyoningizga <strong>+${r.coinsDelta} 🪙</strong> va <strong>+${r.xpDelta} ⭐ XP</strong> qo‘shildi!</p>
        ${makeShareButtonHtml(`🚚 Dispetcher o‘yinida ${deliveries} ta reys bilan +${r.coinsDelta} tanga ishladim!`)}
      </div>
      <button class="btn btn-primary btn-full" id="btnNewShift">🔄 Yangi smena</button>
    `;
    attachShareHandlers(body);
    $('btnNewShift').onclick = () => initLogisticsGame(body);
  }

  renderLogistics();
}

// ==========================================
// 5. QIZIL CHIZIQ (10s, 3 ta yurak)
// ==========================================
function initRedLineGame(body) {
  $('modalGameTitle').textContent = '🔴 Qizil Chiziq';
  let score = 0;
  let hearts = 3;
  let timeLeft = 10.0;
  let active = false;
  let rafId = null;
  let lastTs = 0;

  let tx = 140;
  let ty = 140;
  let vx = 130;
  let vy = 110;
  let radius = 28;

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;font-weight:800;font-size:15px;">
      <span id="rlHearts">❤️❤️❤️</span>
      <span id="rlTime">⏱️ 10.0s</span>
      <span id="rlScore">🎯 0</span>
    </div>
    <div class="redline-arena" id="rlArena">
      <div class="redline-target" id="rlTarget" style="width:56px;height:56px;left:50%;top:50%;"></div>
    </div>
    <button class="btn btn-red btn-full" id="btnStartRedLine">🔴 BOSHLASH (10 soniya)</button>
    <div id="rlResult" class="result-box">Harakatlanayotgan qizil nishonni uring. Xato bossangiz 1 ta ❤️ ketadi!</div>
  `;

  const arena = $('rlArena');
  const target = $('rlTarget');
  const heartsEl = $('rlHearts');
  const timeEl = $('rlTime');
  const scoreEl = $('rlScore');
  const startBtn = $('btnStartRedLine');
  const resBox = $('rlResult');

  function updateHud() {
    heartsEl.textContent = '❤️'.repeat(Math.max(0, hearts)) + '🖤'.repeat(Math.max(0, 3 - hearts));
    timeEl.textContent = `⏱️ ${Math.max(0, timeLeft).toFixed(1)}s`;
    scoreEl.textContent = `🎯 ${score}`;
  }

  async function endGame() {
    if (!active) return;
    active = false;
    cancelAnimationFrame(rafId);
    startBtn.disabled = false;
    startBtn.textContent = '🔄 QAYTA O‘YNASH';
    const r = await submitGameResult('redline', { score });
    resBox.innerHTML = `
      <div style="font-weight:800;">🎯 Natija: ${score} ochko (+${r.coinsDelta} 🪙 | +${r.xpDelta} ⭐ XP)</div>
      ${r.isNewRecord ? '<div style="color:#34d399;font-weight:700;margin-top:4px;">🏆 YANGI REKORD!</div>' : ''}
      ${makeShareButtonHtml(`🔴 Qizil Chiziq o‘yinida 10 soniyada ${score} ochko to‘pladim!`)}
    `;
    attachShareHandlers(resBox);
  }

  target.onpointerdown = (e) => {
    e.stopPropagation();
    if (!active) return;
    score += 1;
    // Tezlashib boradi
    vx *= 1.12;
    vy *= 1.12;
    radius = Math.max(18, radius - 0.8);
    target.style.width = `${radius * 2}px`;
    target.style.height = `${radius * 2}px`;
    updateHud();
  };

  arena.onpointerdown = () => {
    if (!active) return;
    hearts -= 1;
    updateHud();
    if (hearts <= 0) endGame();
  };

  startBtn.onclick = () => {
    score = 0;
    hearts = 3;
    timeLeft = 10.0;
    radius = 28;
    vx = 135 * (Math.random() < 0.5 ? 1 : -1);
    vy = 115 * (Math.random() < 0.5 ? 1 : -1);
    tx = arena.clientWidth / 2;
    ty = arena.clientHeight / 2;
    target.style.width = '56px';
    target.style.height = '56px';
    active = true;
    startBtn.disabled = true;
    lastTs = performance.now();
    updateHud();

    const loop = (now) => {
      if (!active) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      timeLeft -= dt;
      if (timeLeft <= 0) {
        updateHud();
        endGame();
        return;
      }

      const w = arena.clientWidth;
      const h = arena.clientHeight;
      tx += vx * dt;
      ty += vy * dt;

      if (tx < radius) { tx = radius; vx = Math.abs(vx); }
      if (tx > w - radius) { tx = w - radius; vx = -Math.abs(vx); }
      if (ty < radius) { ty = radius; vy = Math.abs(vy); }
      if (ty > h - radius) { ty = h - radius; vy = -Math.abs(vy); }

      target.style.left = `${tx}px`;
      target.style.top = `${ty}px`;
      updateHud();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  };

  state.activeGameCleanup = () => {
    active = false;
    cancelAnimationFrame(rafId);
  };
}

// Start
initAuth();
