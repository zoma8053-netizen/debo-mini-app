const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '512kb' }));

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = path.join(__dirname, 'members_data.json');
const MAX_STOCK = 150.0;

function readStore() {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    const raw = fs.readFileSync(DATA_FILE, 'utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeStore(data) {
  try {
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error('Failed to write members_data.json:', err.message);
  }
}

function cleanText(value, maxLen = 140) {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function ensureMemberRecord(store, memberId, memberName) {
  const id = String(memberId || '').trim();
  const name = typeof memberName === 'string' && memberName.trim() ? memberName.trim() : 'عضو تيليجرام';
  const now = new Date().toISOString();

  if (!store[id] || typeof store[id] !== 'object') {
    store[id] = {
      memberId: id,
      name,
      balance: 0,
      pendingStock: 0.0764,
      claimedTasks: [],
      walletAddress: '',
      walletPublicKey: '',
      walletName: '',
      walletLinked: false,
      linkedAt: null,
      updatedAt: now
    };
  } else {
    store[id].memberId = id;
    store[id].name = name;
    store[id].balance = Math.max(0, Number(store[id].balance) || 0);
    store[id].pendingStock = Math.min(MAX_STOCK, Math.max(0, Number(store[id].pendingStock) || 0));
    store[id].claimedTasks = Array.isArray(store[id].claimedTasks)
      ? store[id].claimedTasks.filter((i) => Number.isInteger(i) && i >= 0)
      : [];
    store[id].walletAddress = cleanText(store[id].walletAddress, 140);
    store[id].walletPublicKey = cleanText(store[id].walletPublicKey, 140);
    store[id].walletName = cleanText(store[id].walletName, 80);
    store[id].walletLinked = Boolean(store[id].walletAddress);
    store[id].updatedAt = now;
  }

  return store[id];
}

// ملف تعريف التطبيق لربط المحافظ عبر TON Connect
app.get('/tonconnect-manifest.json', (req, res) => {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  const origin = `${proto}://${host}`;

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.json({
    url: origin,
    name: 'Debo',
    iconUrl: `${origin}/icon.svg`
  });
});

app.get('/icon.svg', (req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.send(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
      '<rect width="128" height="128" rx="28" fill="#e6b646"/>' +
      '<text x="64" y="84" font-size="68" font-weight="900" text-anchor="middle" fill="#161003">D</text>' +
    '</svg>'
  );
});

// المسار الوحيد المعتمد لحفظ عنوان المحفظة الحقيقي أو فصله
app.post('/api/wallet/link', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const memberId = String(body.memberId || '').trim();
  if (!memberId) {
    return res.status(400).json({ ok: false, error: 'missing_member_id' });
  }

  const store = readStore();
  const member = ensureMemberRecord(store, memberId, body.name);

  if (typeof body.balance === 'number' && Number.isFinite(body.balance) && body.balance >= 0) {
    member.balance = body.balance;
  }
  if (typeof body.pendingStock === 'number' && Number.isFinite(body.pendingStock) && body.pendingStock >= 0) {
    member.pendingStock = Math.min(MAX_STOCK, body.pendingStock);
  }
  if (Array.isArray(body.claimedTasks)) {
    member.claimedTasks = body.claimedTasks.filter((i) => Number.isInteger(i) && i >= 0);
  }

  if (body.action === 'unlink' || body.walletAddress === '') {
    member.walletAddress = '';
    member.walletPublicKey = '';
    member.walletName = '';
    member.walletLinked = false;
    member.linkedAt = null;
  } else if (typeof body.walletAddress === 'string' && body.walletAddress.trim()) {
    member.walletAddress = cleanText(body.walletAddress, 140);
    member.walletPublicKey = cleanText(body.walletPublicKey, 140);
    member.walletName = cleanText(body.walletName || 'Telegram Wallet', 80);
    member.walletLinked = true;
    if (!member.linkedAt) {
      member.linkedAt = new Date().toISOString();
    }
  }

  writeStore(store);

  return res.status(200).json({
    ok: true,
    memberId: member.memberId,
    walletLinked: member.walletLinked,
    walletAddress: member.walletAddress,
    walletPublicKey: member.walletPublicKey,
    walletName: member.walletName,
    linkedAt: member.linkedAt,
    member
  });
});

const INDEX_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>DEBO — محطة التعدين الذهبية</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg-black: #060608;
      --bg-card: #101016;
      --bg-card-2: #171620;
      --gold-bright: #fff3bd;
      --gold-main: #e6b646;
      --gold-grad: linear-gradient(135deg, #fff5c4 0%, #e8b94b 46%, #96640b 100%);
      --text-main: #fbf8f1;
      --text-muted: #a39c8c;
      --border-gold: rgba(230, 182, 70, 0.28);
      --success: #26d07c;
    }

    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }

    body {
      margin: 0;
      padding: 0 0 92px 0;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at 50% -8%, rgba(230, 182, 70, 0.2), transparent 52%), var(--bg-black);
      color: var(--text-main);
      min-height: 100vh;
    }

    .app-shell { max-width: 480px; margin: 0 auto; padding: 14px; }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: linear-gradient(180deg, rgba(28, 26, 37, 0.96), rgba(13, 13, 18, 0.96));
      border: 1px solid var(--border-gold);
      border-radius: 20px;
      padding: 11px 14px;
    }

    .brand-title {
      font-weight: 900;
      font-size: 15px;
      background: var(--gold-grad);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .brand-sub {
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .id-tag {
      display: inline-block;
      margin-top: 2px;
      font-size: 10.5px;
      font-weight: 800;
      color: var(--gold-bright);
      direction: ltr;
    }

    .balance-pill {
      display: flex;
      align-items: center;
      gap: 6px;
      background: rgba(230, 182, 70, 0.12);
      border: 1px solid var(--border-gold);
      border-radius: 14px;
      padding: 8px 12px;
      font-weight: 800;
      font-size: 13px;
      color: var(--gold-bright);
      white-space: nowrap;
    }

    .card {
      margin-top: 14px;
      background: linear-gradient(180deg, var(--bg-card-2), var(--bg-card));
      border: 1px solid var(--border-gold);
      border-radius: 24px;
      padding: 18px;
    }

    .mining-center { text-align: center; }

    .status-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }

    .status-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(38, 208, 124, 0.11);
      border: 1px solid rgba(38, 208, 124, 0.34);
      color: #92f5c3;
      font-size: 12px;
      font-weight: 700;
    }

    .level-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(230, 182, 70, 0.12);
      border: 1px solid var(--border-gold);
      color: var(--gold-bright);
      font-size: 12px;
      font-weight: 800;
    }

    .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--success); }

    .counter-panel {
      background: rgba(9, 9, 13, 0.82);
      border: 1px solid rgba(230, 182, 70, 0.24);
      border-radius: 20px;
      padding: 14px 12px;
    }

    .counter-caption { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }

    .dbo-amount {
      font-size: 38px;
      font-weight: 900;
      direction: ltr;
      background: var(--gold-grad);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      line-height: 1.15;
    }

    .dbo-ticker { margin-top: 4px; font-size: 11px; color: var(--gold-main); font-weight: 700; direction: ltr; }

    .stats-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-top: 12px; }

    .mini-stat {
      background: rgba(9, 9, 13, 0.72);
      border: 1px solid rgba(230, 182, 70, 0.16);
      border-radius: 14px;
      padding: 10px;
      text-align: center;
    }

    .mini-stat-label { font-size: 11px; color: var(--text-muted); }
    .mini-stat-val { margin-top: 3px; font-size: 13px; font-weight: 800; color: var(--gold-bright); direction: ltr; }

    .core-wrap {
      position: relative;
      width: 164px;
      height: 164px;
      margin: 20px auto;
      display: grid;
      place-items: center;
      cursor: pointer;
    }

    .core-ring { width: 148px; height: 148px; border-radius: 50%; padding: 4px; background: var(--gold-grad); transition: transform 0.14s ease; }
    .core-wrap:active .core-ring { transform: scale(0.94); }

    .core-inner {
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background: radial-gradient(circle at 32% 28%, #29253a, #0b0b10 76%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }

    .core-tap-hint { font-size: 10px; font-weight: 800; color: var(--gold-bright); }

    .stock-box {
      background: rgba(8, 8, 12, 0.72);
      border: 1px solid rgba(230, 182, 70, 0.2);
      border-radius: 16px;
      padding: 12px 14px;
      margin-bottom: 14px;
    }

    .stock-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }
    .stock-head span:last-child { color: var(--gold-bright); font-weight: 800; direction: ltr; }

    .progress-track { height: 10px; border-radius: 999px; background: #1b1a24; overflow: hidden; }
    .progress-fill { height: 100%; width: 1%; background: var(--gold-grad); border-radius: 999px; transition: width 0.25s ease; }

    .btn-gold {
      width: 100%;
      border: none;
      border-radius: 16px;
      padding: 13px 16px;
      font-size: 14px;
      font-weight: 900;
      color: #161003;
      background: var(--gold-grad);
      cursor: pointer;
    }

    .btn-cancel {
      width: 100%;
      border: 1px solid rgba(255, 130, 130, 0.35);
      border-radius: 14px;
      padding: 10px 14px;
      font-size: 12px;
      font-weight: 800;
      color: #ffb0b0;
      background: rgba(255, 80, 80, 0.1);
      cursor: pointer;
      margin-top: 8px;
    }

    .section-title { font-size: 15px; font-weight: 800; margin: 0 0 12px; color: var(--gold-bright); }

    .task-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px;
      border-radius: 16px;
      background: rgba(9, 9, 13, 0.74);
      border: 1px solid rgba(230, 182, 70, 0.18);
      margin-bottom: 10px;
    }

    .task-item:last-child { margin-bottom: 0; }
    .task-name { font-size: 13px; font-weight: 800; }
    .task-reward { font-size: 12px; color: var(--gold-main); font-weight: 800; margin-top: 2px; direction: ltr; text-align: right; }

    .btn-claim {
      border: 1px solid var(--border-gold);
      background: rgba(230, 182, 70, 0.12);
      color: var(--gold-bright);
      font-weight: 800;
      font-size: 12px;
      padding: 9px 13px;
      border-radius: 12px;
      cursor: pointer;
    }

    .btn-claim.done { background: rgba(38, 208, 124, 0.14); border-color: rgba(38, 208, 124, 0.36); color: #92f5c3; }

    .wallet-desc { font-size: 13px; color: var(--text-muted); line-height: 1.65; margin-bottom: 14px; text-align: center; }

    .member-card {
      background: rgba(8, 8, 12, 0.78);
      border: 1px solid rgba(230, 182, 70, 0.22);
      border-radius: 16px;
      padding: 12px 14px;
      margin-bottom: 14px;
    }

    .member-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; padding: 6px 0; }
    .member-row span:first-child { color: var(--text-muted); }
    .member-row span:last-child { color: var(--gold-bright); font-weight: 800; direction: ltr; word-break: break-all; text-align: left; }

    .wallet-panel {
      background: rgba(8, 8, 12, 0.78);
      border: 1px solid rgba(230, 182, 70, 0.25);
      border-radius: 18px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
    }

    .wallet-badge {
      display: inline-flex;
      align-items: center;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      background: rgba(230, 182, 70, 0.14);
      border: 1px solid var(--border-gold);
      color: var(--gold-bright);
    }

    .wallet-badge.linked {
      background: rgba(38, 208, 124, 0.14);
      border-color: rgba(38, 208, 124, 0.38);
      color: #92f5c3;
    }

    .wallet-status { font-size: 12px; font-weight: 700; color: var(--text-muted); word-break: break-all; text-align: center; }
    .toast { margin-top: 10px; font-size: 12px; font-weight: 700; color: #92f5c3; min-height: 18px; text-align: center; }

    .view { display: none; }
    .view.active { display: block; }

    .bottom-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: rgba(10, 10, 15, 0.96);
      border-top: 1px solid var(--border-gold);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding: 8px 8px 12px;
    }

    .nav-btn {
      background: none;
      border: none;
      color: var(--text-muted);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      padding: 4px;
    }

    .nav-btn.active { color: var(--gold-bright); }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div style="min-width:0;">
        <div class="brand-title">DEBO STATION</div>
        <div class="brand-sub" id="tgUserName">حساب العضو</div>
        <div class="id-tag" id="headerMemberId">ID: --</div>
      </div>
      <div class="balance-pill"><span id="totalBalance">0.00</span> DBO</div>
    </header>

    <section id="view-station" class="view active">
      <div class="card mining-center">
        <div class="status-row">
          <div class="status-chip"><span class="status-dot"></span><span>المحطة نشطة</span></div>
          <div class="level-chip">المستوى 1</div>
        </div>

        <div class="counter-panel">
          <div class="counter-caption">عداد التعدين المباشر</div>
          <div class="dbo-amount" id="minedDisplay">0.000000</div>
          <div class="dbo-ticker">+0.006944 DBO / sec</div>
        </div>

        <div class="stats-grid">
          <div class="mini-stat">
            <div class="mini-stat-label">معدل التعدين بالساعة</div>
            <div class="mini-stat-val">25.00 DBO/h</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-label">سعة المخزون القصوى</div>
            <div class="mini-stat-val">150.00 DBO</div>
          </div>
        </div>

        <div class="core-wrap" id="mineCore">
          <div class="core-ring">
            <div class="core-inner">
              <span class="core-tap-hint">تعزيز التعدين</span>
            </div>
          </div>
        </div>

        <div class="stock-box">
          <div class="stock-head">
            <span>نسبة امتلاء المخزون</span>
            <span id="stockLabel">0.0% • 0.0000 / 150.00</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" id="stockBar"></div>
          </div>
        </div>

        <button class="btn-gold" id="claimBtn" type="button">جمع DBO الآن</button>
      </div>
    </section>

    <section id="view-tasks" class="view">
      <div class="card">
        <h2 class="section-title">المهام والمكافآت الذهبية</h2>
        <div class="task-item">
          <div>
            <div class="task-name">تشغيل دورة التعدين الذهبية</div>
            <div class="task-reward">+50.00 DBO</div>
          </div>
          <button class="btn-claim" type="button" data-reward="50" onclick="completeTask(this)">استلام</button>
        </div>
        <div class="task-item">
          <div>
            <div class="task-name">دعوة مستكشف إلى المحطة</div>
            <div class="task-reward">+120.00 DBO</div>
          </div>
          <button class="btn-claim" type="button" data-reward="120" onclick="completeTask(this)">استلام</button>
        </div>
        <div class="task-item">
          <div>
            <div class="task-name">تفعيل المحفظة الذهبية</div>
            <div class="task-reward">+75.00 DBO</div>
          </div>
          <button class="btn-claim" type="button" data-reward="75" onclick="completeTask(this)">استلام</button>
        </div>
      </div>
    </section>

    <section id="view-wallet" class="view">
      <div class="card">
        <h2 class="section-title" style="text-align:center;">ربط محفظة تيليجرام</h2>
        <p class="wallet-desc">اضغط الزر لفتح محفظة تيليجرام وتأكيد الاتصال وعرض عنوان TON الخاص بك.</p>

        <div class="member-card">
          <div class="member-row"><span>العضو</span><span id="memberNameVal">غير محدد</span></div>
          <div class="member-row"><span>معرف العضو (Telegram ID)</span><span id="memberIdVal">غير متوفر</span></div>
          <div class="member-row"><span>المحفظة</span><span id="walletProviderVal">--</span></div>
          <div class="member-row"><span>عنوان TON</span><span id="linkedAddressVal">غير مرتبطة</span></div>
        </div>

        <button class="btn-gold" id="connectTgWalletBtn" type="button">ربط محفظة تيليجرام</button>
        <button class="btn-cancel" id="disconnectWalletBtn" type="button" style="display:none;">فصل المحفظة</button>

        <div class="wallet-panel">
          <div class="wallet-badge" id="walletBadge">غير مرتبطة</div>
          <div class="wallet-status" id="walletStatusText">اضغط ربط محفظة تيليجرام لفتح شاشة الاتصال بالمحفظة</div>
        </div>
        <div class="toast" id="toastMsg"></div>
      </div>
    </section>
  </div>

  <nav class="bottom-nav">
    <button class="nav-btn active" type="button" data-target="view-station" onclick="switchTab(this)">التعدين</button>
    <button class="nav-btn" type="button" data-target="view-tasks" onclick="switchTab(this)">المهام</button>
    <button class="nav-btn" type="button" data-target="view-wallet" onclick="switchTab(this)">المحفظة</button>
  </nav>

  <script>
    const tg = window.Telegram && window.Telegram.WebApp;
    const tgUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user ? tg.initDataUnsafe.user : null;

    if (tg) {
      try { tg.ready(); tg.expand(); } catch (_) {}
    }

    let memberId = "guest";
    let displayName = "عضو تيليجرام";

    if (tgUser && tgUser.id) {
      memberId = String(tgUser.id);
      displayName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "عضو تيليجرام";
    } else {
      try {
        let savedGuest = sessionStorage.getItem("debo_guest_id");
        if (!savedGuest) {
          savedGuest = "guest_" + Math.floor(100000 + Math.random() * 900000);
          sessionStorage.setItem("debo_guest_id", savedGuest);
        }
        memberId = savedGuest;
      } catch (_) {}
    }

    document.getElementById("tgUserName").textContent = "مرحباً، " + displayName;
    document.getElementById("headerMemberId").textContent = "ID: " + memberId;
    document.getElementById("memberNameVal").textContent = displayName;
    document.getElementById("memberIdVal").textContent = memberId;

    const STORAGE_KEY = "debo_tg_real_" + memberId;
    const MAX_STOCK = 150.0;
    const RATE_PER_TICK = 25.0 / 36000.0;

    let state = {
      balance: 0,
      pendingStock: 0.0764,
      claimedTasks: [],
      walletAddress: "",
      walletPublicKey: "",
      walletName: ""
    };

    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (cached) {
        state.balance = Math.max(0, Number(cached.balance) || 0);
        state.pendingStock = Math.min(MAX_STOCK, Math.max(0, Number(cached.pendingStock) || 0));
        state.claimedTasks = Array.isArray(cached.claimedTasks) ? cached.claimedTasks : [];
        if (typeof cached.walletAddress === "string" && cached.walletAddress.trim()) {
          state.walletAddress = cached.walletAddress.trim();
          state.walletPublicKey = typeof cached.walletPublicKey === "string" ? cached.walletPublicKey : "";
          state.walletName = typeof cached.walletName === "string" ? cached.walletName : "Telegram Wallet";
        }
      }
    } catch (_) {}

    async function showToast(msg) {
      const el = document.getElementById("toastMsg");
      el.textContent = msg;
      setTimeout(() => { if (el.textContent === msg) el.textContent = ""; }, 3000);
    }

    function renderWalletState() {
      const badge = document.getElementById("walletBadge");
      const status = document.getElementById("walletStatusText");
      const addrLabel = document.getElementById("linkedAddressVal");
      const provLabel = document.getElementById("walletProviderVal");
      const connBtn = document.getElementById("connectTgWalletBtn");
      const discBtn = document.getElementById("disconnectWalletBtn");

      if (state.walletAddress) {
        addrLabel.textContent = state.walletAddress;
        provLabel.textContent = state.walletName || "Telegram Wallet";
        badge.textContent = "مرتبطة بالعضو " + memberId;
        badge.classList.add("linked");
        status.textContent = "تم ربط عنوان TON وحفظه عبر /api/wallet/link";
        connBtn.style.display = "none";
        discBtn.style.display = "block";
      } else {
        addrLabel.textContent = "غير مرتبطة";
        provLabel.textContent = "--";
        badge.textContent = "غير مرتبطة";
        badge.classList.remove("linked");
        status.textContent = "اضغط ربط محفظة تيليجرام لفتح شاشة الاتصال بالمحفظة";
        connBtn.style.display = "block";
        discBtn.style.display = "none";
      }
    }

    function renderStats() {
      document.getElementById("totalBalance").textContent = state.balance.toFixed(2);
      document.getElementById("minedDisplay").textContent = state.pendingStock.toFixed(6);
      const pct = Math.min(100, Math.max(0, (state.pendingStock / MAX_STOCK) * 100));
      document.getElementById("stockLabel").textContent = pct.toFixed(1) + "% • " + state.pendingStock.toFixed(4) + " / 150.00";
      document.getElementById("stockBar").style.width = Math.max(2, pct) + "%";
      renderWalletState();
    }

    function restoreTasks() {
      document.querySelectorAll(".btn-claim").forEach((btn, idx) => {
        if (state.claimedTasks.includes(idx)) {
          btn.textContent = "مكتمل ✓";
          btn.classList.add("done");
        }
      });
    }

    async function syncWithServer(extraPayload = {}) {
  try {
    if (!memberId) return false;
    const res = await fetch("/api/wallet/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId,
        name: displayName,
        balance: state.balance,
        pendingStock: state.pendingStock,
        claimedTasks: state.claimedTasks,
        walletAddress: state.walletAddress,
        walletPublicKey: state.walletPublicKey,
        walletName: state.walletName,
        ...extraPayload
      })
    });
    const data = await res.json();
    if (data && data.ok) {
      if (typeof data.walletAddress === "string") state.walletAddress = data.walletAddress;
      if (typeof data.walletPublicKey === "string") state.walletPublicKey = data.walletPublicKey;
      if (typeof data.walletName === "string") state.walletName = data.walletName;
      if (typeof renderWalletState === "function") renderWalletState();
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
} {
      try {
        const res = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memberId,
            name: displayName,
            balance: state.balance,
            pendingStock: state.pendingStock,
            claimedTasks: state.claimedTasks,
            walletAddress: state.walletAddress,
            walletPublicKey: state.walletPublicKey,
            walletName: state.walletName,
            ...extraPayload
          })
        });
        const data = await res.json();
        return Boolean(data && data.ok);
      } catch (_) {
        return false;
      }
    }

    async function persistAndSync(extraPayload = {}) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
      return syncWithServer(extraPayload);
    }

    let tonConnectUI = null;
    try {
      if (window.TON_CONNECT_UI && typeof window.TON_CONNECT_UI.TonConnectUI === "function") {
        tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
          manifestUrl: window.location.origin + "/tonconnect-manifest.json",
          actionsConfiguration: {
            twaReturnUrl: "https://t.me"
          }
        });

        tonConnectUI.onStatusChange(async (wallet) => {
          if (wallet && wallet.account && wallet.account.address) {
            state.walletAddress = wallet.account.address;
            state.walletPublicKey = wallet.account.publicKey || "";
            state.walletName = (wallet.device && wallet.device.appName) || "Telegram Wallet";
            renderWalletState();
            const ok = await persistAndSync();
            showToast(ok ? "تم ربط محفظة تيليجرام وحفظ العنوان" : "تم ربط المحفظة محلياً");
          } else if (!wallet && state.walletAddress) {
            state.walletAddress = "";
            state.walletPublicKey = "";
            state.walletName = "";
            renderWalletState();
            await persistAndSync({ action: "unlink" });
          }
        });
      }
    } catch (_) {}

    document.getElementById("connectTgWalletBtn").addEventListener("click", async () => {
      if (tonConnectUI) {
        try {
          await tonConnectUI.openSingleWalletModal({
            name: "Wallet",
            appName: "telegram-wallet",
            bridgeUrl: "https://bridge.tonapi.io/bridge",
            universalLink: "https://t.me/wallet/start",
            deepLink: "ton://",
            imageUrl: window.location.origin + "/icon.svg",
            aboutUrl: "https://wallet.tg"
          });
          return;
        } catch (_) {
          try {
            await tonConnectUI.openModal();
            return;
          } catch (_) {}
        }
      }

      if (tg && typeof tg.openTelegramLink === "function") {
        tg.openTelegramLink("https://t.me/wallet/start");
      } else {
        window.open("https://t.me/wallet/start", "_blank", "noopener,noreferrer");
      }
    });

    document.getElementById("disconnectWalletBtn").addEventListener("click", async () => {
      try {
        if (tonConnectUI && tonConnectUI.connected) {
          await tonConnectUI.disconnect();
        }
      } catch (_) {}
      state.walletAddress = "";
      state.walletPublicKey = "";
      state.walletName = "";
      renderWalletState();
      const ok = await persistAndSync({ action: "unlink" });
      showToast(ok ? "تم فصل المحفظة" : "تم فصل المحفظة محلياً");
    });

    setInterval(() => {
      if (state.pendingStock < MAX_STOCK) {
        state.pendingStock = Math.min(MAX_STOCK, state.pendingStock + RATE_PER_TICK);
        renderStats();
      }
    }, 100);

    setInterval(() => persistAndSync(), 6000);

    document.getElementById("mineCore").addEventListener("click", () => {
      state.pendingStock = Math.min(MAX_STOCK, state.pendingStock + 0.05);
      renderStats();
      persistAndSync();
    });

    document.getElementById("claimBtn").addEventListener("click", () => {
      if (state.pendingStock <= 0) {
        showToast("لا يوجد رصيد معلق للجمع حالياً");
        return;
      }
      const gained = state.pendingStock;
      state.balance += gained;
      state.pendingStock = 0;
      renderStats();
      persistAndSync();
      showToast("تم جمع +" + gained.toFixed(4) + " DBO");
    });

    function completeTask(btn) {
      const buttons = Array.from(document.querySelectorAll(".btn-claim"));
      const idx = buttons.indexOf(btn);
      if (btn.classList.contains("done")) return;
      const reward = parseFloat(btn.getAttribute("data-reward") || "0");
      state.balance += reward;
      if (idx !== -1 && !state.claimedTasks.includes(idx)) state.claimedTasks.push(idx);
      btn.textContent = "مكتمل ✓";
      btn.classList.add("done");
      renderStats();
      persistAndSync();
      showToast("تم إضافة +" + reward + " DBO");
    }

    function switchTab(btn) {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      const _t=document.getElementById(btn.getAttribute("data-target"));if(_t)_t.classList.add("active");
    }

    renderStats();
    restoreTasks();
    syncWithServer();
  </script>

