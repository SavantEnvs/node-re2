#!/usr/bin/env bash
# Builds the re2 addon (lib/*.cc) three ways, all linked into an embedded-Node host
# (mayhem/harnesses/node_host.cc) instead of a dlopen'd re2.node:
#   1. fuzz:       lib/*.cc with $SANITIZER_FLAGS + SanCov -> /mayhem/fuzz_<t> (libFuzzer) and
#                  /mayhem/fuzz_<t>-standalone, one per mayhem/harnesses/fuzz_<t>.js
#   2. oracle:     lib/*.cc with upstream's normal flags (-O3, NDEBUG) -> mayhem/build/re2-node,
#                  a script runner used by mayhem/test.sh to run upstream's tests/test-* (tape-six)
# RE2 and Abseil come prebuilt from /opt/toolchains/deps (the vendor/ submodules' pinned commits).
set -euo pipefail
[ -n "${SOURCE_DATE_EPOCH:-}" ] || unset SOURCE_DATE_EPOCH
: "${SANITIZER_FLAGS=-fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer}"
: "${DEBUG_FLAGS:=-g -gdwarf-3}"
: "${CC:=clang}" ; : "${CXX:=clang++}" ; : "${LIB_FUZZING_ENGINE:=-fsanitize=fuzzer}"
: "${MAYHEM_JOBS:=$(nproc)}"
: "${COVERAGE_FLAGS=}"
: "${RE2_DEPS:=/opt/toolchains/deps/re2-927f5d53caf8111721e734cf24724686bb745f55}"
: "${ABSL_DEPS:=/opt/toolchains/deps/abseil-cpp-2065f4ded0558c6f89fee67c8e5228feb4eb960e}"
: "${STANDALONE_FUZZ_MAIN:=/opt/mayhem/StandaloneFuzzTargetMain.c}"
cd "${SRC:-/mayhem}"

# libnode/V8 are built without RTTI, so UBSan's vptr check fires on every virtual call into a
# node/V8 object (false positive). Only that one check is relaxed; ASan and the rest of UBSan halt.
case " $SANITIZER_FLAGS " in *undefined*) SANITIZER_FLAGS="$SANITIZER_FLAGS -fno-sanitize=vptr" ;; esac

OUT=mayhem/build
mkdir -p "$OUT/fuzz" "$OUT/sa" "$OUT/oracle" "$OUT/gen"
INC=(-I/usr/include/node -I/usr/share/nodejs/nan -I"$RE2_DEPS/src" -I"$ABSL_DEPS/src")
# -DNDEBUG (binding.gyp's release define) goes only to the oracle build: the fuzz, standalone and
# harness compiles keep the asserts that the nan/node headers inline into the addon.
DEFS=(-DNOMINMAX -DRE2_ROOT="\"$PWD\"")
COMMON=(-std=c++2a -pthread -Wno-deprecated-declarations)
LIBS=("$RE2_DEPS/lib/libre2.a" "$ABSL_DEPS/lib/libabsl.a" -lnode -luv -lpthread -ldl -lm)
SRCS=(lib/*.cc)

# compile <outdir> <flags...>: every lib/*.cc into <outdir>, in parallel
compile() {
  local dir=$1; shift
  printf '%s\n' "${SRCS[@]}" | xargs -P"$MAYHEM_JOBS" -I{} sh -c \
    'f={}; o="$0/$(basename "${f%.cc}").o"; exec "$@" -c "$f" -o "$o"' "$dir" \
    "$CXX" "${COMMON[@]}" "${DEFS[@]}" "${INC[@]}" "$@"
}

# 1. fuzz build: the addon itself is sanitized and SanCov-instrumented.
# shellcheck disable=SC2086
compile "$OUT/fuzz" $SANITIZER_FLAGS $DEBUG_FLAGS -O1 -fsanitize=fuzzer-no-link
# shellcheck disable=SC2086
compile "$OUT/sa" $SANITIZER_FLAGS $DEBUG_FLAGS -O1
# shellcheck disable=SC2086
$CXX $SANITIZER_FLAGS $DEBUG_FLAGS -c mayhem/lsan_off.cc -o "$OUT/lsan_off.o"
# shellcheck disable=SC2086
$CC $SANITIZER_FLAGS $DEBUG_FLAGS -x c -c "$STANDALONE_FUZZ_MAIN" -o "$OUT/standalone_main.o"

for js in mayhem/harnesses/fuzz_*.js; do
  t=$(basename "$js" .js)
  gen="$OUT/gen/$t.inc"
  { printf 'R"__JS__('; cat mayhem/harnesses/common.js "$js"; printf ')__JS__"\n'; } > "$gen.tmp"
  cmp -s "$gen.tmp" "$gen" 2>/dev/null && rm -f "$gen.tmp" || mv "$gen.tmp" "$gen"
  # shellcheck disable=SC2086
  $CXX "${COMMON[@]}" "${DEFS[@]}" "${INC[@]}" $SANITIZER_FLAGS $DEBUG_FLAGS -O1 \
    -DFUZZ_JS="\"$PWD/$gen\"" -c mayhem/harnesses/node_host.cc -o "$OUT/$t.o"
  # shellcheck disable=SC2086
  $CXX $SANITIZER_FLAGS $DEBUG_FLAGS $LIB_FUZZING_ENGINE -rdynamic "$OUT/$t.o" "$OUT"/fuzz/*.o \
    "$OUT/lsan_off.o" "${LIBS[@]}" -o "/mayhem/$t"
  # shellcheck disable=SC2086
  $CXX $SANITIZER_FLAGS $DEBUG_FLAGS -rdynamic "$OUT/$t.o" "$OUT"/sa/*.o "$OUT/standalone_main.o" \
    "$OUT/lsan_off.o" "${LIBS[@]}" -o "/mayhem/$t-standalone"
done

# 2. oracle build: upstream's normal flags (binding.gyp: -O3 -g, NDEBUG), no sanitizers.
# shellcheck disable=SC2086
compile "$OUT/oracle" -DNDEBUG -O3 -g $COVERAGE_FLAGS
# shellcheck disable=SC2086
$CXX "${COMMON[@]}" "${DEFS[@]}" -DNDEBUG "${INC[@]}" -O2 -g $COVERAGE_FLAGS -c mayhem/harnesses/node_host.cc -o "$OUT/re2-node.o"
# shellcheck disable=SC2086
$CXX $COVERAGE_FLAGS -rdynamic "$OUT/re2-node.o" "$OUT"/oracle/*.o "${LIBS[@]}" -o "$OUT/re2-node"

# 3. upstream's tests import 'tape-six' (an npm devDependency, cached offline in the image under
# $TAPE6_DIR). ESM resolves bare specifiers through node_modules/ only (gitignored upstream).
: "${TAPE6_DIR:=/opt/toolchains/node/tape-six-1.18.1}"
[ -f "$TAPE6_DIR/index.js" ] || { echo "build.sh: tape-six missing at $TAPE6_DIR" >&2; exit 1; }
mkdir -p node_modules
ln -sfn "$TAPE6_DIR" node_modules/tape-six
echo "build.sh: done"
