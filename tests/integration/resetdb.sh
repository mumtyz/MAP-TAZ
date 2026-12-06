#!/bin/sh
# Fresh database with the stub and all migrations applied.
cd /home/claude/qtag
/tmp/pgstart.sh || exit 1
su postgres -c "psql -qAt -c 'drop database if exists qtag_test' -c 'create database qtag_test'" >/dev/null 2>&1
for f in supabase/tests/local-postgres-stub.sql supabase/migrations/*.sql; do
  su postgres -c "psql -q -v ON_ERROR_STOP=1 qtag_test -f /home/claude/qtag/$f" 2>&1 | head -12 | sed "s|^|[$f] |"
done
