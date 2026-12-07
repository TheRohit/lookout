#!/bin/sh
# Push queued batches (<run dir>/q/*.json, oldest first) to Turso over HTTPS.
# Uses openssl s_client because some vendor firmware has a broken curl. One run at a time.
# Paths: LOOKOUT_DATA / LOOKOUT_RUN when set (lookoutd passes them when not the defaults).
# the bundle dir from $0 (no dirname: minimal vendor busybox builds lack it)
case $0 in */*) H=${0%/*} ;; *) H=. ;; esac
B=${LOOKOUT_BASE:-$(cd "$H" && pwd)}; D=${LOOKOUT_DATA:-$B/data}; RUN=${LOOKOUT_RUN:-/tmp/lookout}
Q=$RUN/q; L=$RUN/send.lock
[ -f $D/turso.env ] || exit 0
. $D/turso.env
if [ -f $L ] && kill -0 "$(cat $L)" 2>/dev/null; then exit 0; fi
echo $$ > $L
H=${TURSO_URL#https://}
mkdir -p $Q/bad
for f in $(ls $Q/*.json 2>/dev/null); do
  N=$(wc -c < "$f")
  R=$( { printf 'POST /v2/pipeline HTTP/1.1\r\nHost: %s\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\nContent-Length: %d\r\nConnection: close\r\n\r\n' "$H" "$TURSO_TOKEN" "$N"; cat "$f"; } |
       openssl s_client -quiet -connect "$H:443" -servername "$H" -CAfile /etc/ssl/certs/ca-certificates.crt -verify_return_error 2>/dev/null | head -c 65536)
  case "$R" in
    "HTTP/1.1 200"*)
      if echo "$R" | grep -q '"type":"error"'; then
        # the database moved to table layout 2 (`lookout sync upgrade` on another router): write
        # layout 2 from now on (the collector rewrites what is still queued at its next save).
        # A day-summary batch (*d.json) is only INSERT OR REPLACE, so it is kept and sent again.
        if [ "$(cat $D/turso.layout 2>/dev/null)" != 2 ] && echo "$R" | grep -q -e 'ON CONFLICT clause' -e 'NOT NULL constraint failed: [a-z]*\.router'; then
          echo 2 > $D/turso.layout
          logger -t lookout "the cloud database uses table layout 2; switching"
          case "$f" in *d.json) break ;; esac
        fi
        mv "$f" $Q/bad/; ls -t $Q/bad/* 2>/dev/null | tail -n +6 | while read -r x; do rm -f "$x"; done
        logger -t lookout "turso rejected a batch: $(echo "$R" | grep -o '"message":"[^"]*"' | head -1)"
      else rm -f "$f" $RUN/sent.err; date +%s > $RUN/sent.ok; fi ;;
    *) echo "$(date +%s) $(echo "$R" | head -1)" > $RUN/sent.err; break ;;
  esac
done
rm -f $L
