#!/usr/bin/env bash
set -u
cd "$(dirname "$0")"
fixtures=$(mktemp -d)
trap 'rm -rf "$fixtures"' EXIT
ffmpeg -v error -y -f lavfi -i 'sine=frequency=440:duration=15' "$fixtures/music.wav" || exit 1
ffmpeg -v error -y -f lavfi -i 'aevalsrc=if(between(t\,1\,2)\,0.5*sin(2*PI*440*t)\,0):s=8000:d=3' "$fixtures/vocal.wav" || exit 1
passed=0; failed=0
for f in test-*.mjs; do
 args=(); case "$f" in test-music-v33.mjs) args=("$fixtures/music.wav");; test-vocal-v34.mjs) args=("$fixtures/vocal.wav");; esac
 if node "$f" "${args[@]}" >"$fixtures/log" 2>&1; then echo "PASS $f"; passed=$((passed+1)); else echo "FAIL $f"; cat "$fixtures/log"; failed=$((failed+1)); fi
done
echo "$passed passed; $failed failed"
(( failed == 0 ))