<script id="debo-ton-real-link">
(function () {
  const TON_REGEX = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;
  function currentUserId() {
    try {
      const tgUser = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (tgUser && tgUser.id) return String(tgUser.id);
    } catch (_) {}
    if (window.state && window.state.userId) return String(window.state.userId);
    const p = new URLSearchParams(location.search);
    return p.get("userId") || p.get("id") || "guest";
  }
  async function linkTonAddress(rawAddr) {
    const addr = String(rawAddr || "").trim();
    if (!TON_REGEX.test(addr)) {
      if (typeof showToast === "function") showToast("أدخل عنوان TON صحيحاً (يبدأ بـ EQ أو UQ)");
      return false;
    }
    const res = await fetch("/api/wallet/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: currentUserId(), walletAddress: addr, walletType: "TON" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (typeof showToast === "function") showToast(data.message || "تعذر ربط محفظة TON");
      return false;
    }
    if (window.state) {
      window.state.walletAddress = data.walletAddress;
      window.state.walletName = "TON Wallet";
      window.state.walletType = "TON";
    }
    if (typeof renderWalletState === "function") renderWalletState();
    if (typeof renderStats === "function") renderStats();
    if (typeof showToast === "function") showToast("تم ربط محفظة TON بنجاح");
    return true;
  }
  window.linkTonAddress = linkTonAddress;
})();
</script>



