const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawn } = require('child_process');
const express = require('express');

// 1. .env faylini tashqi kutubxonasiz o'qish (Termux uchun qulay)
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT) || 3000;
let BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
let WEBAPP_URL = (process.env.WEBAPP_URL || `http://localhost:${PORT}`).trim().replace(/\/+$/, '');
const START_COINS = 100;
const DAILY_BONUS_COINS = 50;
const DAILY_BONUS_XP = 15;
const REFERRAL_BONUS_COINS = 100;

// 2. Avtomatik yaratiladigan JSON ma'lumotlar bazasi (data/db.json)
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = {
      users: {},
      meta: {
        createdAt: new Date().toISOString(),
        app: "TezO'yin Hub"
      }
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
  }
}

function loadDb() {
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.users || typeof parsed.users !== 'object') parsed.users = {};
    return parsed;
  } catch (err) {
    console.error('db.json o‘qishda xatolik, qayta tiklanmoqda:', err.message);
    return { users: {}, meta: { recoveredAt: new Date().toISOString() } };
  }
}

function saveDb(db) {
  ensureDb();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

// O'zbekiston vaqti (UTC+5) bo'yicha bugungi sana: YYYY-MM-DD
function getTashkentDateStr() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function sanitizeName(name) {
  if (!name || typeof name !== 'string') return "O'yinchi";
  return name.trim().slice(0, 32) || "O'yinchi";
}

function getOrCreateUser(db, { userId, username = '', firstName = "O'yinchi", ref = null }) {
  const id = String(userId || '').trim();
  if (!id) throw new Error('userId majburiy');

  let isNew = false;
  let referralRewarded = false;

  if (!db.users[id]) {
    isNew = true;
    db.users[id] = {
      id,
      username: String(username || '').replace(/^@/, '').slice(0, 32),
      firstName: sanitizeName(firstName),
      coins: START_COINS,
      xp: 0,
      bestReactionMs: null,
      bestCrashMult: 0,
      bestRedLineScore: 0,
      ludoWins: 0,
      logisticsDeliveries: 0,
      gamesPlayed: 0,
      lastDailyDate: null,
      referredBy: null,
      referralCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  } else {
    if (username) db.users[id].username = String(username).replace(/^@/, '').slice(0, 32);
    if (firstName) db.users[id].firstName = sanitizeName(firstName);
    db.users[id].updatedAt = new Date().toISOString();
  }

  // Referal mexanikasi: yangi foydalanuvchi boshqa foydalanuvchi havolasi bilan kirsa, ikkalasiga ham +100 tanga
  const cleanRef = ref ? String(ref).replace(/^ref_/, '').trim() : '';
  if (
    isNew &&
    cleanRef &&
    cleanRef !== id &&
    db.users[cleanRef] &&
    !db.users[id].referredBy
  ) {
    db.users[id].referredBy = cleanRef;
    db.users[id].coins += REFERRAL_BONUS_COINS;
    db.users[cleanRef].coins += REFERRAL_BONUS_COINS;
    db.users[cleanRef].referralCount = (db.users[cleanRef].referralCount || 0) + 1;
    db.users[cleanRef].updatedAt = new Date().toISOString();
    referralRewarded = true;
  }

  return { user: db.users[id], isNew, referralRewarded, referrerId: referralRewarded ? cleanRef : null };
}

function claimDailyBonus(db, userId) {
  const user = db.users[String(userId)];
  if (!user) return { ok: false, error: 'Foydalanuvchi topilmadi' };
  const today = getTashkentDateStr();
  if (user.lastDailyDate === today) {
    return {
      ok: false,
      alreadyClaimed: true,
      message: 'Bugungi kunlik bonusni allaqachon olgansiz! Ertaga yana kiring.',
      user
    };
  }
  user.lastDailyDate = today;
  user.coins += DAILY_BONUS_COINS;
  user.xp += DAILY_BONUS_XP;
  user.updatedAt = new Date().toISOString();
  saveDb(db);
  return {
    ok: true,
    coinsAdded: DAILY_BONUS_COINS,
    xpAdded: DAILY_BONUS_XP,
    message: `Kunlik bonus olindi: +${DAILY_BONUS_COINS} tanga va +${DAILY_BONUS_XP} XP!`,
    user
  };
}

function getLeaderboards(db) {
  const all = Object.values(db.users);
  const topCoins = [...all]
    .sort((a, b) => (b.coins - a.coins) || (b.xp - a.xp))
    .slice(0, 20)
    .map((u, idx) => ({
      rank: idx + 1,
      id: u.id,
      firstName: u.firstName,
      username: u.username,
      coins: u.coins,
      xp: u.xp
    }));

  const topReaction = [...all]
    .filter((u) => typeof u.bestReactionMs === 'number' && u.bestReactionMs > 0)
    .sort((a, b) => a.bestReactionMs - b.bestReactionMs)
    .slice(0, 20)
    .map((u, idx) => ({
      rank: idx + 1,
      id: u.id,
      firstName: u.firstName,
      username: u.username,
      bestReactionMs: u.bestReactionMs,
      coins: u.coins
    }));

  return { topCoins, topReaction, totalUsers: all.length };
}

// Telegram WebApp initData tekshiruvi (ixtiyoriy, agar BOT_TOKEN bo'lsa)
function verifyTelegramInitData(initData) {
  if (!initData || !BOT_TOKEN || BOT_TOKEN.includes('123456789')) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');
    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
    if (expectedHash !== hash) return null;
    const userJson = params.get('user');
    return userJson ? JSON.parse(userJson) : null;
  } catch {
    return null;
  }
}

// 3. Express server va API
const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

let botInfo = {
  running: false,
  username: '',
  firstName: "TezO'yin Hub"
};

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    app: "TezO'yin Hub",
    botRunning: botInfo.running,
    botUsername: botInfo.username || null,
    uptimeSec: Math.floor(process.uptime())
  });
});

