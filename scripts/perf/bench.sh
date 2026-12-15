#!/bin/bash
# Times the main API calls (median of 5 runs after a warm-up) against a copy filled by seed-large.sql.
# Usage: BASE=http://127.0.0.1:8082 bash scripts/perf/bench.sh demo.admin
# Needs a session cookie in var/perf/<user>.cookies (log in through /api/v1/session/login with curl -c).
u=$1; base=${BASE:-http://127.0.0.1:8082}
doc=$(docker exec document-archive-postgres-1 sh -c 'psql -U "$POSTGRES_USER" perf_archive -Atc "select a.target_id from audit_logs a join documents d on d.id::text = a.target_id group by 1 order by count(*) desc limit 1"')
while read -r name url; do
  [ -z "$name" ] && continue
  url=${url//DOC/$doc}
  ts=()
  for i in 1 2 3 4 5 6; do
    t=$(curl -s -b var/perf/$u.cookies -o /dev/null -w "%{http_code} %{time_total}" "$base$url")
    code=${t% *}; [ $i -gt 1 ] && ts+=(${t#* })
  done
  med=$(printf "%s\n" "${ts[@]}" | sort -n | sed -n 3p)
  printf "%-22s %s %6.0f ms\n" "$name" "$code" "$(echo "$med*1000" | bc -l 2>/dev/null || node -e "console.log($med*1000)")"
done <<LIST
dashboard              /api/v1/dashboard
docs.default           /api/v1/documents?page=0&size=20
docs.deep              /api/v1/documents?page=1000&size=20
docs.title             /api/v1/documents?sort=title
docs.expiring          /api/v1/documents?expiry=EXPIRING
docs.q.common          /api/v1/documents?q=t%C3%ADn%20d%E1%BB%A5ng
docs.q.number          /api/v1/documents?q=SO-4242
docs.q.typo            /api/v1/documents?q=ngaan%20haang
docs.q.customer        /api/v1/documents?q=Th%C6%B0%C6%A1ng%20m%E1%BA%A1i%20s%E1%BB%91%20777
docs.recent            /api/v1/documents/recent
doc.history            /api/v1/documents/DOC/history
export.xlsx            /api/v1/documents/export.xlsx
audit.page             /api/v1/audit-logs?page=0
audit.verify           /api/v1/audit-logs/verify
customers              /api/v1/customers?page=0
customers.q            /api/v1/customers?q=777
dossiers               /api/v1/dossiers?page=0
dossiers.q             /api/v1/dossiers?q=777
LIST
