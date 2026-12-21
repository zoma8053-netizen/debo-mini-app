require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const { db, getOrCreateUser, recordLedger, serializeUser } = require('./db');
const {
  verifyTelegramInitData,
  createTonProofChallenge,
  consumeTonProofChallenge
} = require('./auth');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const ICON_URL = process.env.ICON_URL || 'https://wallet.tg/images/logo-288.png';
const TWA_RETURN_URL = process.env.TWA_RETURN_URL || 'https://t.me/Debo66bot/Debo';
const TG_WALLET_URL = 'https://t.me/wallet';
const MANIFEST_FILE = path.join(__dirname, 'tonconnect-manifest.json');

app.use(express.json({ limit: '1mb' }));

function getBaseUrl(req) {
  if (process.env.PUBLIC_URL) return String(process.env.PUBLIC_URL).replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function requireTgAuth(req, res, next) {
  const initData = req.body?.initData || req.headers['x-telegram-init-data'] || '';
  const check = verifyTelegramInitData(initData, BOT_TOKEN);

  if (!check.ok) {
    if (!BOT_TOKEN && process.env.ALLOW_INSECURE_DEV === 'true' && req.body?.devUserId) {
      req.tgUser = {
        id: String(req.body.devUserId),
        first_name: req.body.devFirstName || 'عضو Debo',
        username: req.body.devUsername || ''
      };
      req.authDevMode = true;
      return next();
    }
    return res.status(401).json({
      ok: false,
      error: 'فشل التحقق من هوية تليجرام',
      reason: check.reason
    });
  }

  req.tgUser = check.user;
  req.authDevMode = Boolean(check.devMode);
  return next();
}

app.get('/tonconnect-manifest.json', (req, res) => {
  const baseUrl = getBaseUrl(req);
  if (fs.existsSync(MANIFEST_FILE)) {
    try {
      const m = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
      const url = m.url && !String(m.url).includes('your-railway-domain') ? m.url : baseUrl;
      return res.json({
        url,
        name: m.name || 'Debo',
        iconUrl: m.iconUrl || ICON_URL
      });
    } catch {}
  }
  return res.json({
    url: baseUrl,
    name: 'Debo',
    iconUrl: ICON_URL
  });
});

app.post('/api/auth/session', requireTgAuth, (req, res) => {
  const user = getOrCreateUser(req.tgUser);
  const challenge = createTonProofChallenge(user.id);
  return res.json({
    ok: true,
    devMode: req.authDevMode,
    user,
    tonProofChallenge: challenge
  });
});

app.post('/api/wallet/challenge', requireTgAuth, (req, res) => {
  const user = getOrCreateUser(req.tgUser);
  const challenge = createTonProofChallenge(user.id);
  return res.json({ ok: true, challenge });
});

app.post('/api/daily/claim', requireTgAuth, (req, res) => {
  const current = getOrCreateUser(req.tgUser);
  if (current.dailyClaimed) {
    return res.json({ ok: true, alreadyClaimed: true, user: current });
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET daily_claimed = 1, balance = ROUND(balance + 25, 6)
      WHERE tg_id = ? AND daily_claimed = 0
    `).run(current.id);
    recordLedger(current.id, 'daily_claim', 25, { source: 'mini_app' });
  });
  tx();

  const updated = serializeUser(db.prepare('SELECT * FROM users WHERE tg_id = ?').get(current.id));
  return res.json({ ok: true, user: updated });
});

app.post('/api/mining/boost', requireTgAuth, (req, res) => {
  const current = getOrCreateUser(req.tgUser);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET level = level + 1,
          rate_per_hour = ROUND(rate_per_hour * 2, 2),
          hash_rate = ROUND(hash_rate * 2, 2)
      WHERE tg_id = ?
    `).run(current.id);
    recordLedger(current.id, 'mining_boost', 0, { newLevel: current.level + 1 });
  });
  tx();

  const updated = serializeUser(db.prepare('SELECT * FROM users WHERE tg_id = ?').get(current.id));
  return res.json({ ok: true, user: updated });
});