<script id="debo-wallet-no-bot-redirect">
(function () {
  if (window.__deboTonGuardLoaded) return;
  window.__deboTonGuardLoaded = true;

  var TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;
  var blockExt = false;

  if (window.Telegram && window.Telegram.WebApp) {
    var rawOpenLink = window.Telegram.WebApp.openLink;
    var rawOpenTg = window.Telegram.WebApp.openTelegramLink;

    window.Telegram.WebApp.openLink = function (url, opts) {
      if (blockExt && /t.me|Debo66bot/i.test(String(url || ""))) return;
      if (typeof rawOpenLink === "function") return rawOpenLink.call(this, url, opts);
    };

    window.Telegram.WebApp.openTelegramLink = function (url) {
      if (blockExt) return;
      if (typeof rawOpenTg === "function") return rawOpenTg.call(this, url);
    };
  }

  function uid() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function showTonBox() {
    var old = document.getElementById("debo-ton-modal");
    if (old) old.remove();

    var wrap = document.createElement("div");
    wrap.id = "debo-ton-modal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;";

    var box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:420px;background:#171510;border:1px solid #eab308;border-radius:16px;padding:18px;color:#fff;box-sizing:border-box;";

    var title = document.createElement("div");
    title.textContent = "ربط محفظة TON الفعلية";
    title.style.cssText = "font-size:17px;font-weight:700;color:#facc15;margin-bottom:8px;";

    var savedAddr = localStorage.getItem("debo_ton_addr") || "";
    var info = document.createElement("div");
    info.textContent = savedAddr ? ("العنوان المربوط: " + savedAddr) : "أدخل عنوان TON الصحيح لحفظه على حسابك";
    info.style.cssText = "font-size:12px;color:#d6d3d1;margin-bottom:12px;word-break:break-all;";

    var input = document.createElement("input");
    input.type = "text";
    input.value = savedAddr;
    input.placeholder = "EQ... أو UQ...";
    input.style.cssText = "width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #524623;background:#0d0c09;color:#fff;font-size:13px;margin-bottom:12px;";

    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;";

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "حفظ وربط TON";
    saveBtn.style.cssText = "flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "إغلاق";
    closeBtn.style.cssText = "padding:11px 14px;border:1px solid #57534e;border-radius:10px;background:transparent;color:#e7e5e4;cursor:pointer;";

    var msg = document.createElement("div");
    msg.style.cssText = "margin-top:10px;font-size:12px;color:#facc15;";

    saveBtn.addEventListener("click", async function () {
      var addr = (input.value || "").trim();
      if (!TON_RE.test(addr)) {
        msg.textContent = "عنوان TON غير صالح. تأكد أن العنوان يبدأ بـ EQ أو UQ.";
        return;
      }
      msg.textContent = "جاري حفظ العنوان...";
      try {
        var res = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: uid(), walletAddress: addr, walletType: "TON" })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          msg.textContent = data.message || "تعذر حفظ الربط في السيرفر";
          return;
        }
        var finalAddr = data.walletAddress || addr;
        localStorage.setItem("debo_ton_addr", finalAddr);
        if (window.state) window.state.walletAddress = finalAddr;
        info.textContent = "العنوان المربوط: " + finalAddr;
        msg.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (e) {
        msg.textContent = "خطأ في الاتصال بالسيرفر.";
      }
    });

    closeBtn.addEventListener("click", function () {
      wrap.remove();
    });

    actions.appendChild(saveBtn);
    actions.appendChild(closeBtn);
    box.appendChild(title);
    box.appendChild(info);
    box.appendChild(input);
    box.appendChild(actions);
    box.appendChild(msg);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
  }

  document.addEventListener("click", function (e) {
    var target = e.target.closest("button, a, [role='button'], div");
    if (!target) return;
    var text = (target.textContent || "").trim();
    if (/ربطs*محفظة|محفظةs*تيليجرام|Connects*Wallet|TONs*Wallet/i.test(text)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      blockExt = true;
      setTimeout(function () { blockExt = false; }, 1500);
      showTonBox();
    }
  }, true);
})();
</script>
<script id="debo-wallet-no-bot-redirect">
(function () {
  if (window.__deboTonGuardLoaded) return;
  window.__deboTonGuardLoaded = true;

  var TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;
  var blockExt = false;

  if (window.Telegram && window.Telegram.WebApp) {
    var rawOpenLink = window.Telegram.WebApp.openLink;
    var rawOpenTg = window.Telegram.WebApp.openTelegramLink;

    window.Telegram.WebApp.openLink = function (url, opts) {
      if (blockExt && /t.me|Debo66bot/i.test(String(url || ""))) return;
      if (typeof rawOpenLink === "function") return rawOpenLink.call(this, url, opts);
    };

    window.Telegram.WebApp.openTelegramLink = function (url) {
      if (blockExt) return;
      if (typeof rawOpenTg === "function") return rawOpenTg.call(this, url);
    };
  }

  function uid() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function showTonBox() {
    var old = document.getElementById("debo-ton-modal");
    if (old) old.remove();

    var wrap = document.createElement("div");
    wrap.id = "debo-ton-modal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;";

    var box = document.createElement("div");
    box.style.cssText = "width:100%;max-width:420px;background:#171510;border:1px solid #eab308;border-radius:16px;padding:18px;color:#fff;box-sizing:border-box;";

    var title = document.createElement("div");
    title.textContent = "ربط محفظة TON الفعلية";
    title.style.cssText = "font-size:17px;font-weight:700;color:#facc15;margin-bottom:8px;";

    var savedAddr = localStorage.getItem("debo_ton_addr") || "";
    var info = document.createElement("div");
    info.textContent = savedAddr ? ("العنوان المربوط: " + savedAddr) : "أدخل عنوان TON الصحيح لحفظه على حسابك";
    info.style.cssText = "font-size:12px;color:#d6d3d1;margin-bottom:12px;word-break:break-all;";

    var input = document.createElement("input");
    input.type = "text";
    input.value = savedAddr;
    input.placeholder = "EQ... أو UQ...";
    input.style.cssText = "width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #524623;background:#0d0c09;color:#fff;font-size:13px;margin-bottom:12px;";

    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;";

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "حفظ وربط TON";
    saveBtn.style.cssText = "flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "إغلاق";
    closeBtn.style.cssText = "padding:11px 14px;border:1px solid #57534e;border-radius:10px;background:transparent;color:#e7e5e4;cursor:pointer;";

    var msg = document.createElement("div");
    msg.style.cssText = "margin-top:10px;font-size:12px;color:#facc15;";

    saveBtn.addEventListener("click", async function () {
      var addr = (input.value || "").trim();
      if (!TON_RE.test(addr)) {
        msg.textContent = "عنوان TON غير صالح. تأكد أن العنوان يبدأ بـ EQ أو UQ.";
        return;
      }
      msg.textContent = "جاري حفظ العنوان...";
      try {
        var res = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: uid(), walletAddress: addr, walletType: "TON" })
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          msg.textContent = data.message || "تعذر حفظ الربط في السيرفر";
          return;
        }
        var finalAddr = data.walletAddress || addr;
        localStorage.setItem("debo_ton_addr", finalAddr);
        if (window.state) window.state.walletAddress = finalAddr;
        info.textContent = "العنوان المربوط: " + finalAddr;
        msg.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (e) {
        msg.textContent = "خطأ في الاتصال بالسيرفر.";
      }
    });

    closeBtn.addEventListener("click", function () {
      wrap.remove();
    });

    actions.appendChild(saveBtn);
    actions.appendChild(closeBtn);
    box.appendChild(title);
    box.appendChild(info);
    box.appendChild(input);
    box.appendChild(actions);
    box.appendChild(msg);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
  }

  document.addEventListener("click", function (e) {
    var target = e.target.closest("button, a, [role='button'], div");
    if (!target) return;
    var text = (target.textContent || "").trim();
    if (/ربطs*محفظة|محفظةs*تيليجرام|Connects*Wallet|TONs*Wallet/i.test(text)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      blockExt = true;
      setTimeout(function () { blockExt = false; }, 1500);
      showTonBox();
    }
  }, true);
})();
</script>