app.post('/api/auth', (req, res) => {
  try {
    const { initData, userId, username, firstName, ref } = req.body || {};
    const verifiedUser = verifyTelegramInitData(initData);

    const finalId = verifiedUser ? String(verifiedUser.id) : String(userId || 'guest_1');
    const finalUsername = verifiedUser ? (verifiedUser.username || '') : (username || '');
    const finalFirstName = verifiedUser ? (verifiedUser.first_name || "O'yinchi") : (firstName || "Mehmon O'yinchi");

    const db = loadDb();
    const { user, isNew, referralRewarded, referrerId } = getOrCreateUser(db, {
      userId: finalId,
      username: finalUsername,
      firstName: finalFirstName,
      ref
    });
    saveDb(db);

    if (referralRewarded && referrerId && botInfo.running) {
      sendTelegramMessage(
        referrerId,
        `🎉 Tabriklaymiz! Do‘stingiz <b>${escapeHtml(user.firstName)}</b> sizning referal havolangiz orqali kirdi.\nIkkalangizga ham <b>+${REFERRAL_BONUS_COINS} 🪙 tanga</b> berildi!`
      ).catch(() => {});
    }

    const today = getTashkentDateStr();
    res.json({
      ok: true,
      isNew,
      referralRewarded,
      dailyAvailable: user.lastDailyDate !== today,
      botUsername: botInfo.username,
      user
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/user/:id', (req, res) => {
  const db = loadDb();
  const user = db.users[String(req.params.id)];
  if (!user) return res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi' });
  const today = getTashkentDateStr();
  res.json({
    ok: true,
    dailyAvailable: user.lastDailyDate !== today,
    botUsername: botInfo.username,
    user
  });
});

app.post('/api/daily', (req, res) => {
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ ok: false, error: 'userId kerak' });
  const db = loadDb();
  const result = claimDailyBonus(db, userId);
  res.json(result);
});

app.post('/api/game/result', (req, res) => {
  const { userId, game, payload } = req.body || {};
  if (!userId || !game) {
    return res.status(400).json({ ok: false, error: 'userId va game majburiy' });
  }

  const db = loadDb();
  const user = db.users[String(userId)];
  if (!user) return res.status(404).json({ ok: false, error: 'Foydalanuvchi topilmadi' });

  let coinsDelta = 0;
  let xpDelta = 0;
  let isNewRecord = false;
  let summary = '';

  const p = payload || {};

  if (game === 'reaction') {
    const ms = Math.round(Number(p.reactionMs));
    if (!Number.isFinite(ms) || ms < 80 || ms > 10000) {
      return res.status(400).json({ ok: false, error: 'Noto‘g‘ri reaksiya vaqti' });
    }
    if (ms < 180) {
      coinsDelta = 45;
      xpDelta = 30;
    } else if (ms < 250) {
      coinsDelta = 30;
      xpDelta = 22;
    } else if (ms < 350) {
      coinsDelta = 20;
      xpDelta = 15;
    } else {
      coinsDelta = 10;
      xpDelta = 10;
    }
    if (user.bestReactionMs === null || ms < user.bestReactionMs) {
      user.bestReactionMs = ms;
      isNewRecord = true;
    }
    summary = `⚡ Reaksiya: ${ms} ms`;
  } else if (game === 'crash') {
    const bet = Math.max(0, Math.min(user.coins, Math.round(Number(p.bet) || 0)));
    const mult = Number(p.multiplier) || 1;
    const cashedOut = Boolean(p.cashedOut);
    if (bet <= 0) {
      return res.status(400).json({ ok: false, error: 'Tikish miqdori yetarli emas' });
    }
    if (cashedOut && mult >= 1.01 && mult <= 25) {
      const payout = Math.round(bet * mult);
      coinsDelta = payout - bet;
      xpDelta = Math.min(50, Math.max(10, Math.round(mult * 8)));
      if (mult > (user.bestCrashMult || 0)) {
        user.bestCrashMult = Number(mult.toFixed(2));
        isNewRecord = true;
      }
      summary = `🚀 10s Risk: ${mult.toFixed(2)}x (+${payout} tanga)`;
    } else {
      coinsDelta = -bet;
      xpDelta = 5;
      summary = `💥 Portladi! -${bet} tanga`;
    }
  } else if (game === 'ludo') {
    const bet = Math.max(0, Math.min(user.coins, Math.round(Number(p.bet) || 0)));
    const won = Boolean(p.won);
    if (won) {
      coinsDelta = bet > 0 ? bet : 40;
      xpDelta = 30;
      user.ludoWins = (user.ludoWins || 0) + 1;
      isNewRecord = true;
      summary = `🎲 Ludo g‘alaba! +${coinsDelta} tanga`;
    } else {
      coinsDelta = bet > 0 ? -bet : 5;
      xpDelta = 10;
      summary = bet > 0 ? `🎲 Bot yutdi (-${bet} tanga)` : `🎲 Ishtirok uchun +5 tanga`;
    }
  } else if (game === 'logistics') {
    const profit = Math.max(0, Math.min(400, Math.round(Number(p.profit) || 0)));
    const deliveries = Math.max(0, Math.min(20, Math.round(Number(p.deliveries) || 0)));
    coinsDelta = profit;
    xpDelta = deliveries * 12 + 5;
    user.logisticsDeliveries = (user.logisticsDeliveries || 0) + deliveries;
    summary = `🚚 Dispetcher: ${deliveries} ta reys (+${profit} tanga)`;
  } else if (game === 'redline') {
    const score = Math.max(0, Math.min(60, Math.round(Number(p.score) || 0)));
    coinsDelta = Math.min(150, score * 4);
    xpDelta = score * 3 + 5;
    if (score > (user.bestRedLineScore || 0)) {
      user.bestRedLineScore = score;
      isNewRecord = true;
    }
    summary = `🔴 Qizil Chiziq: ${score} ochko`;
  } else {
    return res.status(400).json({ ok: false, error: 'Noma’lum o‘yin turi' });
  }

  user.coins = Math.max(0, user.coins + coinsDelta);
  user.xp += xpDelta;
  user.gamesPlayed = (user.gamesPlayed || 0) + 1;
  user.updatedAt = new Date().toISOString();
  saveDb(db);

  res.json({
    ok: true,
    coinsDelta,
    xpDelta,
    isNewRecord,
    summary,
    user
  });
});

app.get('/api/leaderboard', (_req, res) => {
  const db = loadDb();
  res.json({ ok: true, ...getLeaderboards(db) });
});

// 4. Telegram Bot (tashqi kutubxonasiz, built-in fetch bilan long polling)
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function tgCall(method, body = {}) {
  if (!BOT_TOKEN) throw new Error('BOT_TOKEN yo‘q');
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.description || `Telegram API xatosi: ${method}`);
  }
  return data.result;
}

