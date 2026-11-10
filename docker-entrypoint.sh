#!/bin/sh
# 本地 Redis（应用内 localhost:6379），失败不影响主站启动
redis-server --daemonize yes --save 900 1 --appendonly no --dir /data 2>/dev/null || true
exec node ./bin/www
