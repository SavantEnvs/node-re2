# syntax=docker/dockerfile:1.7
# Commit image for node-re2 (npm `re2`): the nan addon in lib/*.cc, embedded in a libFuzzer host
# that links Debian's libnode (see mayhem/harnesses/node_host.cc).
FROM ghcr.io/savantenvs/base:20261023

ARG COMMIT
ARG REPO_URL
ARG SOURCE_DATE_EPOCH
ARG SANITIZER_FLAGS
ARG COVERAGE_FLAGS=
ARG MAYHEM_JOBS=

# Node + its embedding library/headers, and nan (the addon's only build dependency besides RE2/Abseil).
USER root
RUN [ -n "$SOURCE_DATE_EPOCH" ] && repro-sources-list.sh || true ; \
    apt-get update && apt-get install -yq --no-install-recommends nodejs libnode-dev node-nan curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# vendor/re2 and vendor/abseil-cpp are git submodules (not in the tree itself): fetch the exact
# commits the superproject pins, and build them once, uninstrumented, as static PIC libraries with
# the same source list binding.gyp uses (SPEC §6.2 item 19).
ARG RE2_REV=927f5d53caf8111721e734cf24724686bb745f55
ARG RE2_SHA256=8635bc46ac8d73974b4198229805287c8d620245f2081af155d7d96d4988a3a5
ARG ABSL_REV=2065f4ded0558c6f89fee67c8e5228feb4eb960e
ARG ABSL_SHA256=7f4240fe135c0b0dcdd2efa664f1393b1da7e25031e17560515f452182aa0c5e
COPY --chown=0:0 binding.gyp /tmp/binding.gyp
RUN set -eux; \
    re2=/opt/toolchains/deps/re2-${RE2_REV}; absl=/opt/toolchains/deps/abseil-cpp-${ABSL_REV}; \
    mkdir -p "$re2/src" "$re2/lib" "$absl/src" "$absl/lib" /tmp/dep-build; \
    curl -fsSL -o /tmp/re2.tgz https://github.com/google/re2/archive/${RE2_REV}.tar.gz; \
    echo "${RE2_SHA256}  /tmp/re2.tgz" | sha256sum -c -; \
    curl -fsSL -o /tmp/absl.tgz https://github.com/abseil/abseil-cpp/archive/${ABSL_REV}.tar.gz; \
    echo "${ABSL_SHA256}  /tmp/absl.tgz" | sha256sum -c -; \
    tar -xzf /tmp/re2.tgz --strip-components=1 -C "$re2/src"; \
    tar -xzf /tmp/absl.tgz --strip-components=1 -C "$absl/src"; \
    cd /tmp/dep-build; \
    for f in $(grep -o '"vendor/[^"]*\.cc"' /tmp/binding.gyp | tr -d '"' | grep -v -e _win -e win32_); do \
      case "$f" in vendor/re2/*) s="$re2/src/${f#vendor/re2/}"; o="re2_$(echo ${f#vendor/re2/} | tr / _).o";; \
                   *) s="$absl/src/${f#vendor/abseil-cpp/}"; o="absl_$(echo ${f#vendor/abseil-cpp/} | tr / _).o";; esac; \
      echo "clang++ -std=c++2a -O2 -g -gdwarf-3 -fPIC -pthread -DNDEBUG -DNOMINMAX -I$re2/src -I$absl/src -c $s -o $o"; \
    done > cmds.sh; \
    xargs -P"$(nproc)" -I{} sh -c '{}' < cmds.sh; \
    llvm-ar-19 rcs "$re2/lib/libre2.a" re2_*.o 2>/dev/null || ar rcs "$re2/lib/libre2.a" re2_*.o; \
    llvm-ar-19 rcs "$absl/lib/libabsl.a" absl_*.o 2>/dev/null || ar rcs "$absl/lib/libabsl.a" absl_*.o; \
    cd / && rm -rf /tmp/dep-build /tmp/re2.tgz /tmp/absl.tgz /tmp/binding.gyp; chmod -R a+rX /opt/toolchains/deps
ENV RE2_DEPS=/opt/toolchains/deps/re2-927f5d53caf8111721e734cf24724686bb745f55 \
    ABSL_DEPS=/opt/toolchains/deps/abseil-cpp-2065f4ded0558c6f89fee67c8e5228feb4eb960e

# Upstream's tests (`npm test` = tape6) need the devDependency tape-six; it has no dependencies of
# its own, so its pinned npm tarball is the whole offline cache (SPEC §6.2 item 8).
ARG TAPE6_VERSION=1.18.1
ARG TAPE6_SHA256=2a9c8f705b13309ab64ff3a289a0adc77eceb159c7477b6c506d42c740c6614f
RUN set -eux; d=/opt/toolchains/node/tape-six-${TAPE6_VERSION}; mkdir -p "$d"; \
    curl -fsSL -o /tmp/tape6.tgz https://registry.npmjs.org/tape-six/-/tape-six-${TAPE6_VERSION}.tgz; \
    echo "${TAPE6_SHA256}  /tmp/tape6.tgz" | sha256sum -c -; \
    tar -xzf /tmp/tape6.tgz --strip-components=1 -C "$d"; rm -f /tmp/tape6.tgz; chmod -R a+rX,go-w "$d"
ENV TAPE6_DIR=/opt/toolchains/node/tape-six-1.18.1

USER mayhem
WORKDIR /mayhem
COPY --chown=2000:2000 . /mayhem

RUN if [ -x /opt/mayhem/ccache/prefill ]; then /opt/mayhem/ccache/prefill bash mayhem/build.sh; \
    else bash mayhem/build.sh; fi

RUN if [ -f mayhem/test.sh ]; then bash mayhem/test.sh; else echo "no mayhem/test.sh"; fi

LABEL org.opencontainers.image.source="${REPO_URL}" \
      org.opencontainers.image.revision="${COMMIT}" \
      rlenv.tier="commit" \
      rlenv.source_date_epoch="${SOURCE_DATE_EPOCH}" \
      rlenv.user="mayhem"

USER mayhem
WORKDIR /mayhem
