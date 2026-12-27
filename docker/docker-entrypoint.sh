#!/bin/sh
set -e
cd /data
ln -sfn /app/static static
ln -sfn /app/db db
if [ ! -f forum.db ] && [ -f /app/demo/forum.db ]; then
  cp /app/demo/forum.db forum.db
  mkdir -p uploads
  cp /app/demo/uploads/* uploads/ 2>/dev/null || true
fi
exec /app/server