app.post('/api/tasks/complete', requireTgAuth, (req, res) => {
  const current = getOrCreateUser(req.tgUser);
  const taskId = String(req.body?.taskId || '');
  const rewardMap = { t1: 50, t2: 100, t3: 75 };
  const reward = rewardMap[taskId];

  if (!reward) {
    return res.status(400).json({ ok: false, error: 'مهمة غير صالحة' });
  }

  if (current.completedTasks.includes(taskId)) {
    return res.json({ ok: true, alreadyCompleted: true, user: current });
  }

  const nextTasks = [...current.completedTasks, taskId];
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET completed_tasks = ?, balance = ROUND(balance + ?, 6)
      WHERE tg_id = ?
    `).run(JSON.stringify(nextTasks), reward, current.id);
    recordLedger(current.id, 'task_reward', reward, { taskId });
  });
  tx();

  const updated = serializeUser(db.prepare('SELECT * FROM users WHERE tg_id = ?').get(current.id));
  return res.json({ ok: true, user: updated });
});

app.post('/api/wallet/connect', requireTgAuth, (req, res) => {
  const current = getOrCreateUser(req.tgUser);
  const address = String(req.body?.walletAddress || '').trim();
  const appName = String(req.body?.walletAppName || 'Telegram Wallet').trim();
  const nonce = String(req.body?.proofNonce || '').trim();

  if (!address || address.length < 16) {
    return res.status(400).json({ ok: false, error: 'عنوان المحفظة غير صالح' });
  }

  const proofValid = nonce ? consumeTonProofChallenge(current.id, nonce) : false;
  const verifiedFlag = proofValid ? 1 : 0;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET wallet_address = ?,
          wallet_app_name = ?,
          wallet_verified = ?,
          wallet_verified_at = ?
      WHERE tg_id = ?
    `).run(
      address,
      appName,
      verifiedFlag,
      verifiedFlag ? new Date().toISOString() : null,
      current.id
    );
    recordLedger(current.id, 'wallet_connect', 0, {
      address,
      appName,
      proofConsumed: proofValid
    });
  });
  tx();

  const updated = serializeUser(db.prepare('SELECT * FROM users WHERE tg_id = ?').get(current.id));
  return res.json({ ok: true, proofConsumed: proofValid, user: updated });
});