async function sendTelegramMessage(chatId, text, extra = {}) {
  return tgCall('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    ...extra
  });
}

function buildMainKeyboard(userId) {
  const isHttps = WEBAPP_URL.startsWith('https://');
  const rows = [];

  if (isHttps) {
    rows.push([
      {
        text: "🎮 TezO'yin Hub ni ochish (5 ta o'yin)",
        web_app: { url: `${WEBAPP_URL}?uid=${encodeURIComponent(userId)}` }
      }
    ]);
  }

  rows.push([
    { text: '🎁 Kunlik bonus (+50)', callback_data: 'daily_bonus' },
    { text: '🪙 Balansim', callback_data: 'my_balance' }
  ]);
  rows.push([
    { text: '🏆 TOP-20 Reyting', callback_data: 'top_coins' },
    { text: '⚡ TOP Reaksiya', callback_data: 'top_reaction' }
  ]);
  rows.push([
    { text: '👥 Referal havola (+100)', callback_data: 'my_ref' }
  ]);

  return { inline_keyboard: rows };
}

function formatTopCoinsText(db) {
  const { topCoins } = getLeaderboards(db);
  if (!topCoins.length) return 'Hozircha reyting bo‘sh.';
  const lines = topCoins.map((u) => {
    const medal = u.rank === 1 ? '🥇' : u.rank === 2 ? '🥈' : u.rank === 3 ? '🥉' : `${u.rank}.`;
    return `${medal} <b>${escapeHtml(u.firstName)}</b> — <b>${u.coins}</b> 🪙 (${u.xp} ⭐ XP)`;
  });
  return `🏆 <b>UMUMIY TOP-20 (ENG KO‘P TANGA)</b>\n\n${lines.join('\n')}`;
}

