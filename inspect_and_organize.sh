#!/data/data/com.termux/files/usr/bin/bash
set -u
PROJECT_DIR="$HOME/debo-fix"
cd "$PROJECT_DIR" || { echo "Error: $PROJECT_DIR not found"; exit 1; }

BACKUP_DIR="$PROJECT_DIR/_backups/$(date +%Y%m%d_%H%M%S)"
SCRIPTS_DIR="$PROJECT_DIR/scripts"
LOGS_DIR="$PROJECT_DIR/logs"
mkdir -p "$BACKUP_DIR" "$SCRIPTS_DIR" "$LOGS_DIR"

echo "=========================================="
echo "1. BACKUP & SAFE FILE ORGANIZATION"
echo "=========================================="
[ -f "server.js" ] && cp -p "server.js" "$BACKUP_DIR/server.js.bak"
[ -f "members_data.json" ] && cp -p "members_data.json" "$BACKUP_DIR/members_data.json.bak"
echo "Backup saved to: $BACKUP_DIR"

# Move helper *.sh scripts (except this one) into scripts/ while keeping a symlink in root if needed
for sh_file in "$PROJECT_DIR"/*.sh; do
  [ -e "$sh_file" ] || continue
  base_name="$(basename "$sh_file")"
  if [ "$base_name" != "inspect_and_organize.sh" ]; then
    mv "$sh_file" "$SCRIPTS_DIR/$base_name"
    echo "Moved script: $base_name -> scripts/$base_name"
  fi
done

# Move *.log files into logs/
for log_file in "$PROJECT_DIR"/*.log; do
  [ -e "$log_file" ] || continue
  base_name="$(basename "$log_file")"
  mv "$log_file" "$LOGS_DIR/$base_name"
  echo "Moved log: $base_name -> logs/$base_name"
done

echo ""
echo "=========================================="
echo "2. PROJECT STRUCTURE OVERVIEW"
echo "=========================================="
ls -la "$PROJECT_DIR"
echo "--- app/ files ---"
find "$PROJECT_DIR/app" -maxdepth 2 -not -path '*/__pycache__*' 2>/dev/null || true

echo ""
echo "=========================================="
echo "3. UI BUTTONS, IDS & JS SYNTAX CHECK"
echo "=========================================="
if [ -f "server.js" ]; then
  echo "--- Tab & Action Buttons in server.js ---"
  grep -nE 'id="(connectTgWalletBtn|disconnectWalletBtn|mineCore|claimBtn|view-station|view-tasks|view-wallet)"|data-target="view-|switchTab\(' server.js || true

  echo "--- Event Listeners & Wallet/Sync Hooks ---"
  grep -nE "addEventListener|onclick|TonConnectUI|Telegram\.WebApp|syncWithServer|walletLink|unlink" server.js | head -n 35 || true

  echo "--- Check Every getElementById Has Matching id= in HTML ---"
  node -e '
    const fs = require("fs");
    const code = fs.readFileSync("server.js", "utf8");
    const htmlIds = new Set([...code.matchAll(/\bid=["'\'']([^"'\'']+)["'\'']/g)].map(m => m[1]));
    const domIds = [...new Set([...code.matchAll(/getElementById\(\s*["'\'']([^"'\'']+)["'\'']\s*\)/g)].map(m => m[1]))];
    const missing = domIds.filter(id => !htmlIds.has(id));
    console.log("Total getElementById calls:", domIds.length);
    console.log("Missing IDs in HTML:", missing.length ? missing : "None");
  ' || true

  echo "--- Inline <script> Syntax Check ---"
  node -e '
    const fs = require("fs");
    const code = fs.readFileSync("server.js", "utf8");
    const scripts = [...code.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
    if (!scripts.length) {
      console.log("No inline <script> blocks matched.");
    } else {
      scripts.forEach((sc, idx) => {
        try {
          new Function(sc);
          console.log("Inline script #" + (idx + 1) + ": Syntax OK (length " + sc.length + ")");
        } catch (err) {
          console.log("Inline script #" + (idx + 1) + ": SYNTAX ERROR -> " + err.message);
        }
      });
    }
  ' || true
fi

echo ""
echo "=========================================="
echo "4. SERVER PROCESS & API HEALTH CHECK"
echo "=========================================="
pkill -f "node server.js" 2>/dev/null || true
sleep 1
nohup node "$PROJECT_DIR/server.js" > "$LOGS_DIR/server.log" 2>&1 &
sleep 1
pgrep -af "node server.js" || echo "Server process not running"

curl -I -s http://localhost:3000/ | head -n 5 || true
echo ""
curl -s -X POST http://localhost:3000/api/wallet/link \
  -H "Content-Type: application/json" \
  -d '{"memberId":"test_101","name":"Test Member","walletAddress":"EQC_test_address_123","walletName":"Tonkeeper"}'
echo ""
curl -s -X POST http://localhost:3000/api/wallet/link \
  -H "Content-Type: application/json" \
  -d '{"memberId":"test_101","action":"unlink"}'
echo ""
echo "Last 8 lines of logs/server.log:"
tail -n 8 "$LOGS_DIR/server.log" 2>/dev/null || true

echo ""
echo "=========================================="
echo "5. GIT STATUS"
echo "=========================================="
git status -s || true