app.post('/api/wallet/disconnect', requireTgAuth, (req, res) => {
  const current = getOrCreateUser(req.tgUser);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET wallet_address = '',
          wallet_app_name = '',
          wallet_verified = 0,
          wallet_verified_at = NULL
      WHERE tg_id = ?
    `).run(current.id);
    recordLedger(current.id, 'wallet_disconnect', 0, {});
  });
  tx();

  const updated = serializeUser(db.prepare('SELECT * FROM users WHERE tg_id = ?').get(current.id));
  return res.json({ ok: true, user: updated });
});

app.use((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Debo • Mini App</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg: #040407; --card: #12111b; --card-elev: #1d1a2b;
      --gold-shine: #fff7c9; --gold: #f0be43; --gold-deep: #8f5c0c;
      --violet-btn: #242038; --green-badge: rgba(34, 197, 94, 0.16); --green-txt: #4ade80;
      --red-badge: rgba(239, 68, 68, 0.16); --red-txt: #f87171;
      --text: #fbfaff; --muted: #a19cb3; --line: rgba(240, 190, 67, 0.36);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, Tahoma, sans-serif; -webkit-tap-highlight-color: transparent; }
    body {
      min-height: 100vh;
      background:
        radial-gradient(circle at 50% -12%, rgba(255, 247, 201, 0.24), transparent 44%),
        radial-gradient(circle at 85% 28%, rgba(240, 190, 67, 0.14), transparent 42%),
        linear-gradient(180deg, #09080f 0%, var(--bg) 55%, #020204 100%);
      color: var(--text); padding: 12px 12px 88px;
    }
    .app { max-width: 440px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .brand-hdr { display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 4px 0 2px; }
    .brand-row {
      display: inline-flex; align-items: center; gap: 8px; font-size: 1.25rem; font-weight: 900;
      background: linear-gradient(90deg, var(--gold-shine), var(--gold), #d39b26);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    }
    .mini-chip {
      display: inline-flex; align-items: center;
      background: linear-gradient(135deg, rgba(240, 190, 67, 0.2), rgba(143, 92, 12, 0.12));
      border: 1px solid var(--line); color: var(--gold-shine);
      padding: 4px 12px; border-radius: 999px; font-size: 0.74rem; font-weight: 700;
    }
    .card {
      position: relative; overflow: hidden;
      background: linear-gradient(155deg, rgba(255, 247, 201, 0.09) 0%, var(--card-elev) 24%, var(--card) 100%);
      border: 1px solid var(--line); border-radius: 22px; padding: 16px;
      box-shadow: 0 18px 36px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 247, 201, 0.18);
    }
    .bal-lbl { font-size: 0.82rem; color: var(--muted); margin-bottom: 8px; }
    .bal-flex { display: flex; align-items: center; gap: 10px; direction: ltr; justify-content: flex-end; }
    .bal-num { font-size: 2.05rem; font-weight: 900; color: var(--text); font-variant-numeric: tabular-nums; }
    .bal-unit { font-size: 1.05rem; font-weight: 800; color: var(--gold-shine); }
    .today-gain { margin-top: 8px; font-size: 0.82rem; font-weight: 800; color: var(--green-txt); direction: ltr; text-align: right; }
    .active-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
    .active-title { display: inline-flex; align-items: center; gap: 8px; font-size: 0.98rem; font-weight: 800; color: var(--gold-shine); }
    .badge-live {
      background: var(--green-badge); color: var(--green-txt);
      border: 1px solid rgba(74, 222, 128, 0.35); padding: 4px 11px; border-radius: 999px; font-size: 0.74rem; font-weight: 800;
    }
    .metrics-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; text-align: center; margin-bottom: 14px; }
    .m-lbl { font-size: 0.74rem; color: var(--muted); margin-bottom: 5px; }
    .m-val { font-size: 0.98rem; font-weight: 800; color: var(--text); direction: ltr; font-variant-numeric: tabular-nums; }
    .m-val.gold { color: var(--gold-shine); }
    .m-sub { font-size: 0.7rem; color: var(--green-txt); margin-top: 3px; direction: ltr; }
    .m-sub.muted { color: var(--muted); }
    .prog-track { height: 9px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-bottom: 6px; }
    .prog-fill { height: 100%; width: 68%; border-radius: 999px; background: linear-gradient(90deg, var(--gold-deep), var(--gold), var(--gold-shine)); transition: width 0.3s linear; }
    .prog-meta { display: flex; justify-content: space-between; align-items: center; font-size: 0.75rem; color: var(--muted); direction: ltr; }
    .btn-boost, .tg-wallet-btn {
      width: 100%; padding: 13px; border-radius: 15px; border: 1px solid rgba(255, 247, 201, 0.55);
      background: linear-gradient(135deg, var(--gold-shine), var(--gold) 52%, var(--gold-deep));
      color: #090702; font-weight: 900; font-size: 0.9rem; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      box-shadow: 0 8px 22px rgba(240, 190, 67, 0.26);
    }
    .ctrl-grid { margin-top: 12px; }
    .sec-heading { font-size: 1rem; font-weight: 800; color: var(--text); margin: 2px 2px; }
    .quest-row {
      display: flex; justify-content: space-between; align-items: center; gap: 10px;
      background: linear-gradient(155deg, rgba(255, 247, 201, 0.05), var(--card));
      border: 1px solid var(--line); border-radius: 18px; padding: 13px;
    }
    .quest-left { display: flex; align-items: center; gap: 11px; }
    .q-icon {
      width: 42px; height: 42px; border-radius: 13px;
      background: rgba(240, 190, 67, 0.14); border: 1px solid var(--line);
      display: grid; place-items: center; flex-shrink: 0;
    }
    .q-title { font-size: 0.9rem; font-weight: 800; color: var(--text); }
    .q-sub { font-size: 0.76rem; color: var(--muted); margin-top: 2px; }
    .q-btn {
      padding: 8px 14px; border-radius: 11px; border: 1px solid rgba(255, 255, 255, 0.14);
      background: var(--violet-btn); color: var(--text); font-weight: 800; font-size: 0.8rem; cursor: pointer; white-space: nowrap;
    }
    .q-btn.claimed { background: var(--green-badge); color: var(--green-txt); border-color: rgba(74, 222, 128, 0.35); }
    .tab-pane { display: none; flex-direction: column; gap: 12px; }
    .tab-pane.active { display: flex; }
    .btn-secondary {
      width: 100%; padding: 11px; border-radius: 13px; border: 1px solid var(--line);
      background: var(--violet-btn); color: var(--gold-shine); font-weight: 800; font-size: 0.84rem; cursor: pointer;
    }
    .btn-disconnect {
      width: 100%; padding: 11px; border-radius: 13px; border: 1px solid rgba(248, 113, 113, 0.35);
      background: var(--red-badge); color: var(--red-txt); font-weight: 800; font-size: 0.84rem; cursor: pointer; display: none;
    }
    .btn-disconnect.show { display: block; }
    .kv-box {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      padding: 10px 12px; border-radius: 12px; background: rgba(0, 0, 0, 0.35);
      border: 1px solid rgba(240, 190, 67, 0.18); font-size: 0.82rem;
    }
    .b-nav {
      position: fixed; bottom: 0; left: 0; right: 0;
      background: rgba(9, 8, 15, 0.97); backdrop-filter: blur(14px);
      border-top: 1px solid var(--line); display: grid; grid-template-columns: repeat(5, 1fr);
      padding: 7px 4px 10px; z-index: 40;
    }
    .b-item {
      background: none; border: none; color: var(--muted);
      display: flex; flex-direction: column; align-items: center; gap: 3px;
      font-size: 0.69rem; font-weight: 700; cursor: pointer;
    }
    .b-item.active { color: var(--gold-shine); }
    .toast {
      position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
      background: #1d180c; border: 1px solid var(--gold); color: var(--gold-shine);
      padding: 9px 16px; border-radius: 12px; font-size: 0.84rem; font-weight: 800; display: none; z-index: 99;
    }
    .toast.show { display: block; }
  </style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute">
    <defs>
      <linearGradient id="deboGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff7c9" />
        <stop offset="52%" stop-color="#f0be43" />
        <stop offset="100%" stop-color="#8f5c0c" />
      </linearGradient>
    </defs>
    <symbol id="ic-debo-hex" viewBox="0 0 28 28">
      <path d="M14 2L24.4 8v12L14 26 3.6 20V8L14 2z" fill="none" stroke="url(#deboGold)" stroke-width="2.2" />
      <path d="M10.5 9.5h3.5a4.5 4.5 0 0 1 0 9h-3.5v-9zm3 2.3v4.4h.5a2.2 2.2 0 0 0 0-4.4h-.5z" fill="url(#deboGold)" />
    </symbol>
    <symbol id="ic-pickaxe" viewBox="0 0 24 24">
      <path d="M14.5 4.5l5 5M11 8l6 6" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" />
      <path d="M13 10l-8.5 8.5a1.5 1.5 0 0 0 2.1 2.1L15 12" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" fill="none" />
      <path d="M16 3c2.5 0 5 2.5 5 5" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" fill="none" />
    </symbol>
    <symbol id="ic-tg-wallet" viewBox="0 0 24 24">
      <path d="M21.5 4.5L3.2 11.6c-1.2.5-1.2 1.2-.2 1.5l4.7 1.5 10.9-6.9c.5-.3 1-.1.6.2l-8.8 8-.3 4.8c.5 0 .7-.2 1-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8L23 6c.3-1.2-.5-1.8-1.5-1.5z" fill="currentColor" />
    </symbol>
    <symbol id="ic-tasks" viewBox="0 0 24 24">
      <path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
      <circle cx="5" cy="6" r="1.4" fill="currentColor" /><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="5" cy="18" r="1.4" fill="currentColor" />
    </symbol>
    <symbol id="ic-friends" viewBox="0 0 24 24">
      <circle cx="9" cy="8.5" r="3.2" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <circle cx="17" cy="9.5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.9" />
      <path d="M16 19a4.5 4.5 0 0 1 5-3.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </symbol>
    <symbol id="ic-gear" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.8" />
    </symbol>
    <symbol id="ic-gift" viewBox="0 0 24 24">
      <rect x="3" y="9" width="18" height="12" rx="2" fill="none" stroke="url(#deboGold)" stroke-width="2" />
      <path d="M12 9v12M3 13.5h18" stroke="url(#deboGold)" stroke-width="2" />
      <path d="M12 9c-1.5-2.5-5-2.5-5-.5S10 9 12 9zm0 0c1.5-2.5 5-2.5 5-.5S14 9 12 9z" fill="none" stroke="url(#deboGold)" stroke-width="1.9" />
    </symbol>
    <symbol id="ic-star" viewBox="0 0 24 24">
      <polygon points="12 3 14.8 8.8 21.2 9.7 16.6 14.2 17.7 20.6 12 17.6 6.3 20.6 7.4 14.2 2.8 9.7 9.2 8.8 12 3" fill="none" stroke="url(#deboGold)" stroke-width="2" stroke-linejoin="round" />
    </symbol>
  </svg>

  <div id="toast" class="toast"></div>

  <div class="app">
    <header class="brand-hdr">
      <div class="brand-row"><svg width="25" height="25"><use href="#ic-debo-hex"></use></svg><span>Debo</span></div>
      <div class="mini-chip"><span>تعدين تلقائي • Mini App</span></div>
    </header>

    <div id="pane-mining" class="tab-pane active">
      <div class="card">
        <div class="bal-lbl">رصيدك الحالي</div>
        <div class="bal-flex"><svg width="28" height="28"><use href="#ic-debo-hex"></use></svg><span id="bal-main" class="bal-num">0.1254</span><span class="bal-unit">DEBO</span></div>
        <div class="today-gain">+0.82 اليوم ↗</div>
      </div>

      <div class="card">
        <div class="active-top">
          <div class="active-title"><svg width="20" height="20"><use href="#ic-pickaxe"></use></svg><span>التعدين نشط</span></div>
          <span class="badge-live">نشط الآن</span>
        </div>
        <div class="metrics-3">
          <div><div class="m-lbl">سرعة التعدين</div><div id="m-hash" class="m-val">12.5 H/s</div><div class="m-sub">↑ +2.1</div></div>
          <div><div class="m-lbl">المكسب بالساعة</div><div id="m-rate" class="m-val gold">+24.3 DEBO</div><div class="m-sub muted">≈ 0.0024 USDT</div></div>
          <div><div class="m-lbl">وقت التشغيل</div><div id="m-uptime" class="m-val">00:00:00</div><div class="m-sub muted">تلقائي</div></div>
        </div>
        <div class="prog-track"><div id="prog-fill" class="prog-fill"></div></div>
        <div class="prog-meta"><span id="prog-pct">68%</span><span id="prog-left">تقدم جلسة التعدين 68%</span></div>
        <div class="ctrl-grid"><button id="boost-btn" class="btn-boost" type="button"><span>تعزيز ×2</span><span>🚀</span></button></div>
      </div>

      <div class="sec-heading">مهام للحصول على DEBO</div>
      <div class="quest-row">
        <div class="quest-left"><div class="q-icon"><svg width="22" height="22"><use href="#ic-gift"></use></svg></div><div><div class="q-title">دعوة صديق</div><div class="q-sub">احصل على +100 DEBO لكل صديق</div></div></div>
        <button id="invite-quick-btn" class="q-btn" type="button">دعوة</button>
      </div>
      <div class="quest-row">
        <div class="quest-left"><div class="q-icon"><svg width="22" height="22"><use href="#ic-star"></use></svg></div><div><div class="q-title">تسجيل الدخول اليومي</div><div class="q-sub">+25 DEBO المكافأة اليومية</div></div></div>
        <button id="daily-claim-btn" class="q-btn" type="button">مطالبة ✓</button>
      </div>
    </div>

    <div id="pane-wallet" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-shine);">ربط محفظة تليجرام بحساب العضو</div>
        <div class="q-sub">يتم طلب تحدٍ أمني (nonce) من السيرفر ثم ربط المحفظة وحفظ العنوان في قاعدة البيانات.</div>
        <button id="tg-wallet-btn" class="tg-wallet-btn" type="button"><svg width="18" height="18"><use href="#ic-tg-wallet"></use></svg><span id="tg-wallet-btn-txt">ربط محفظة تليجرام</span></button>
        
        <button id="disconnect-wallet-btn" class="btn-disconnect" type="button">فصل ربط المحفظة</button>
        <div class="kv-box"><span class="q-sub">حالة الربط</span><span id="w-status" style="color:var(--gold-shine); font-weight:700;">غير مربوطة</span></div>
        <div class="kv-box"><span class="q-sub">المحفظة المتصلة</span><span id="w-provider" style="color:var(--gold-shine); font-weight:700;">—</span></div>
        <div class="kv-box"><span class="q-sub">عنوان العضو</span><span id="w-addr" style="color:var(--gold-shine); direction:ltr; font-weight:700;">—</span></div>
      </div>
    </div>

    <div id="pane-tasks" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-shine);">جميع المهام المتاحة</div>
        <div id="tasks-container" style="display:flex; flex-direction:column; gap:8px;"></div>
      </div>
    </div>

    <div id="pane-friends" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-shine);">برنامج دعوة الأصدقاء</div>
        <div class="kv-box"><span class="q-sub">عدد المدعوين</span><span id="f-count" style="color:var(--gold-shine); font-weight:800;">0</span></div>
        <button id="copy-ref-btn" class="tg-wallet-btn" type="button">نسخ رابط الدعوة</button>
      </div>
    </div>

    <div id="pane-settings" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-shine);">إعدادات الحساب</div>
        <div class="kv-box"><span class="q-sub">العضو</span><span id="s-name" style="font-weight:700;">عضو Debo</span></div>
        <div class="kv-box"><span class="q-sub">المستوى</span><span id="s-level" style="color:var(--gold-shine); font-weight:700;">المستوى 1</span></div>
        <div class="kv-box"><span class="q-sub">وضع التحقق</span><span id="s-auth" style="color:var(--gold-shine); font-weight:700;">في انتظار الجلسة</span></div>
      </div>
    </div>
  </div>

  <nav class="b-nav">
    <button class="b-item active" data-p="mining" type="button"><svg width="21" height="21"><use href="#ic-pickaxe"></use></svg><span>التعدين</span></button>
    <button class="b-item" data-p="wallet" type="button"><svg width="21" height="21"><use href="#ic-tg-wallet"></use></svg><span>المحفظة</span></button>
    <button class="b-item" data-p="tasks" type="button"><svg width="21" height="21"><use href="#ic-tasks"></use></svg><span>المهام</span></button>
    <button class="b-item" data-p="friends" type="button"><svg width="21" height="21"><use href="#ic-friends"></use></svg><span>الأصدقاء</span></button>
    <button class="b-item" data-p="settings" type="button"><svg width="21" height="21"><use href="#ic-gear"></use></svg><span>الإعدادات</span></button>
  </nav>

  <script>
    const TWA_RETURN_URL = ${JSON.stringify(TWA_RETURN_URL)};
    const TG_WALLET_URL = ${JSON.stringify(TG_WALLET_URL)};
    const tg = window.Telegram?.WebApp || null;
    if (tg) { tg.ready(); tg.expand(); try { tg.setHeaderColor('#040407'); tg.setBackgroundColor('#040407'); } catch {} }
    const initData = tg?.initData || '';
    const tgUser = tg?.initDataUnsafe?.user || null;

    let tonConnectUI = null;
    try {
      if (window.TON_CONNECT_UI) {
        tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
          manifestUrl: 'https://debo-mini-app-production.up.railway.app/tonconnect-manifest.json',
          actionsConfiguration: { twaReturnUrl: TWA_RETURN_URL }
        });
      }
    } catch (e) { console.error(e); }

    const TASKS = [
      { id: 't1', title: 'الانضمام إلى قناة Debo الرسمية', reward: 50 },
      { id: 't2', title: 'ربط محفظة تليجرام بحساب Debo', reward: 100 },
      { id: 't3', title: 'تفعيل تعزيز التعدين ×2', reward: 75 }
    ];

    let state = { balance: 0.1254, ratePerHour: 24.3, hashRate: 12.5, level: 1, invitedCount: 0, dailyClaimed: false, completedTasks: [], walletAddress: '', walletAppName: '', walletConnected: false, walletVerified: false };
    let currentNonce = '';
    let authStatusText = 'في انتظار الجلسة';
    let uptimeSec = 0, progressPct = 68;

    function notify(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg; el.classList.add('show');
      clearTimeout(notify._t); notify._t = setTimeout(() => el.classList.remove('show'), 2500);
    }

    function authPayload(extra = {}) {
      return Object.assign({ initData }, extra);
    }

    async function apiPost(url, extra = {}) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authPayload(extra))
      });
      return r.json();
    }

    function switchPane(name) {
      document.querySelectorAll('.b-item').forEach((b) => b.classList.toggle('active', b.dataset.p === name));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + name));
    }
    document.querySelectorAll('.b-item').forEach((b) => b.addEventListener('click', () => switchPane(b.dataset.p)));

    const shortAddr = (a) => (a && a.length > 10 ? a.slice(0, 6) + '...' + a.slice(-4) : (a || '—'));
    const formatHMS = (t) => [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':');

    function render() {
      const addr = state.walletAddress || '';
      const connected = Boolean(addr);
      document.getElementById('bal-main').textContent = Number(state.balance || 0).toFixed(4);
      document.getElementById('m-hash').textContent = Number(state.hashRate || 12.5).toFixed(1) + ' H/s';
      document.getElementById('m-rate').textContent = '+' + Number(state.ratePerHour || 24.3).toFixed(1) + ' DEBO';
      document.getElementById('m-uptime').textContent = formatHMS(uptimeSec);
      document.getElementById('prog-fill').style.width = progressPct + '%';
      document.getElementById('prog-pct').textContent = progressPct + '%';
      document.getElementById('prog-left').textContent = 'تقدم جلسة التعدين ' + progressPct + '%';

      const dailyBtn = document.getElementById('daily-claim-btn');
      dailyBtn.textContent = state.dailyClaimed ? 'تمت ✓' : 'مطالبة ✓';
      dailyBtn.classList.toggle('claimed', Boolean(state.dailyClaimed));

      document.getElementById('w-status').textContent = connected ? (state.walletVerified ? 'مرتبطة وموثقة' : 'مرتبطة (بانتظار إثبات)') : 'غير مربوطة';
      document.getElementById('w-provider').textContent = connected ? (state.walletAppName || 'Telegram Wallet') : '—';
      document.getElementById('w-addr').textContent = connected ? shortAddr(addr) : '—';
      document.getElementById('tg-wallet-btn-txt').textContent = connected ? 'تغيير المحفظة المرتبطة' : 'ربط محفظة تليجرام';
      document.getElementById('disconnect-wallet-btn').classList.toggle('show', connected);

      document.getElementById('f-count').textContent = String(state.invitedCount || 0);
      document.getElementById('s-name').textContent = tgUser?.first_name || state.firstName || 'عضو Debo';
      document.getElementById('s-level').textContent = 'المستوى ' + (state.level || 1);
      document.getElementById('s-auth').textContent = authStatusText;

      const list = document.getElementById('tasks-container');
      list.innerHTML = '';
      TASKS.forEach((t) => {
        const done = state.completedTasks.includes(t.id);
        const row = document.createElement('div');
        row.className = 'quest-row';
        row.innerHTML = '<div><div class="q-title">' + t.title + '</div><div class="q-sub">+' + t.reward + ' DEBO</div></div>';
        const btn = document.createElement('button');
        btn.className = 'q-btn' + (done ? ' claimed' : '');
        btn.textContent = done ? 'مكتملة' : 'إتمام';
        btn.disabled = done;
        if (!done) {
          btn.addEventListener('click', async () => {
            const d = await apiPost('/api/tasks/complete', { taskId: t.id });
            if (d?.ok) { state = d.user; render(); notify('تمت إضافة +' + t.reward + ' DEBO'); }
            else notify(d?.error || 'تعذر إتمام المهمة');
          });
        }
        row.appendChild(btn);
        list.appendChild(row);
      });
    }

    async function refreshChallenge() {
      const ch = await apiPost('/api/wallet/challenge');
      if (ch?.ok && ch.challenge?.nonce) currentNonce = ch.challenge.nonce;
    }

    tonConnectUI?.onStatusChange(async (wallet) => {
      if (!wallet?.account?.address) {
        if (state.walletAddress) {
          const d = await apiPost('/api/wallet/disconnect');
          if (d?.ok) { state = d.user; render(); notify('تم فصل ربط المحفظة'); }
        }
        return;
      }
      if (!currentNonce) await refreshChallenge();
      const d = await apiPost('/api/wallet/connect', {
        walletAddress: wallet.account.address,
        walletAppName: wallet.device?.appName || wallet.name || 'Telegram Wallet',
        proofNonce: currentNonce
      });
      if (d?.ok) {
        state = d.user;
        currentNonce = '';
        render();
        notify('تم ربط المحفظة وحفظها في قاعدة البيانات');
        await refreshChallenge();
      } else {
        notify(d?.error || 'تعذر حفظ ربط المحفظة');
      }
    });

    setInterval(() => {
      uptimeSec += 1;
      progressPct = progressPct >= 100 ? 10 : progressPct + 1;
      state.balance = Number((Number(state.balance || 0) + (Number(state.ratePerHour) || 24.3) / 3600).toFixed(4));
      render();
    }, 1000);

    document.getElementById('boost-btn').addEventListener('click', async () => {
      const d = await apiPost('/api/mining/boost');
      if (d?.ok) { state = d.user; render(); notify('تم تفعيل التعزيز ×2'); }
      else notify(d?.error || 'تعذر التفعيل');
    });
    document.getElementById('invite-quick-btn').addEventListener('click', () => switchPane('friends'));
    document.getElementById('daily-claim-btn').addEventListener('click', async () => {
      if (state.dailyClaimed) return notify('تمت مطالبة اليوم بالفعل');
      const d = await apiPost('/api/daily/claim');
      if (d?.ok) { state = d.user; render(); notify('تمت إضافة +25 DEBO'); }
    });
    document.getElementById('copy-ref-btn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(TWA_RETURN_URL); } catch {}
      notify('تم نسخ رابط الدعوة');
    });
    document.getElementById('tg-wallet-btn').addEventListener('click', async () => {
      if (!tonConnectUI) return notify('تعذر تهيئة TON Connect');
      await refreshChallenge();
      try { await tonConnectUI.openModal(); } catch { notify('تم إلغاء الاتصال'); }
    });
    document.getElementById('open-tg-wallet-direct-btn').addEventListener('click', () => {
      tg?.openTelegramLink ? tg.openTelegramLink(TG_WALLET_URL) : window.open(TG_WALLET_URL, '_blank', 'noopener,noreferrer');
    });
    document.getElementById('disconnect-wallet-btn').addEventListener('click', async () => {
      try { if (tonConnectUI?.connected) await tonConnectUI.disconnect(); } catch {}
      const d = await apiPost('/api/wallet/disconnect');
      if (d?.ok) { state = d.user; render(); notify('تم فصل ربط المحفظة'); }
    });

    (async () => {
      render();
      try {
        const s = await apiPost('/api/auth/session');
        if (s?.ok) {
          state = s.user;
          currentNonce = s.tonProofChallenge?.nonce || '';
          authStatusText = s.devMode ? 'وضع تطوير محلي' : 'موثق بـ HMAC-SHA256';
          render();
        } else {
          authStatusText = 'مطلوب فتحه من تليجرام';
          render();
        }
      } catch {
        authStatusText = 'تعذر الاتصال بالسيرفر';
        render();
      }
    })();
  </script>

<script id="debo-single-wallet-link">
(function () {
  function hideDirectWalletButtons() {
    document.querySelectorAll('button,a,div,span').forEach((el) => {
      if (el.children.length === 0 && /فتح محفظة تليجرام مباشرة/.test(el.textContent || '')) {
        const box = el.closest('button,a') || el;
        box.remove();
      }
    });
  }
  async function syncLinkedWallet(wallet) {
    if (!wallet || !wallet.account || !wallet.account.address) return;
    const payload = {
      walletAddress: wallet.account.address,
      walletName: (wallet.device && wallet.device.appName) || 'TON Wallet',
      walletPublicKey: wallet.account.publicKey || '',
      tonProof: (wallet.connectItems && wallet.connectItems.tonProof && wallet.connectItems.tonProof.proof) || null
    };
    const res = await fetch('/api/wallet/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) window.location.reload();
  }
  function bindConnectOnly() {
    hideDirectWalletButtons();
    const ui = window.tonConnectUI;
    if (!ui) return;
    if (typeof ui.onStatusChange === 'function' && !window.__deboStatusBound) {
      window.__deboStatusBound = true;
      ui.onStatusChange((w) => { syncLinkedWallet(w).catch(() => {}); });
    }
    const btn = [...document.querySelectorAll('button,a')].find((el) => /ربط محفظة تليجرام/.test(el.textContent || ''));
    if (btn && !btn.dataset.deboBound) {
      btn.dataset.deboBound = '1';
      btn.removeAttribute('onclick');
      btn.addEventListener('click', async (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (ui.connectedWallet) {
          await syncLinkedWallet(ui.connectedWallet);
        } else if (typeof ui.openModal === 'function') {
          await ui.openModal();
        }
      }, true);
    }
  }
  const obs = new MutationObserver(bindConnectOnly);
  document.addEventListener('DOMContentLoaded', () => {
    bindConnectOnly();
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(bindConnectOnly, 1200);
  });
})();
</script>
</body>
</html>`);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Debo server listening on port ${PORT}`);
});
