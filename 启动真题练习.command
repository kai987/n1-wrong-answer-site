#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=4173
url="http://127.0.0.1:$PORT/practice.html"
if curl -fsS --max-time 1 "$url" 2>/dev/null | grep -q 'js/practice/app.js'; then
  open "$url"
  exit 0
fi
node scripts/serve.mjs &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for n in {1..50}; do
  kill -0 "$server" 2>/dev/null || exit 1
  if curl -fsS --max-time 1 "$url" 2>/dev/null | grep -q 'js/practice/app.js'; then
    open "$url"
    echo "练习时请保持本窗口开启。按 Ctrl+C 停止本机服务。"
    wait "$server"
    exit 0
  fi
  sleep 0.1
done
echo "无法启动本机服务，请检查端口 4173 是否已被占用。"
exit 1
