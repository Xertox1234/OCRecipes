#!/bin/bash
# TEMPORARY probe (draft PR, never merged): why do the ND5e rows of
# .claude/hooks/test-guard-outward-cli.sh sometimes take ~10 s on CI instead of ~2 s?
# Runs the rows' exact invocation $1 times (default 30) with fine timing and, for any run
# over 4 s, prints what else the runner is doing.
set -u
N=${1:-30}
HOOK=.claude/hooks/guard-outward-cli.sh
echo "probe: bash=$BASH_VERSION jq=$(jq --version) awk=$(readlink -f "$(command -v awk)") nproc=$(nproc)"
ND_LOCALE=C
for _l in C.UTF-8 C.utf8 en_US.UTF-8 en_US.utf8; do
  if locale -a 2>/dev/null | grep -qixF -- "$_l"; then ND_LOCALE=$_l; break; fi
done
echo "probe: ND_LOCALE=$ND_LOCALE LANG=${LANG:-} LC_ALL=${LC_ALL:-} loadavg=$(cut -d' ' -f1-3 /proc/loadavg)"
echo "probe: cpu=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2) kernel=$(uname -r) mem=$(free -m | awk 'NR==2{print $2"MB"}')"
[ "$ND_LOCALE" = C ] && { echo "probe: ABORT no UTF-8 locale, not the CI condition"; exit 1; }
words() { awk 'BEGIN { for (i = 0; i < 24850; i++) printf "ssh %ch%c ", 39, 39 }'; printf '%s' "$1"; }
D=$(mktemp -d)
words 'ls; gh pr merge 42' | jq -Rsc '{tool_name:"Bash",tool_input:{command:.}}' > "$D/deny.json"
words 'ls; gh pr merge 42 --auto' | jq -Rsc '{tool_name:"Bash",tool_input:{command:.}}' > "$D/ctl.json"
echo "probe: payload bytes deny=$(wc -c < "$D/deny.json") ctl=$(wc -c < "$D/ctl.json")"
slow=0
for i in $(seq 1 "$N"); do
  for k in deny ctl pipe-deny pipe-ctl; do
    # deny/ctl: the hook alone on a pre-built payload. pipe-*: the test's exact awk|jq|hook pipeline.
    t0=$EPOCHREALTIME
    case "$k" in
      deny | ctl) out=$(LC_ALL="$ND_LOCALE" bash "$HOOK" < "$D/$k.json" 2>/dev/null); rc=$? ;;
      pipe-deny) out=$(words 'ls; gh pr merge 42' | jq -Rsc '{tool_name:"Bash",tool_input:{command:.}}' | LC_ALL="$ND_LOCALE" bash "$HOOK" 2>/dev/null); rc=$? ;;
      pipe-ctl) out=$(words 'ls; gh pr merge 42 --auto' | jq -Rsc '{tool_name:"Bash",tool_input:{command:.}}' | LC_ALL="$ND_LOCALE" bash "$HOOK" 2>/dev/null); rc=$? ;;
    esac
    t1=$EPOCHREALTIME
    secs=$(awk -v a="$t0" -v b="$t1" 'BEGIN { printf "%.2f", b - a }')
    case "$out" in *'"deny"'*) dec=deny ;; '') dec=allow ;; *) dec=other ;; esac
    want=allow; case "$k" in *deny) want=deny ;; esac
    [ "$dec" = "$want" ] || { echo "probe: ABORT $k gave $dec (rc=$rc), the measurement is invalid"; exit 1; }
    over=no; awk -v s="$secs" 'BEGIN { exit !(s > 4) }' && { over=YES; slow=$((slow + 1)); }
    echo "probe: $i $k ${secs}s over4s=$over"
    if [ "$over" = YES ]; then
      echo "probe:   loadavg=$(cut -d' ' -f1-3 /proc/loadavg)"
      free -m | sed 's/^/probe:   /'
      ps -eo pid,pcpu,pmem,etime,comm --sort=-pcpu | head -8 | sed 's/^/probe:   /'
    fi
  done
done
echo "probe: DONE runs=$((N * 4)) over4s=$slow"
