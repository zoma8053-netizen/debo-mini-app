#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts
cp -p server.js "_backups/server.js.walletpanel_$(date +%Y%m%d_%H%M%S)"

node - << 'NODE'
const fs = require("fs");
const p = "/data/data/com.termux/files/home/debo-fix/server.js";
let html = fs.readFileSync(p, "utf8");

const panelScript = `
<script id="debo-ton-wallet-panel">
(function () {
  if (window.__deboTonPanelMounted) return;
  window.__deboTonPanelMounted = true;

  const TON_RE = /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^-?[0-9]+:[0-9a-fA-F]{64}$/;

  function getUid() {
    try {
      const u = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (u && u.id) return String(u.id);
    } catch (_) {}
    return String((window.state && window.state.userId) || localStorage.getItem("debo_user_id") || "1001");
  }

  function createPanel() {
    if (document.getElementById("debo-ton-box")) return document.getElementById("debo-ton-box");
    const box = document.createElement("div");
    box.id = "debo-ton-box";
    box.style.cssText = "margin:14px 12px 90px;padding:16px;border-radius:16px;background:#171510;border:1px solid rgba(212,175,55,0.38);color:#fff;font-family:inherit;direction:rtl;display:none;";
    box.innerHTML = \`
      <div style="font-weight:700;font-size:16px;color:#f5cf63;margin-bottom:6px;">ربط محفظة TON الفعلية</div>
      <div id="debo-ton-status" style="font-size:13px;color:#cfc7b0;margin-bottom:10px;">الحالة: غير مربوطة</div>
      <input id="debo-ton-input" type="text" placeholder="أدخل عنوان TON (يبدأ بـ EQ أو UQ)" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #443c24;background:#0e0d0a;color:#fff;font-size:13px;margin-bottom:10px;" />
      <div style="display:flex;gap:8px;">
        <button id="debo-ton-save-btn" type="button" style="flex:1;padding:11px;border:none;border-radius:10px;background:#eab308;color:#111;font-weight:700;cursor:pointer;">حفظ وربط TON</button>
        <button id="debo-ton-unlink-btn" type="button" style="padding:11px 14px;border:1px solid #554828;border-radius:10px;background:transparent;color:#f5cf63;font-weight:600;cursor:pointer;">فصل</button>
      </div>
      <div id="debo-ton-msg" style="margin-top:8px;font-size:12px;color:#eab308;"></div>
    \`;
    document.body.appendChild(box);

    const saved = localStorage.getItem("debo_ton_addr") || "";
    if (saved) {
      document.getElementById("debo-ton-input").value = saved;
      document.getElementById("debo-ton-status").textContent = "الحالة: مربوطة (" + saved.slice(0, 6) + "..." + saved.slice(-6) + ")";
    }

    document.getElementById("debo-ton-save-btn").addEventListener("click", async function () {
      const addr = (document.getElementById("debo-ton-input").value || "").trim();
      const msgEl = document.getElementById("debo-ton-msg");
      if (!TON_RE.test(addr)) {
        msgEl.textContent = "عنوان TON غير صالح. تأكد أن العنوان صحيح ويبدأ بـ EQ أو UQ.";
        return;
      }
      msgEl.textContent = "جاري التحقق والربط...";
      try {
        const r = await fetch("/api/wallet/link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: getUid(), walletAddress: addr, walletType: "TON" })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) {
          msgEl.textContent = d.message || "تعذر الربط مع السيرفر";
          return;
        }
        localStorage.setItem("debo_ton_addr", d.walletAddress || addr);
        if (window.state) window.state.walletAddress = d.walletAddress || addr;
        document.getElementById("debo-ton-status").textContent = "الحالة: مربوطة (" + addr.slice(0, 6) + "..." + addr.slice(-6) + ")";
        msgEl.textContent = "تم ربط محفظة TON وحفظها بنجاح.";
      } catch (e) {
        msgEl.textContent = "خطأ في الاتصال بالسيرفر.";
      }
    });

    document.getElementById("debo-ton-unlink-btn").addEventListener("click", async function () {
      const msgEl = document.getElementById("debo-ton-msg");
      try {
        await fetch("/api/wallet/unlink", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: getUid() })
        });
      } catch (_) {}
      localStorage.removeItem("debo_ton_addr");
      if (window.state) window.state.walletAddress = "";
      document.getElementById("debo-ton-input").value = "";
      document.getElementById("debo-ton-status").textContent = "الحالة: غير مربوطة";
      msgEl.textContent = "تم فصل ربط المحفظة.";
    });

    return box;
  }

  document.addEventListener("click", function (e) {
    const target = e.target.closest("button, a, div, span");
    if (!target) return;
    const t = (target.textContent || "").trim();
    if (t === "المحفظة") {
      const box = createPanel();
      box.style.display = "block";
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (t === "التعدين" || t === "المهام" || t === "الأصدقاء" || t === "الإعدادات") {
      const box = document.getElementById("debo-ton-box");
      if (box) box.style.display = "none";
    }
  }, true);
})();
</script>
`;

if (!html.includes('id="debo-ton-wallet-panel"')) {
  if (html.includes("</body>")) {
    html = html.replace("</body>", panelScript + "\n</body>");
  } else {
    html += "\n" + panelScript;
  }
}

fs.writeFileSync(p, html, "utf8");
console.log("TON wallet panel attached to server.js");
NODE

pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/