<script>
/* DEBO_REAL_TON_CONNECT_APPROVAL */
(function(){
  if(window.__DEBO_CLEAN_TON_READY__)return;
  window.__DEBO_CLEAN_TON_READY__=true;
  window.__DEBO_UNIFIED_WALLET_ACTIVE__=true;
  let lastSavedAddress="";
  let isSavingWallet=false;

  function getMemberId(){
    if(typeof memberId!=="undefined"&&memberId)return String(memberId);
    const tg=window.Telegram&&window.Telegram.WebApp;
    const u=tg&&tg.initDataUnsafe&&tg.initDataUnsafe.user;
    return u&&u.id?String(u.id):"";
  }

  function paintWallet(addr,prov){
    const cleanAddr=String(addr||"").trim();
    const cleanProv=String(prov||"TON Connect").trim();
    if(!cleanAddr)return;
    if(typeof state!=="undefined"&&state){
      state.walletAddress=cleanAddr;
      state.walletName=cleanProv;
    }
    const addrEl=document.getElementById("linkedAddressVal");
    if(addrEl)addrEl.textContent=cleanAddr;
    const provEl=document.getElementById("walletProviderVal");
    if(provEl)provEl.textContent=cleanProv;
    if(typeof renderWallet==="function"){
      try{renderWallet();}catch(_){}
    }
  }

  async function saveWalletOnce(addr,prov){
    const cleanAddr=String(addr||"").trim();
    const cleanProv=String(prov||"TON Connect").trim();
    if(!cleanAddr||isSavingWallet||cleanAddr===lastSavedAddress)return;
    isSavingWallet=true;
    paintWallet(cleanAddr,cleanProv);
    try{
      const uid=getMemberId();
      const res=await fetch("/api/wallet/link",{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({memberId:uid,userId:uid,walletAddress:cleanAddr,address:cleanAddr,provider:cleanProv})
      });
      if(res.ok){
        lastSavedAddress=cleanAddr;
        if(typeof showToast==="function")showToast("تم ربط محفظة TON وحفظها بنجاح");
      }
    }catch(_){
    }finally{
      isSavingWallet=false;
    }
  }

  function getTonUi(){
    return (typeof tonConnectUI!=="undefined"&&tonConnectUI)||window.tonConnectUI||null;
  }

  function bindTonEvents(){
    const ui=getTonUi();
    if(!ui||typeof ui.onStatusChange!=="function"||ui.__deboBound)return;
    ui.__deboBound=true;
    ui.onStatusChange(function(wallet){
      if(wallet&&wallet.account&&wallet.account.address){
        const prov=(wallet.device&&wallet.device.appName)||"TON Connect";
        saveWalletOnce(wallet.account.address,prov);
      }
    });
  }

  bindTonEvents();
  setInterval(bindTonEvents,1500);

  document.addEventListener("click",async function(e){
    if(window.__DEBO_UNIFIED_WALLET_ACTIVE__&&!e.isTrusted)return;
    const btn=e.target&&e.target.closest("#connectTgWalletBtn,[data-action=\"connect-wallet\"],.connect-wallet-btn");
    if(!btn)return;
    e.preventDefault();
    e.stopImmediatePropagation();
    bindTonEvents();
    const ui=getTonUi();
    if(!ui){
      if(typeof showToast==="function")showToast("واجهة TON Connect غير جاهزة بعد");
      return;
    }
    try{
      if(ui.connected&&ui.account&&ui.account.address){
        const prov=(ui.wallet&&ui.wallet.device&&ui.wallet.device.appName)||"TON Connect";
        await saveWalletOnce(ui.account.address,prov);
        return;
      }
      if(typeof ui.openModal==="function"){
        await ui.openModal();
      }
    }catch(_){
      if(typeof showToast==="function")showToast("تعذر فتح نافذة موافقة المحفظة");
    }
  },true);
})();
</script>
<script>
/* DEBO_SAFE_BTNS_RUNTIME */
(function(){
  if(window.__DEBO_SAFE_BTNS_ACTIVE__)return;
  window.__DEBO_SAFE_BTNS_ACTIVE__=true;

  function activateTabElement(btn){
    if(!btn)return;
    try{
      document.querySelectorAll(".nav-btn").forEach(function(b){b.classList.remove("active");});
      btn.classList.add("active");
      if(typeof switchTab==="function"){try{switchTab(btn);}catch(_){}}
      var targetId=btn.getAttribute("data-tab")||btn.getAttribute("data-target")||btn.getAttribute("data-view")||"";
      var txt=(btn.textContent||"").trim();
      if(!targetId){
        if(txt.indexOf("محفظ")>-1)targetId="wallet";
        else if(txt.indexOf("مهام")>-1)targetId="tasks";
        else if(txt.indexOf("تعدين")>-1)targetId="mining";
      }
      if(targetId){
        var views=document.querySelectorAll(".view,[data-view],[data-tab-panel],[id^=\"view-\"],[id^=\"tab-\"]");
        var matched=false;
        views.forEach(function(v){
          var id=(v.id||"").toLowerCase();
          var dv=(v.getAttribute("data-view")||v.getAttribute("data-tab-panel")||"").toLowerCase();
          var hit=(id.indexOf(targetId.toLowerCase())>-1)||(dv.indexOf(targetId.toLowerCase())>-1);
          if(hit){matched=true;v.style.display="block";v.classList.add("active");v.classList.remove("hidden");}
        });
        if(matched){
          views.forEach(function(v){
            var id=(v.id||"").toLowerCase();
            var dv=(v.getAttribute("data-view")||v.getAttribute("data-tab-panel")||"").toLowerCase();
            var hit=(id.indexOf(targetId.toLowerCase())>-1)||(dv.indexOf(targetId.toLowerCase())>-1);
            if(!hit){v.classList.remove("active");}
          });
        }
        if(targetId.toLowerCase().indexOf("wallet")>-1&&typeof renderWalletState==="function"){
          try{renderWalletState();}catch(_){}
        }
      }
    }catch(_){}
  }

  document.addEventListener("click",function(e){
    var t=e.target;
    if(!t)return;
    var navBtn=t.closest(".nav-btn,[data-tab],[data-target],[data-view]");
    if(navBtn){activateTabElement(navBtn);return;}
    var wBtn=t.closest("#connectTgWalletBtn,[data-action=\"connect-wallet\"],.connect-wallet-btn");
    if(wBtn){
      try{
        var ui=(typeof tonConnectUI!=="undefined"&&tonConnectUI)||window.tonConnectUI||null;
        if(ui&&typeof ui.openModal==="function"){ui.openModal();}
      }catch(_){}
    }
  },false);
})();
</script>

