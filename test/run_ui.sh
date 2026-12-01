#!/bin/bash
# Fresh DB -> test users -> (re)start mock API server -> browser click-through
cd "$(dirname "$0")/.."
./test/reset.sh >/dev/null 2>&1
psql -d erp -q -f test/create_test_users.sql >/dev/null
pkill -f "test/server.py" 2>/dev/null; sleep 0.5
python3 test/server.py 8080 > /tmp/server.log 2>&1 &
sleep 1
python3 test/ui_test.py
