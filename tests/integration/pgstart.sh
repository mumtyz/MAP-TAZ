#!/bin/sh
pg_lsclusters | grep -q online || pg_ctlcluster 16 main start
for i in 1 2 3 4 5 6 7 8 9 10; do su postgres -c "psql -qAt -c 'select 1'" >/dev/null 2>&1 && exit 0; sleep 1; done
echo "postgres failed to start"; exit 1