function formatTopReactionText(db) {
  const { topReaction } = getLeaderboards(db);
  if (!topReaction.length) return '⚡ Hozircha reaksiya rekordi o‘rnatilmagan. Birinchi bo‘ling!';
  const lines = topReaction.map((u) => {
    const medal = u.rank === 1 ? '🥇' : u.rank === 2 ? '🥈' : u.rank === 3 ? '🥉' : `${u.rank}.`;
    return `${medal} <b>${escapeHtml(u.firstName)}</b> — <b>${u.bestReactionMs} ms</b>`;
  });
  return `⚡ <b>ENG TEZKOR REAKSIYA TOP-20</b>\n\n${lines.join('\n')}`;
}

async function handleBotUpdate(update) {
  if (update.message && update.message.text) {
    const msg = update.message;
    const chatId = msg.chat.id;
    const from = msg.from;
    const text = msg.text.trim();
    const cmd = text.split(/\s+/)[0].split('@')[0].toLowerCase();
    const arg = text.split(/\s+/)[1] || '';

    const db = loadDb();
    const { user, isNew, referralRewarded, referrerId } = getOrCreateUser(db, {
      userId: from.id,
      username: from.username || '',
      firstName: from.first_name || "O'yinchi",
      ref: cmd === '/start' ? arg : null
    });
    saveDb(db);

    if (referralRewarded && referrerId) {
      sendTelegramMessage(
        referrerId,
        `🎉 Do‘stingiz <b>${escapeHtml(user.firstName)}</b> sizning havolangiz bilan botga kirdi! Sizga <b>+${REFERRAL_BONUS_COINS} 🪙 tanga</b> qo‘shildi.`
      ).catch(() => {});
    }

    if (cmd === '/start' || cmd === '/oyin') {
      const httpsNotice = WEBAPP_URL.startsWith('https://')
        ? ''
        : `\n\nℹ️ <i>Mini App tugmasi Telegram ichida ishlashi uchun .env da HTTPS WEBAPP_URL kiriting (masalan cloudflared orqali). Hozircha brauzerda: ${escapeHtml(WEBAPP_URL)}</i>`;

      const welcome =
        `🎮 <b>TezO‘yin Hub</b>ga xush kelibsiz, <b>${escapeHtml(user.firstName)}</b>!\n\n` +
        `Bitta hamyon — <b>5 ta tezkor o‘yin</b>:\n` +
        `⚡ <b>Reaksiya Dueli</b> — ms aniqlikda tezlik\n` +
        `🚀 <b>10s Risk (Crash)</b> — portlashdan oldin to‘xtat\n` +
        `🎲 <b>Tezkor Ludo Poyga</b> — 20 kataklik poyga\n` +
        `🚚 <b>Dispetcher (Logistika)</b> — O‘zbekiston yo‘nalishlari\n` +
        `🔴 <b>Qizil Chiziq</b> — 10 soniyalik nishon ovi\n\n` +
        `🪙 Balansingiz: <b>${user.coins} tanga</b> | ⭐ <b>${user.xp} XP</b>` +
        (isNew ? `\n🎁 Yangi o‘yinchi bonusi: +${START_COINS} tanga!` : '') +
        (referralRewarded ? `\n🤝 Referal bonusi: +${REFERRAL_BONUS_COINS} tanga!` : '') +
        httpsNotice;

      await sendTelegramMessage(chatId, welcome, { reply_markup: buildMainKeyboard(from.id) });
    } else if (cmd === '/balans') {
      const textBal =
        `💼 <b>Sizning Hamyoningiz</b>\n\n` +
        `🪙 Tanga: <b>${user.coins}</b>\n` +
        `⭐ XP: <b>${user.xp}</b>\n` +
        `⚡ Eng tez reaksiya: <b>${user.bestReactionMs ? user.bestReactionMs + ' ms' : '—'}</b>\n` +
        `🚀 Eng katta Crash: <b>${user.bestCrashMult ? user.bestCrashMult + 'x' : '—'}</b>\n` +
        `🎲 Ludo g‘alabalari: <b>${user.ludoWins || 0}</b>\n` +
        `🚚 Yetkazilgan yuklar: <b>${user.logisticsDeliveries || 0}</b>\n` +
        `🔴 Qizil Chiziq rekordi: <b>${user.bestRedLineScore || 0}</b>`;
      await sendTelegramMessage(chatId, textBal, { reply_markup: buildMainKeyboard(from.id) });
    } else if (cmd === '/bonus') {
      const resBonus = claimDailyBonus(db, from.id);
      await sendTelegramMessage(chatId, `🎁 ${resBonus.message}\n🪙 Balans: <b>${resBonus.user.coins} tanga</b>`);
    } else if (cmd === '/top') {
      await sendTelegramMessage(chatId, formatTopCoinsText(db), { reply_markup: buildMainKeyboard(from.id) });
    } else if (cmd === '/referal') {
      const refLink = botInfo.username
        ? `https://t.me/${botInfo.username}?start=ref_${from.id}`
        : `Bot username aniqlanmoqda...`;
      await sendTelegramMessage(
        chatId,
        `👥 <b>Do‘stlarni taklif qiling va tanga ishlang!</b>\n\n` +
        `Har bir do‘stingiz sizning havolangiz bilan kirsa, <b>ikkangizga ham +${REFERRAL_BONUS_COINS} 🪙 tanga</b> beriladi!\n\n` +
        `🔗 Sizning havolangiz:\n<code>${escapeHtml(refLink)}</code>\n\n` +
        `Taklif qilingan do‘stlar: <b>${user.referralCount || 0} ta</b>`
      );
    } else if (cmd === '/seturl') {
      if (!arg || !arg.startsWith('https://')) {
        await sendTelegramMessage(
          chatId,
          `🌐 <b>Mini App HTTPS manzilini ulash:</b>\n<code>/seturl https://sizning-manzil.trycloudflare.com</code>`
        );
      } else {
        WEBAPP_URL = arg.replace(/\/+$/, '');
        saveEnvConfig(BOT_TOKEN, WEBAPP_URL);
        await syncTelegramMenuButton();
        await sendTelegramMessage(
          chatId,
          `✅ Mini App manzili yangilandi va saqlandi:\n<code>${escapeHtml(WEBAPP_URL)}</code>`,
          { reply_markup: buildMainKeyboard(from.id) }
        );
      }
    } else if (cmd === '/yordam') {
      await sendTelegramMessage(
        chatId,
        `📌 <b>Buyruqlar ro‘yxati:</b>\n` +
        `/start — Boshlash va o‘yinlar menyusi\n` +
        `/oyin — Mini App ni ochish\n` +
        `/balans — Tanga, XP va rekordlar\n` +
        `/bonus — Kunlik +50 tanga olish\n` +
        `/top — TOP-20 reyting\n` +
        `/referal — +100 tangalik do‘stlar havolasi\n` +
        `/seturl https://... — Mini App HTTPS manzilini ulash`
      );
    }
  } else if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat?.id;
    const from = cq.from;
    const data = cq.data;

    const db = loadDb();
    const { user } = getOrCreateUser(db, {
      userId: from.id,
      username: from.username || '',
      firstName: from.first_name || "O'yinchi"
    });
    saveDb(db);

    if (data === 'daily_bonus') {
      const resBonus = claimDailyBonus(db, from.id);
      await tgCall('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: resBonus.message,
        show_alert: true
      });
    } else if (data === 'my_balance') {
      await tgCall('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: `🪙 ${user.coins} tanga | ⭐ ${user.xp} XP | ⚡ ${user.bestReactionMs ? user.bestReactionMs + 'ms' : '—'}`,
        show_alert: true
      });
    } else if (data === 'top_coins') {
      await tgCall('answerCallbackQuery', { callback_query_id: cq.id });
      if (chatId) await sendTelegramMessage(chatId, formatTopCoinsText(db));
    } else if (data === 'top_reaction') {
      await tgCall('answerCallbackQuery', { callback_query_id: cq.id });
      if (chatId) await sendTelegramMessage(chatId, formatTopReactionText(db));
    } else if (data === 'my_ref') {
      await tgCall('answerCallbackQuery', { callback_query_id: cq.id });
      const refLink = botInfo.username ? `https://t.me/${botInfo.username}?start=ref_${from.id}` : '';
      if (chatId) {
        await sendTelegramMessage(
          chatId,
          `👥 Do‘stingizga yuboring (ikkangizga ham +${REFERRAL_BONUS_COINS} tanga):\n<code>${escapeHtml(refLink)}</code>`
        );
      }
    }
  }
}

