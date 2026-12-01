#!/bin/bash
# Rebuild the local test database from scratch
cd "$(dirname "$0")/.."
dropdb --if-exists erp && createdb erp
for f in test/auth_stub.sql sql/schema.sql sql/functions.sql sql/seed.sql; do
  psql -d erp -v ON_ERROR_STOP=1 -q -f $f 2>&1 | grep -v -E "^$|does not exist, skipping" || true
done
