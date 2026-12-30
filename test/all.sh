#!/bin/bash
# Runs the tests one after the other, each with the lock for the graphics card and a time limit, and prints the last line of each.
#   all.sh <model> [--old-old ...] [tests, default: shaders:all shaders:streamed scene walk ui pixels]
# LOCK: the command that waits for the graphics card and then runs the rest, by default flock on /tmp/gpu1
cd "$(dirname "$0")" || exit 2
model=$1; shift
opts=(); tests=()
for a in "$@"; do
  case $a in --*) opts+=("$a") ;; *) tests+=("$a") ;; esac
done
[ ${#tests[@]} = 0 ] && tests=(shaders:all shaders:streamed scene walk ui pixels)
export GPU_LOCK_HELD=1
mkdir -p out
bad=0
for t in "${tests[@]}"; do
  IFS=: read -r t arg <<<"$t"
  log="out/log_${t}${arg:+-$arg}_$model$(printf '%s' "${opts[@]//\//_}").txt"
  case $t in pixels) max=1500 ;; bench) max=2400 ;; *) max=700 ;; esac
  ${LOCK:-flock /tmp/gpu1} timeout -k 10 $max node $t.mjs "$model" $arg "${opts[@]}" >"$log" 2>&1
  c=$?
  [ $c = 0 ] || bad=1
  [ $c = 124 ] && echo "stopped after $max s" >>"$log"
  echo "$t $arg $model ${opts[*]}: exit $c, $(tail -1 "$log" | cut -c1-200)   ($log)"
done
exit $bad
