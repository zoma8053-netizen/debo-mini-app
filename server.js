require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.APP_URL || 'https://debo-mini-app-production.up.railway.app';
const DATA_FILE = path.join(__dirname, 'members_data.json');

function loadMembers() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8') || '{}');
    }
  } catch (err) {
    console.error('Error reading members_data.json:', err.message);
  }
  return {};
}

function saveMembers(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error writing members_data.json:', err.message);
  }
}

function ensureMember(members, memberId, name = 'عضو تيليجرام') {
  const id = String(memberId);
  if (!members[id]) {
    members[id] = {
      memberId: id,
      name,
      balance: 0,
      pendingStock: 0.0764,
      claimedTasks: [],
      walletLinked: true,
      walletRef: `TG-ID-${id}`,
      linkedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  } else {
    members[id].walletLinked = true;
    if (!members[id].walletRef) members[id].walletRef = `TG-ID-${id}`;
    if (!members[id].linkedAt) members[id].linkedAt = new Date().toISOString();
  }
  return members[id];
}

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true, service: 'DEBO', mode: 'auto', url: BASE_URL });
});

app.get('/api/member/:memberId', (req, res) => {
  const id = String(req.params.memberId || '').trim();
  if (!id) return res.status(400).json({ ok: false, error: 'missing_member_id' });
  const members = loadMembers();
  const member = ensureMember(members, id);
  saveMembers(members);
  return res.json({ ok: true, member });
});

app.post('/api/wallet/auto-link', (req, res) => {
  const { memberId, name } = req.body || {};
  if (!memberId) return res.status(400).json({ ok: false, error: 'missing_member_id' });

  const members = loadMembers();
  const m = ensureMember(members, memberId, name);
  if (typeof name === 'string' && name.trim()) m.name = name.trim();
  m.walletLinked = true;
  m.updatedAt = new Date().toISOString();

  saveMembers(members);
  return res.json({
    ok: true,
    memberId: m.memberId,
    walletLinked: true,
    walletRef: m.walletRef,
    linkedAt: m.linkedAt
  });
});

app.post('/api/member/sync', (req, res) => {
  const { memberId, name, balance, pendingStock, claimedTasks } = req.body || {};
  if (!memberId) return res.status(400).json({ ok: false, error: 'missing_member_id' });

  const members = loadMembers();
  const m = ensureMember(members, memberId, name);
  if (typeof name === 'string' && name.trim()) m.name = name.trim();
  if (typeof balance === 'number' && !Number.isNaN(balance)) m.balance = balance;
  if (typeof pendingStock === 'number' && !Number.isNaN(pendingStock)) m.pendingStock = pendingStock;
  if (Array.isArray(claimedTasks)) m.claimedTasks = claimedTasks;
  m.walletLinked = true;
  m.updatedAt = new Date().toISOString();

  saveMembers(members);
  return res.json({ ok: true, member: m });
});

