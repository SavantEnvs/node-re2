#!/usr/bin/env bash
# Runs upstream's own test suite (tests/test-*.mjs|cjs, tape-six, as `npm test` does) on the re2
# addon built with upstream's normal flags, through the embedded-Node runner mayhem/build/re2-node
# that build.sh produced, one process per file (like tape6-proc). Then mayhem/oracle.js, extra
# known-answer checks (e.g. the #212 empty-subject case). Counts come from tape-six's JSONL `end`
# events and the oracle's summary line, so a neutered runner (no output) fails.
set -uo pipefail
[ -n "${SOURCE_DATE_EPOCH:-}" ] || unset SOURCE_DATE_EPOCH
: "${MAYHEM_JOBS:=$(nproc)}"
cd "${SRC:-/mayhem}"

emit_ctrf() {
  local tool="$1" passed="$2" failed="$3" skipped="${4:-0}" pending="${5:-0}" other="${6:-0}"
  local tests=$(( passed + failed + skipped + pending + other ))
  cat > "${CTRF_REPORT:-${SRC:-/mayhem}/ctrf-report.json}" <<JSON
{
  "results": {
    "tool": { "name": "$tool" },
    "summary": {
      "tests": $tests,
      "passed": $passed,
      "failed": $failed,
      "pending": $pending,
      "skipped": $skipped,
      "other": $other
    }
  }
}
JSON
  printf 'CTRF {"results":{"tool":{"name":"%s"},"summary":{"tests":%d,"passed":%d,"failed":%d,"pending":%d,"skipped":%d,"other":%d}}}\n' \
    "$tool" "$tests" "$passed" "$failed" "$pending" "$skipped" "$other"
  [ "$failed" -eq 0 ]
}

runner=mayhem/build/re2-node
if [ ! -x "$runner" ] || [ ! -e node_modules/tape-six/index.js ]; then
  echo "test.sh: $runner or node_modules/tape-six missing — run mayhem/build.sh first" >&2
  emit_ctrf tape-six 0 1
  exit 1
fi

# Excluded (counted as skipped): their tests spawn `re2-node -e` children that start
# worker_threads, and each worker gets a fresh Node environment without the linked `re2` binding
# and the require hooks this embedded runner installs, so a worker cannot load the addon.
EXCLUDE=(tests/test-unicode-warning.mjs)

passed=0 failed=0 skipped=0
for f in tests/test-*.mjs tests/test-*.cjs; do
  [ -f "$f" ] || continue
  for x in "${EXCLUDE[@]}"; do
    if [ "$f" = "$x" ]; then
      n=$(grep -cE "^test\(" "$f")
      echo "test.sh: SKIP $f ($n tests)"
      skipped=$((skipped + n)); continue 2
    fi
  done
  out=$(TAPE6_JSONL=1 TAPE6_JSONL_PREFIX=@T6@ "$runner" mayhem/run-test.cjs "$f" 2>&1); rc=$?
  ends=$(printf '%s\n' "$out" | grep -E '^@T6@\{"type":"end"' | grep -vE '"test":0[,}]')
  p=$(printf '%s\n' "$ends" | grep -c '"fail":false')
  q=$(printf '%s\n' "$ends" | grep -c '"fail":true')
  if [ "$rc" -ne 0 ] || [ "$q" -ne 0 ] || [ "$p" -eq 0 ]; then
    echo "test.sh: FAIL $f (exit $rc, passed $p, failed $q)"
    printf '%s\n' "$out" | grep -vE '^@T6@\{"type":"(assert|test)"' | grep -v '^$' | tail -40
    [ "$q" -eq 0 ] && q=1
  else
    echo "test.sh: ok   $f ($p tests)"
  fi
  passed=$((passed + p)); failed=$((failed + q))
done

out=$("$runner" mayhem/oracle.js 2>&1); rc=$?
line=$(echo "$out" | grep -E '^ORACLE passed=[0-9]+ failed=[0-9]+$' | tail -1)
# counted as one test, like one tape-six test() of 51 asserts
if [ -n "$line" ] && [ "$rc" -eq 0 ] && echo "$line" | grep -q ' failed=0$'; then
  echo "test.sh: ok   mayhem/oracle.js ($line)"
  passed=$((passed + 1))
else
  echo "$out"
  echo "test.sh: FAIL mayhem/oracle.js (runner exit $rc)" >&2
  failed=$((failed + 1))
fi
emit_ctrf tape-six "$passed" "$failed" "$skipped"