function saveEnvConfig(token, webappUrl) {
  const envPath = path.join(__dirname, '.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const lines = existing
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('BOT_TOKEN=') && !l.startsWith('WEBAPP_URL=') && !l.startsWith('PORT='));
  lines.push(`BOT_TOKEN=${token}`);
  lines.push(`WEBAPP_URL=${webappUrl}`);
  lines.push(`PORT=${PORT}`);
  fs.writeFileSync(envPath, lines.join('\n') + '\n', 'utf8');
}

function askQuestion(rl, query) {
  return new Promise((resolve) => rl.question(query, (ans) => resolve(ans.trim())));
}

async function promptTokenInTermux() {
  if (!process.stdin.isTTY) {
    console.log('⚠️  BOT_TOKEN topilmadi. Faqat Web Mini App va API ishlayapti.');
    return false;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n==================================================');
  console.log("🔑 Telegram Bot Tokeni (.env) hali kiritilmagan.");
  const inputToken = await askQuestion(rl, "🤖 @BotFather dan olgan BOT_TOKEN ni kiriting (yoki Enter): ");
  if (!inputToken) {
    rl.close();
    console.log('ℹ️  Token kiritilmadi. Faqat Web Mini App va API ishlayapti.');
    return false;
  }
  const inputUrl = await askQuestion(rl, `🌐 Mini App HTTPS manzili (ixtiyoriy, Enter = ${WEBAPP_URL}): `);
  rl.close();

  BOT_TOKEN = inputToken;
  if (inputUrl) {
    WEBAPP_URL = inputUrl.replace(/\/+$/, '');
  }
  saveEnvConfig(BOT_TOKEN, WEBAPP_URL);
  console.log('✅ Token .env fayliga avtomatik saqlandi! Keyingi safar qayta so‘ralmaydi.');
  console.log('==================================================\n');
  return true;
}

async function syncTelegramMenuButton() {
  if (!botInfo.running || !WEBAPP_URL.startsWith('https://')) return;
  try {
    await tgCall('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: "🎮 O'yinlar",
        web_app: { url: WEBAPP_URL }
      }
    });
    console.log(`🎮 Telegram Menyu tugmasi ulandi: ${WEBAPP_URL}`);
  } catch (err) {
    console.error('Menu button xatosi:', err.message);
  }
}

