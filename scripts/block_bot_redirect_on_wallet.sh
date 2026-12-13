#!/data/data/com.termux/files/usr/bin/bash
set -e
cd ~/debo-fix
mkdir -p _backups logs scripts
cp -p server.js "_backups/server.js.nobotredir_$(date +%Y%m%d_%H%M%S)"

node - << 'NODE'
const fs = require("fs");
const p = "/data/data/com.termux/files/home/debo-fix/server.js";
let html = fs.readFileSync(p, "utf8");

html = html.replace(/<script id="debo-wallet-no-bot-redirect">[\s\S]*?<\/script>/gi, "");

const fixScript = `<script id="debo-wallet-no-bot-redirect">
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
      if (window.__deboBlockWalletExternal && /t\.me|Debo66bot/i.test(String(url || ""))) {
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
    if (/ربط\s*محفظة|محفظة\s*تيليجرام|Connect\s*Wallet|TON\s*Wallet/i.test(txt)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      window.__deboBlockWalletExternal = true;
      setTimeout(function () { window.__deboBlockWalletExternal = false; }, 1500);
      openTonModal();
    }
  }, true);
})();
</script>`;

if (html.includes("</body>")) {
  html = html.replace("</body>", fixScript + "\n</body>");
} else {
  html += "\n" + fixScript;
}

fs.writeFileSync(p, html, "utf8");
NODE

node --check server.js
pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
sleep 1
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "Local HTTP: %{http_code}\n" http://localhost:3000/
