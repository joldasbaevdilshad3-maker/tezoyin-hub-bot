# ⚡ TezO‘yin Hub — Telegram Bot & Mini App

Bitta hamyon (**🪙 Tanga** va **⭐ XP**) bilan bog‘langan 5 ta tezkor o‘yin, kunlik bonus, referal tizimi, 1-tugmali ulashish va TOP-20 reyting!

## 🎮 5 ta O‘yin
1. **⚡ Reaksiya Dueli** — Yashil rang chiqqanda ms aniqlikda eng tez bosish.
2. **🚀 10s Risk (Crash)** — Koeffitsient 1.00x dan o‘sadi, portlashdan oldin **TO‘XTAT** ni bosing.
3. **🎲 Tezkor Ludo Poyga** — 20 kataklik qisqa poyga (botga qarshi): bonus kataklar (`+3`), tuzoqlar (`-2`).
4. **🚚 Dispetcher (Logistika)** — O‘zbekiston shaharlari bo‘ylab yuk tashish va yoqilg‘i balansi.
5. **🔴 Qizil Chiziq** — 10 soniyada harakatlanayotgan nishonni urish (3 ta yurak, tezlashib boradi).

## 🔥 Viral mexanikalar
- **🎁 Kunlik bonus:** Har kuni kirgan foydalanuvchiga `+50 tanga` va `+15 XP`.
- **👥 Referal havola:** Do‘stingiz sizning havolangiz bilan kirsa, **ikkangizga ham `+100 tanga`**.
- **📤 Bir tugmali ulashish:** Har bir rekorddan keyin *"Men shu natija qildim, yuta olasanmi?"* deb guruhga tashlash.
- **🏆 Umumiy TOP-20:** Eng ko‘p tanga va eng tezkor reaksiya bo‘yicha reyting.

## 📱 Nega Termux’da xato bermaydi?
- SQLite o‘rniga avtomatik yaratiladigan `data/db.json` ishlatiladi (C++ / `node-gyp` xatolari bo‘lmaydi).
- Tashqi kutubxona **faqat bitta — `express`**.
- Telegram Bot (long polling), REST API va Mini App hammasi bitta `server.js` ichida ishlaydi.

## 🚀 Termux’da ishga tushirish

1. Termux’da kerakli paketlarni o‘rnating:
```bash
pkg update && pkg upgrade -y
pkg install nodejs git -y
```

2. Loyihani GitHub’dan tortib oling:
```bash
git clone https://github.com/joldasbaevdilshad3-maker/tezoyin-hub-bot.git
cd tezoyin-hub-bot
npm install
```

3. `.env` faylini yarating:
```bash
cp .env.example .env
nano .env
```
Ichiga `@BotFather` dan olgan tokeningizni yozing:
```env
BOT_TOKEN=123456789:ABCdef...
WEBAPP_URL=https://sizning-tunnel-manzilingiz.trycloudflare.com
PORT=3000
```

4. Ishga tushiring:
```bash
npm start
```

### 🌐 Mini App uchun HTTPS (Telegram talabi)
Telegram Mini App tugmasi faqat `https://` manzil bilan ochiladi. Termux’da buni bepul qilish uchun ikkinchi oynada `cloudflared` ishlatishingiz mumkin:
```bash
pkg install cloudflared -y
cloudflared tunnel --url http://localhost:3000
```
Chiqgan `https://....trycloudflare.com` manzilini `.env` dagi `WEBAPP_URL=` ga yozib, `npm start` ni qayta ishga tushiring.
