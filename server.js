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
      document.getElementById(btn.getAttribute("data-target")).classList.add("active");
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

<script id="debo-ton-wallet-panel">
(function () {
  if (window.__deboTonPanelMounted) return;
  window.__deboTonPanelMounted = true;

  var TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;

  function getUid() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function createPanel() {
    var existing = document.getElementById("debo-ton-box");
    if (existing) return existing;

    var box = document.createElement("div");
    box.id = "debo-ton-box";
    box.style.cssText = "margin:14px 12px 90px;padding:16px;border-radius:16px;background:#171510;border:1px solid rgba(212,175,55,0.38);color:#fff;font-family:inherit;direction:rtl;display:none;";

    var title = document.createElement("div");
    title.style.cssText = "font-weight:700;font-size:16px;color:#f5cf63;margin-bottom:6px;";
    title.textContent = "ربط محفظة TON الفعلية";

    var status = document.createElement("div");
    status.id = "debo-ton-status";
    status.style.cssText = "font-size:13px;color:#cfc7b0;margin-bottom:10px;";
    status.textContent = "الحالة: غير مربوطة";

    var input = document.createElement("input");
    input.id = "debo-ton-input";
    input.type = "text";
    input.placeholder = "أدخل عنوان TON (يبدأ بـ EQ أو UQ)";
    input.style.cssText = "width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #443c24;background:#0e0d0a;color:#fff;font-size:13px;margin-bottom:10px;";

    var row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;";

    var saveBtn = document.createElement("button");
    saveBtn.id = "debo-ton-save-btn";
    saveBtn.type = "button";
    saveBtn.textContent = "حفظ وربط TON";
    saveBtn.style.cssText = "flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;";

    var unlinkBtn = document.createElement("button");
    unlinkBtn.id = "debo-ton-unlink-btn";
    unlinkBtn.type = "button";
    unlinkBtn.textContent = "فصل";
    unlinkBtn.style.cssText = "padding:11px 14px;border:1px solid #554828;border-radius:10px;background:transparent;color:#f5cf63;font-weight:600;cursor:pointer;";

    var msg = document.createElement("div");
    msg.id = "debo-ton-msg";
    msg.style.cssText = "margin-top:8px;font-size:12px;color:#eab308;";

    row.appendChild(saveBtn);
    row.appendChild(unlinkBtn);
    box.appendChild(title);
    box.appendChild(status);
    box.appendChild(input);
    box.appendChild(row);
    box.appendChild(msg);
    document.body.appendChild(box);

    var saved = localStorage.getItem("debo_ton_addr") || "";
    if (saved) {
      input.value = saved;
      status.textContent = "الحالة: مربوطة (" + saved.slice(0, 6) + "..." + saved.slice(-6) + ")";
    }

    saveBtn.addEventListener("click", async function () {
      var addr = (input.value || "").trim();
      if (!TON_RE.test(addr)) {
        msg.textContent = "عنوان TON غير صالح. تأكد أن العنوان يبدأ بـ EQ أو UQ.";
        return;
      }
      msg.textContent = "جاري التحقق والربط...";
      try {
        var r = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: getUid(), walletAddress: addr, walletType: "TON" })
        });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok || !d.ok) {
          msg.textContent = d.message || "تعذر الربط مع السيرفر";
          return;
        }
        var finalAddr = d.walletAddress || addr;
        localStorage.setItem("debo_ton_addr", finalAddr);
        if (window.state) window.state.walletAddress = finalAddr;
        status.textContent = "الحالة: مربوطة (" + finalAddr.slice(0, 6) + "..." + finalAddr.slice(-6) + ")";
        msg.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (e) {
        msg.textContent = "خطأ في الاتصال بالسيرفر.";
      }
    });

    unlinkBtn.addEventListener("click", async function () {
      try {
        await fetch("/api/wallet/unlink", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: getUid() })
        });
      } catch (_) {}
      localStorage.removeItem("debo_ton_addr");
      if (window.state) window.state.walletAddress = "";
      input.value = "";
      status.textContent = "الحالة: غير مربوطة";
      msg.textContent = "تم فصل ربط المحفظة.";
    });

    return box;
  }

  document.addEventListener("click", function (e) {
    var target = e.target.closest("button, a, div, span");
    if (!target) return;
    var t = (target.textContent || "").trim();
    if (t === "المحفظة") {
      var box = createPanel();
      box.style.display = "block";
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (t === "التعدين" || t === "المهام" || t === "الأصدقاء" || t === "الإعدادات") {
      var box = document.getElementById("debo-ton-box");
      if (box) box.style.display = "none";
    }
  }, true);
})();
</script>
<script id="debo-wallet-no-bot-redirect">
(function () {
  if (window.__deboWalletNoBotRedirect) return;
  window.__deboWalletNoBotRedirect = true;

  var TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;

  // منع أي محاولة لفتح رابط t.me أو البوت عند الضغط على ربط المحفظة
  if (window.Telegram && window.Telegram.WebApp) {
    var origOpenLink = window.Telegram.WebApp.openLink;
    var origOpenTgLink = window.Telegram.WebApp.openTelegramLink;
    window.__deboBlockWalletExternal = false;

    window.Telegram.WebApp.openLink = function (url, opts) {
      if (window.__deboBlockWalletExternal && /t.me|Debo66bot/i.test(String(url || ""))) {
        return;
      }
      if (typeof origOpenLink === "function") return origOpenLink.call(this, url, opts);
    };

    window.Telegram.WebApp.openTelegramLink = function (url) {
      if (window.__deboBlockWalletExternal) {
        return;
      }
      if (typeof origOpenTgLink === "function") return origOpenTgLink.call(this, url);
    };
  }

  function getUid() {
    try {
      var u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function openTonModal() {
    var old = document.getElementById("debo-ton-modal");
    if (old) old.remove();

    var backdrop = document.createElement("div");
    backdrop.id = "debo-ton-modal";
    backdrop.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;";

    var card = document.createElement("div");
    card.style.cssText = "width:100%;max-width:420px;background:#171510;border:1px solid #eab308;border-radius:16px;padding:18px;color:#fff;box-sizing:border-box;";

    var h = document.createElement("div");
    h.textContent = "ربط محفظة TON الفعلية";
    h.style.cssText = "font-size:17px;font-weight:700;color:#facc15;margin-bottom:8px;";

    var sub = document.createElement("div");
    var saved = localStorage.getItem("debo_ton_addr") || "";
    sub.textContent = saved ? ("المربوط حالياً: " + saved) : "أدخل عنوان TON الصحيح لحفظه على حسابك فوراً";
    sub.style.cssText = "font-size:12px;color:#d6d3d1;margin-bottom:12px;word-break:break-all;";

    var inp = document.createElement("input");
    inp.type = "text";
    inp.value = saved;
    inp.placeholder = "EQ... أو UQ...";
    inp.style.cssText = "width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #524623;background:#0d0c09;color:#fff;font-size:13px;margin-bottom:12px;";

    var btns = document.createElement("div");
    btns.style.cssText = "display:flex;gap:8px;";

    var save = document.createElement("button");
    save.type = "button";
    save.textContent = "حفظ وربط TON";
    save.style.cssText = "flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;";

    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "إغلاق";
    close.style.cssText = "padding:11px 14px;border:1px solid #57534e;border-radius:10px;background:transparent;color:#e7e5e4;cursor:pointer;";

    var status = document.createElement("div");
    status.style.cssText = "margin-top:10px;font-size:12px;color:#facc15;";

    save.addEventListener("click", async function () {
      var addr = (inp.value || "").trim();
      if (!TON_RE.test(addr)) {
        status.textContent = "عنوان TON غير صالح. تأكد من إدخال عنوان يبدأ بـ EQ أو UQ.";
        return;
      }
      status.textContent = "جاري حفظ الربط...";
      try {
        var r = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: getUid(), walletAddress: addr, walletType: "TON" })
        });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok || !d.ok) {
          status.textContent = d.message || "فشل الحفظ من السيرفر";
          return;
        }
        var finalAddr = d.walletAddress || addr;
        localStorage.setItem("debo_ton_addr", finalAddr);
        if (window.state) window.state.walletAddress = finalAddr;
        sub.textContent = "المربوط حالياً: " + finalAddr;
        status.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (err) {
        status.textContent = "تعذر الاتصال بالسيرفر.";
      }
    });

    close.addEventListener("click", function () {
      backdrop.remove();
    });

    btns.appendChild(save);
    btns.appendChild(close);
    card.appendChild(h);
    card.appendChild(sub);
    card.appendChild(inp);
    card.appendChild(btns);
    card.appendChild(status);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest("button, a, [role='button'], div");
    if (!el) return;
    var txt = (el.textContent || "").trim();
    if (/ربطs*محفظة|محفظةs*تيليجرام|Connects*Wallet|TONs*Wallet/i.test(txt)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      window.__deboBlockWalletExternal = true;
      setTimeout(function () { window.__deboBlockWalletExternal = false; }, 1500);
      openTonModal();
    }
  }, true);
})();
</script>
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