<script>(function(){function bindDeboUI(){const tabs=document.querySelectorAll("[data-target],.nav-btn,[data-tab]");tabs.forEach(function(btn){if(btn.dataset.deboBound)return;btn.dataset.deboBound="1";btn.addEventListener("click",function(e){e.preventDefault();const targetId=btn.getAttribute("data-target")||btn.getAttribute("data-tab")||"view-"+(btn.id||"").replace(/^tab-?/i,"");document.querySelectorAll(".view,.tab-view,.page-view,[id^=\"view-\"]").forEach(function(v){v.classList.remove("active");v.style.display="none";});const target=document.getElementById(targetId)||document.getElementById("view-"+targetId);if(target){target.classList.add("active");target.style.display="block";}tabs.forEach(function(b){b.classList.remove("active");});btn.classList.add("active");});});const conn=document.getElementById("connectTgWalletBtn");if(conn&&!conn.dataset.deboBound){conn.dataset.deboBound="1";conn.addEventListener("click",function(){if(window.tonConnectUI&&typeof window.tonConnectUI.openModal==="function"){try{window.tonConnectUI.openModal();return;}catch(_){}}const tg=window.Telegram&&window.Telegram.WebApp;if(tg&&typeof tg.openTelegramLink==="function"){tg.openTelegramLink("https://t.me/wallet/start");}else{window.open("https://t.me/wallet/start","_blank","noopener,noreferrer");}});}const disc=document.getElementById("disconnectWalletBtn");if(disc&&!disc.dataset.deboBound){disc.dataset.deboBound="1";disc.addEventListener("click",function(){if(window.tonConnectUI&&typeof window.tonConnectUI.disconnect==="function"){try{window.tonConnectUI.disconnect();}catch(_){}}});}}if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",bindDeboUI);}else{bindDeboUI();}setTimeout(bindDeboUI,800);})();</script>

<script id="debo-force-fix">(function(){function runFix(){document.querySelectorAll("*").forEach(function(el){const st=getComputedStyle(el);if(st.position==="fixed"&&parseInt(st.zIndex||"0",10)>50&&el.offsetWidth>window.innerWidth*0.7&&el.offsetHeight>window.innerHeight*0.7){el.style.pointerEvents="none";}});const allButtons=Array.from(document.querySelectorAll("button,[role=button],.tab,.nav-item,.nav-btn,[data-target],[data-tab],a,div")).filter(function(el){const txt=(el.innerText||"").trim();return el.tagName==="BUTTON"||el.hasAttribute("data-target")||el.hasAttribute("data-tab")||el.classList.contains("nav-btn")||["التعدين","المهام","المحفظة","تعزيز التعدين","جمع DBO الآن"].includes(txt);});allButtons.forEach(function(btn){if(btn.dataset.forcedClick)return;btn.dataset.forcedClick="1";btn.style.cursor="pointer";btn.style.pointerEvents="auto";btn.addEventListener("click",function(e){e.stopPropagation();const txt=(btn.innerText||"").trim();const tgt=btn.getAttribute("data-target")||btn.getAttribute("data-tab");document.querySelectorAll("[id^=\"view-\"],.view,.tab-content,.page").forEach(function(sec){sec.style.display="none";sec.classList.remove("active");});let shown=false;if(tgt){const el=document.getElementById(tgt)||document.getElementById("view-"+tgt);if(el){el.style.display="block";el.classList.add("active");shown=true;}}if(!shown){const map={"التعدين":["view-mining","mining","miningSection","sec-mining"],"المهام":["view-tasks","tasks","tasksSection","sec-tasks"],"المحفظة":["view-wallet","wallet","walletSection","sec-wallet"]};const cands=map[txt]||[];for(const id of cands){const el=document.getElementById(id);if(el){el.style.display="block";el.classList.add("active");shown=true;break;}}}if(txt==="المحفظة"||btn.id==="connectTgWalletBtn"){const w=document.getElementById("walletModal")||document.getElementById("view-wallet")||document.getElementById("walletPanel");if(w){w.style.display="block";w.classList.add("active");}else if(window.tonConnectUI&&typeof window.tonConnectUI.openModal==="function"){try{window.tonConnectUI.openModal();}catch(_){}}}},true);});}if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",runFix);}else{runFix();}setInterval(runFix,1000);})();</script>
</body>
</html>`;

app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(INDEX_HTML);
});

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'not_found' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`DEBO unified server running on port ${PORT}`);
});
