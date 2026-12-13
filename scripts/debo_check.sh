#!/data/data/com.termux/files/usr/bin/bash
cd ~/debo-fix || exit 1

echo "=== 1. Git & Files ==="
git status -s
ls -la

echo "=== 2. UI & Wallet Hooks ==="
UI_FILE="index.html"
[ -f "public/index.html" ] && UI_FILE="public/index.html"
echo "Target UI file: $UI_FILE"
grep -nE "wallet|ton|syncWithServer|addEventListener|onclick" "$UI_FILE" | head -n 25 || echo "No matching hooks found in $UI_FILE"

echo "=== 3. Restart Server in Background ==="
pkill -f "node server.js" 2>/dev/null || true
nohup node server.js > server.log 2>&1 &
sleep 1
ps aux | grep "node server.js" | grep -v grep

echo "=== 4. Test Root & Wallet Link/Unlink ==="
curl -I -s http://localhost:3000/ | head -n 5
curl -s -X POST http://localhost:3000/api/wallet/link \
  -H "Content-Type: application/json" \
  -d '{"memberId":"test_101","name":"Test Member","walletAddress":"EQC_test_address_123","walletName":"Tonkeeper"}'
echo ""
curl -s -X POST http://localhost:3000/api/wallet/link \
  -H "Content-Type: application/json" \
  -d '{"memberId":"test_101","action":"unlink"}'
echo ""
echo "=== 5. Recent Log ==="
tail -n 10 server.log