function startAutoCloudflared() {
  if (WEBAPP_URL.startsWith('https://')) return;
  try {
    const cf = spawn('cloudflared', ['tunnel', '--url', `http://localhost:${PORT}`], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let found = false;
    const onData = (chunk) => {
      if (found) return;
      const text = chunk.toString();
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        found = true;
        WEBAPP_URL = match[0];
        if (BOT_TOKEN && !BOT_TOKEN.includes('123456789')) {
          saveEnvConfig(BOT_TOKEN, WEBAPP_URL);
        }
        console.log(`🌐 Cloudflared avtomatik ulandi: ${WEBAPP_URL}`);
        syncTelegramMenuButton();
      }
    };
    cf.stdout.on('data', onData);
    cf.stderr.on('data', onData);
    cf.on('error', () => {
      // cloudflared o'rnatilmagan bo'lsa jim o'tkazib yuboramiz
    });
  } catch {
    // ignore
  }
}

async function startBotPolling() {
  if (!BOT_TOKEN || BOT_TOKEN.includes('123456789')) {
    const gotToken = await promptTokenInTermux();
    if (!gotToken) return;
  }

  try {
    const me = await tgCall('getMe');
    botInfo.running = true;
    botInfo.username = me.username;
    botInfo.firstName = me.first_name;
    console.log(`🤖 Telegram bot ulandi: @${me.username}`);

    await tgCall('setMyCommands', {
      commands: [
        { command: 'start', description: "Boshlash va TezO'yin Hub" },
        { command: 'oyin', description: "5 ta o'yinni ochish" },
        { command: 'balans', description: 'Tanga, XP va rekordlar' },
        { command: 'bonus', description: 'Kunlik +50 tanga bonus' },
        { command: 'top', description: 'TOP-20 reyting' },
        { command: 'referal', description: "Do'stni taklif qilish (+100)" }
      ]
    }).catch(() => {});

    await syncTelegramMenuButton();
    startAutoCloudflared();

    let offset = 0;
    while (true) {
      try {
        const updates = await tgCall('getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message', 'callback_query']
        });
        for (const u of updates) {
          offset = u.update_id + 1;
          await handleBotUpdate(u).catch((e) => console.error('Update xatosi:', e.message));
        }
      } catch (pollErr) {
        console.error('Polling xatosi:', pollErr.message);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  } catch (err) {
    console.error('❌ Botni ishga tushirishda xatolik:', err.message);
  }
}

// 5. Serverni ishga tushirish
ensureDb();
app.listen(PORT, () => {
  console.log(`🚀 TezO'yin Hub serveri ishga tushdi: http://localhost:${PORT}`);
  console.log(`💾 Ma'lumotlar bazasi: ${DB_PATH}`);
  startBotPolling();
});
