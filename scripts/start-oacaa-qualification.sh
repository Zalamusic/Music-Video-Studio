#!/bin/sh
set -eu
umask 077
root="${CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:-/var/data/oacaa}"
base=$(dirname "$root")
test -d "$base" && test ! -L "$base"
case "$root" in /var/data/oacaa|/tmp/oacaa-docker-check) ;; *) echo "Unexpected mounted qualification directory" >&2; exit 1 ;; esac
if [ -L "$root" ]; then echo "Unsafe qualification directory" >&2; exit 1; fi
if [ ! -e "$root" ]; then mkdir -m 700 "$root"; fi
export CUTLOOPZ_CUSTOMER_PRIVATE_ROOT="$root"
exec node scripts/oacaa-qualification-health.mjs "$@"