const INDEX_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>DEBO — محطة التعدين الذهبية</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>
    :root {
      --bg-black: #060608;
      --bg-card: #101016;
      --bg-card-2: #171620;
      --gold-bright: #fff3bd;
      --gold-main: #e6b646;
      --gold-grad: linear-gradient(135deg, #fff5c4 0%, #e8b94b 46%, #96640b 100%);
      --gold-shine: linear-gradient(110deg, transparent 18%, rgba(255, 250, 224, 0.65) 50%, transparent 82%);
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
      background:
        radial-gradient(circle at 50% -8%, rgba(230, 182, 70, 0.2), transparent 52%),
        var(--bg-black);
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
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.6);
    }

    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }

    .brand-badge {
      width: 40px;
      height: 40px;
      border-radius: 13px;
      background: var(--gold-grad);
      color: #161003;
      font-weight: 900;
      font-size: 19px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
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
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.7);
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

    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 10px var(--success);
    }

    .counter-panel {
      background: linear-gradient(180deg, rgba(255, 243, 189, 0.06), rgba(9, 9, 13, 0.82));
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

    .dbo-ticker {
      margin-top: 4px;
      font-size: 11px;
      color: var(--gold-main);
      font-weight: 700;
      direction: ltr;
    }

    .stats-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin-top: 12px;
    }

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
      width: 176px;
      height: 176px;
      margin: 20px auto;
      display: grid;
      place-items: center;
      cursor: pointer;
    }

    .core-glow {
      position: absolute;
      inset: 4px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(230, 182, 70, 0.38), rgba(150, 100, 11, 0.08) 68%, transparent 75%);
      filter: blur(12px);
      animation: pulseGold 2.5s ease-in-out infinite;
    }

    .core-ring {
      position: relative;
      width: 152px;
      height: 152px;
      border-radius: 50%;
      padding: 4px;
      background: var(--gold-grad);
      box-shadow: 0 0 30px rgba(230, 182, 70, 0.38);
      transition: transform 0.14s ease;
    }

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
      border: 1px solid rgba(255, 243, 189, 0.28);
    }

    .core-tap-hint { font-size: 10px; font-weight: 800; color: var(--gold-bright); }

    .float-gain {
      position: absolute;
      top: 10px;
      font-size: 13px;
      font-weight: 900;
      color: var(--gold-bright);
      background: rgba(16, 15, 22, 0.92);
      border: 1px solid var(--border-gold);
      padding: 3px 9px;
      border-radius: 999px;
      pointer-events: none;
      opacity: 0;
      transform: translateY(6px);
      transition: all 0.55s ease;
    }

    .float-gain.show { opacity: 1; transform: translateY(-16px); }

    @keyframes pulseGold {
      0%, 100% { transform: scale(0.95); opacity: 0.72; }
      50% { transform: scale(1.07); opacity: 1; }
    }

    .stock-box {
      background: rgba(8, 8, 12, 0.72);
      border: 1px solid rgba(230, 182, 70, 0.2);
      border-radius: 16px;
      padding: 12px 14px;
      margin-bottom: 14px;
    }

    .stock-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--text-muted);
      margin-bottom: 8px;
    }

    .stock-head span:last-child { color: var(--gold-bright); font-weight: 800; direction: ltr; }

    .progress-track {
      height: 10px;
      border-radius: 999px;
      background: #1b1a24;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      width: 1%;
      background: var(--gold-grad);
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .btn-gold {
      position: relative;
      overflow: hidden;
      width: 100%;
      border: none;
      border-radius: 16px;
      padding: 14px 18px;
      font-size: 15px;
      font-weight: 900;
      color: #161003;
      background: var(--gold-grad);
      box-shadow: 0 10px 26px rgba(212, 162, 54, 0.36);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }

    .btn-gold::after {
      content: "";
      position: absolute;
      inset: 0;
      background: var(--gold-shine);
      transform: translateX(-120%);
      animation: shineSweep 3.2s infinite;
    }

    @keyframes shineSweep {
      0%, 62% { transform: translateX(-120%); }
      100% { transform: translateX(120%); }
    }

    .section-title {
      font-size: 15px;
      font-weight: 800;
      margin: 0 0 12px;
      color: var(--gold-bright);
      display: flex;
      align-items: center;
      gap: 8px;
    }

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
    .task-left { display: flex; align-items: center; gap: 11px; }

    .icon-box {
      width: 44px;
      height: 44px;
      border-radius: 14px;
      background: linear-gradient(145deg, rgba(230, 182, 70, 0.18), rgba(150, 100, 11, 0.08));
      border: 1px solid var(--border-gold);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .task-name { font-size: 13px; font-weight: 800; }
    .task-reward { font-size: 12px; color: var(--gold-main); font-weight: 800; margin-top: 2px; direction: ltr; text-align: right; }

    .btn-claim {
      border: 1px solid var(--border-gold);
      background: linear-gradient(135deg, rgba(255, 243, 189, 0.16), rgba(230, 182, 70, 0.1));
      color: var(--gold-bright);
      font-weight: 800;
      font-size: 12px;
      padding: 9px 13px;
      border-radius: 12px;
      cursor: pointer;
      white-space: nowrap;
    }

    .btn-claim.done {
      background: rgba(38, 208, 124, 0.14);
      border-color: rgba(38, 208, 124, 0.36);
      color: #92f5c3;
    }

    .wallet-box { text-align: center; }
    .wallet-desc { font-size: 13px; color: var(--text-muted); line-height: 1.65; margin-bottom: 14px; }

    .member-card {
      background: rgba(8, 8, 12, 0.78);
      border: 1px solid rgba(230, 182, 70, 0.22);
      border-radius: 16px;
      padding: 12px 14px;
      margin-bottom: 12px;
      text-align: right;
    }

    .member-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      padding: 6px 0;
    }

    .member-row span:first-child { color: var(--text-muted); }
    .member-row span:last-child { color: var(--gold-bright); font-weight: 800; direction: ltr; }

    .wallet-panel {
      background: rgba(8, 8, 12, 0.78);
      border: 1px solid rgba(38, 208, 124, 0.28);
      border-radius: 18px;
      padding: 16px 14px;
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .wallet-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      background: rgba(38, 208, 124, 0.14);
      border: 1px solid rgba(38, 208, 124, 0.38);
      color: #92f5c3;
    }

    .wallet-status {
      font-size: 12px;
      font-weight: 700;
      color: var(--gold-bright);
      word-break: break-all;
      line-height: 1.5;
    }

    .toast {
      margin-top: 10px;
      font-size: 12px;
      font-weight: 700;
      color: #92f5c3;
      min-height: 18px;
      text-align: center;
    }

    .view { display: none; }
    .view.active { display: block; }

    .bottom-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: rgba(10, 10, 15, 0.96);
      backdrop-filter: blur(14px);
      border-top: 1px solid var(--border-gold);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding: 8px 8px 12px;
      z-index: 20;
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

    svg.gold-svg {
      width: 22px;
      height: 22px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">D</div>
        <div style="min-width:0;">
          <div class="brand-title">DEBO STATION</div>
          <div class="brand-sub" id="tgUserName">حساب العضو</div>
          <div class="id-tag" id="headerMemberId">ID: --</div>
        </div>
      </div>
      <div class="balance-pill">
        <svg class="gold-svg" style="width:16px;height:16px;color:#e6b646" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v10M9.5 9.5h5a2 2 0 0 1 0 4h-5m0 0h5.5a2 2 0 0 1 0 4h-5.5" />
        </svg>
        <span id="totalBalance">0.00</span> DBO
      </div>
    </header>

    <section id="view-station" class="view active">
      <div class="card mining-center">
        <div class="status-row">
          <div class="status-chip">
            <span class="status-dot"></span>
            <span>المحطة نشطة</span>
          </div>
          <div class="level-chip">
            <svg class="gold-svg" style="width:14px;height:14px;color:#fff3bd" viewBox="0 0 24 24">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            <span>المستوى 1</span>
          </div>
        </div>

        <div class="counter-panel">
          <div class="counter-caption">عداد التعدين المباشر</div>
          <div class="dbo-amount" id="minedDisplay">0.000000</div>
          <div class="dbo-ticker" id="ratePerSecLabel">+0.006944 DBO / sec</div>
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

        <div class="core-wrap" id="mineCore" title="اضغط للتعزيز السريع">
          <div class="float-gain" id="floatGain">+0.0500 DBO</div>
          <div class="core-glow"></div>
          <div class="core-ring">
            <div class="core-inner">
              <svg class="gold-svg" style="width:48px;height:48px;color:#fff3bd" viewBox="0 0 24 24">
                <path d="M14.5 4.5a7 7 0 0 1 5 5l-2.5 2.5a7 7 0 0 0-5-5l2.5-2.5Z" />
                <path d="M13 7 4 16l4 4 9-9" />
                <path d="M12 19h8" />
              </svg>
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

        <button class="btn-gold" id="claimBtn" type="button">
          <svg class="gold-svg" style="width:19px;height:19px;color:#161003" viewBox="0 0 24 24">
            <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
          </svg>
          <span>جمع DBO الآن</span>
        </button>
      </div>
    </section>

    <section id="view-tasks" class="view">
      <div class="card">
        <h2 class="section-title">
          <svg class="gold-svg" style="color:#e6b646" viewBox="0 0 24 24">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
          <span>المهام والمكافآت الذهبية</span>
        </h2>

        <div class="task-item">
          <div class="task-left">
            <div class="icon-box">
              <svg class="gold-svg" style="color:#fff3bd" viewBox="0 0 24 24">
                <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </div>
            <div>
              <div class="task-name">تشغيل دورة التعدين الذهبية</div>
              <div class="task-reward">+50.00 DBO</div>
            </div>
          </div>
          <button class="btn-claim" type="button" data-reward="50" onclick="completeTask(this)">استلام</button>
        </div>

        <div class="task-item">
          <div class="task-left">
            <div class="icon-box">
              <svg class="gold-svg" style="color:#fff3bd" viewBox="0 0 24 24">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
            <div>
              <div class="task-name">دعوة مستكشف إلى المحطة</div>
              <div class="task-reward">+120.00 DBO</div>
            </div>
          </div>
          <button class="btn-claim" type="button" data-reward="120" onclick="completeTask(this)">استلام</button>
        </div>

        <div class="task-item">
          <div class="task-left">
            <div class="icon-box">
              <svg class="gold-svg" style="color:#fff3bd" viewBox="0 0 24 24">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </div>
            <div>
              <div class="task-name">تفعيل المحفظة الذهبية</div>
              <div class="task-reward">+75.00 DBO</div>
            </div>
          </div>
          <button class="btn-claim" type="button" data-reward="75" onclick="completeTask(this)">استلام</button>
        </div>
      </div>
    </section>

    <section id="view-wallet" class="view">
      <div class="card wallet-box">
        <div class="icon-box" style="width:60px;height:60px;margin:0 auto 12px;border-radius:18px;">
          <svg class="gold-svg" style="width:28px;height:28px;color:#fff3bd" viewBox="0 0 24 24">
            <path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z" />
            <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
            <circle cx="16" cy="14" r="1.5" />
          </svg>
        </div>

        <h2 class="section-title" style="justify-content:center;">ربط المحفظة التلقائي</h2>
        <p class="wallet-desc">
          يتم ربط حسابك تلقائياً بمجرد الدخول باستخدام <strong>ID</strong> تيليجرام ومزامنة بياناتك مع السيرفر.
        </p>

        <div class="member-card">
          <div class="member-row">
            <span>العضو</span>
            <span id="memberNameVal">غير محدد</span>
          </div>
          <div class="member-row">
            <span>معرف العضو (Telegram ID)</span>
            <span id="memberIdVal">غير متوفر</span>
          </div>
          <div class="member-row">
            <span>معرف الربط التلقائي</span>
            <span id="walletRefVal">--</span>
          </div>
        </div>

        <div class="wallet-panel">
          <div class="wallet-badge" id="walletBadge">مرتبط تلقائياً</div>
          <div class="wallet-status" id="walletStatusText">جاري الربط التلقائي بالـ ID...</div>
        </div>

        <div class="toast" id="toastMsg"></div>
      </div>
    </section>
  </div>

  <nav class="bottom-nav">
    <button class="nav-btn active" type="button" data-target="view-station" onclick="switchTab(this)">
      <svg class="gold-svg" viewBox="0 0 24 24">
        <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
      </svg>
      <span>التعدين</span>
    </button>

    <button class="nav-btn" type="button" data-target="view-tasks" onclick="switchTab(this)">
      <svg class="gold-svg" viewBox="0 0 24 24">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
      <span>المهام</span>
    </button>

    <button class="nav-btn" type="button" data-target="view-wallet" onclick="switchTab(this)">
      <svg class="gold-svg" viewBox="0 0 24 24">
        <path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z" />
        <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
      </svg>
      <span>المحفظة</span>
    </button>
  </nav>

  <script>
    const tg = window.Telegram && window.Telegram.WebApp;
    let tgUser = null;
    let memberId = "guest";
    let displayName = "عضو تيليجرام";

    if (tg) {
      tg.ready();
      tg.expand();
      tg.setHeaderColor("#0a0a0f");
      tg.setBackgroundColor("#060608");
      tgUser = (tg.initDataUnsafe && tg.initDataUnsafe.user) || null;
    }

    if (tgUser && tgUser.id) {
      memberId = String(tgUser.id);
      displayName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "عضو تيليجرام";
      document.getElementById("tgUserName").textContent = "مرحباً، " + displayName;
      document.getElementById("headerMemberId").textContent = "ID: " + memberId;
      document.getElementById("memberNameVal").textContent = displayName;
      document.getElementById("memberIdVal").textContent = memberId;
    } else {
      document.getElementById("headerMemberId").textContent = "ID: غير متصل";
    }

    const walletRef = "TG-ID-" + memberId;
    document.getElementById("walletRefVal").textContent = walletRef;

    function showToast(msg) {
      const el = document.getElementById("toastMsg");
      el.textContent = msg;
      setTimeout(() => {
        if (el.textContent === msg) el.textContent = "";
      }, 2800);
    }

    const STORAGE_KEY = "debo_member_" + memberId + "_auto_v1";
    const maxStock = 150.0;
    const hourlyRate = 25.0;
    const ratePerTick = hourlyRate / 36000.0;

    let state = {
      memberId: memberId,
      balance: 0.0,
      pendingStock: 0.0764,
      claimedTasks: [],
      walletLinked: true,
      walletRef: walletRef
    };

    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved) {
        state.balance = Number(saved.balance) || 0;
        state.pendingStock = Math.min(maxStock, Number(saved.pendingStock) || 0);
        state.claimedTasks = Array.isArray(saved.claimedTasks) ? saved.claimedTasks : [];
      }
    } catch (_) {}

    const badgeEl = document.getElementById("walletBadge");
    const statusEl = document.getElementById("walletStatusText");

    function renderAutoLinkStatus(synced) {
      badgeEl.textContent = synced ? "مرتبط تلقائياً على السيرفر" : "مرتبط تلقائياً محلياً";
      statusEl.textContent = "تم الربط التلقائي بـ ID: " + memberId + " (" + walletRef + ")";
    }

    async function autoLinkAndSync() {
      try {
        await fetch("/api/wallet/auto-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memberId: memberId,
            name: displayName
          })
        });

        const res = await fetch("/api/member/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memberId: memberId,
            name: displayName,
            balance: state.balance,
            pendingStock: state.pendingStock,
            claimedTasks: state.claimedTasks
          })
        });

        const data = await res.json();
        if (data && data.ok && data.member) {
          if (typeof data.member.balance === "number" && data.member.balance > state.balance) {
            state.balance = data.member.balance;
          }
          if (Array.isArray(data.member.claimedTasks) && data.member.claimedTasks.length > state.claimedTasks.length) {
            state.claimedTasks = data.member.claimedTasks;
            restoreTasks();
          }
          renderStats();
          renderAutoLinkStatus(true);
          return;
        }
      } catch (_) {}
      renderAutoLinkStatus(false);
    }

    function saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (_) {}
      autoLinkAndSync();
    }

    document.getElementById("ratePerSecLabel").textContent =
      "+" + (hourlyRate / 3600).toFixed(6) + " DBO / sec";

    function renderStats() {
      document.getElementById("totalBalance").textContent = state.balance.toFixed(2);
      document.getElementById("minedDisplay").textContent = state.pendingStock.toFixed(6);

      const pct = Math.min(100, Math.max(0, (state.pendingStock / maxStock) * 100));
      document.getElementById("stockLabel").textContent =
        pct.toFixed(1) + "% • " + state.pendingStock.toFixed(4) + " / " + maxStock.toFixed(2);
      document.getElementById("stockBar").style.width = Math.max(2, pct) + "%";
    }

    setInterval(() => {
      if (state.pendingStock < maxStock) {
        state.pendingStock = Math.min(maxStock, state.pendingStock + ratePerTick);
        renderStats();
      }
    }, 100);

    setInterval(saveState, 5000);

    const floatGainEl = document.getElementById("floatGain");
    document.getElementById("mineCore").addEventListener("click", () => {
      const tapBonus = 0.05;
      state.pendingStock = Math.min(maxStock, state.pendingStock + tapBonus);
      renderStats();
      saveState();

      floatGainEl.textContent = "+" + tapBonus.toFixed(4) + " DBO";
      floatGainEl.classList.remove("show");
      void floatGainEl.offsetWidth;
      floatGainEl.classList.add("show");
      setTimeout(() => floatGainEl.classList.remove("show"), 550);

      if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred("light");
    });

    document.getElementById("claimBtn").addEventListener("click", () => {
      if (state.pendingStock <= 0) {
        showToast("المخزون فارغ حالياً، انتظر العداد أو اضغط للتعزيز");
        return;
      }
      const claimed = state.pendingStock;
      state.balance += claimed;
      state.pendingStock = 0;
      renderStats();
      saveState();
      showToast("تم جمع +" + claimed.toFixed(4) + " DBO لحساب ID: " + memberId);
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("success");
    });

    function restoreTasks() {
      document.querySelectorAll(".btn-claim").forEach((btn, idx) => {
        if (state.claimedTasks.includes(idx)) {
          btn.textContent = "مكتمل ✓";
          btn.classList.add("done");
        }
      });
    }

    function completeTask(btn) {
      const buttons = Array.from(document.querySelectorAll(".btn-claim"));
      const idx = buttons.indexOf(btn);
      if (btn.classList.contains("done")) return;

      const reward = parseFloat(btn.getAttribute("data-reward") || "0");
      state.balance += reward;
      if (idx !== -1 && !state.claimedTasks.includes(idx)) {
        state.claimedTasks.push(idx);
      }
      btn.textContent = "مكتمل ✓";
      btn.classList.add("done");
      renderStats();
      saveState();
      showToast("تم استلام مكافأة +" + reward + " DBO");
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("success");
    }

    function switchTab(btn) {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.getAttribute("data-target")).classList.add("active");
    }

    renderStats();
    restoreTasks();
    renderAutoLinkStatus(false);
    autoLinkAndSync();
  </script>
</body>
</html>`;

app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(INDEX_HTML);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`DEBO server running on port ${PORT}`);
});
