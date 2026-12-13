#!/data/data/com.termux/files/usr/bin/bash
cd ~/debo-fix
mkdir -p logs

echo "=== Last 25 lines of logs/server.log ==="
if [ -f logs/server.log ]; then
  tail -n 25 logs/server.log
else
  echo "No server.log yet."
fi

echo "=== Killing old node processes for server.js ==="
pkill -f "node /data/data/com.termux/files/home/debo-fix/server.js" 2>/dev/null || true
pkill -f "node server.js" 2>/dev/null || true
sleep 1

echo "=== Starting server.js ==="
nohup node ~/debo-fix/server.js > ~/debo-fix/logs/server.log 2>&1 &
sleep 2

echo "=== Process & HTTP check ==="
ps aux | grep "[n]ode" || echo "No node process running!"
curl -s -o /dev/null -w "Local HTTP code: %{http_code}\n" http://localhost:3000/ || true

echo "=== New server.log output ==="
tail -n 15 logs/server.log || true
