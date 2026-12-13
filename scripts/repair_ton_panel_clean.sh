#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts

LATEST_BACKUP=$(ls -t _backups/server.js.walletpanel_* 2>/dev/null | head -n 1 || true)
if [ -n "$LATEST_BACKUP" ]; then
  cp -p "$LATEST_BACKUP" server.js
fi

node - << 'NODE'
const fs = require("fs");
const p = "/data/data/com.termux/files/home/debo-fix/server.js";
let html = fs.readFileSync(p, "utf8");

html = html.replace(/<script id="debo-ton-wallet-panel">[\s\S]*?<\/script>/gi, "");

const cleanPanel = `<script id="debo-ton-wallet-panel">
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
</script>`;

if (html.includes("</body>")) {
  html = html.replace("</body>", cleanPanel + "\n</body>");
} else {
  html += "\n" + cleanPanel;
}

fs.writeFileSync(p, html, "utf8");
NODE

node --check server.js
pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2
ps aux | grep "[n]ode" || true
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/
