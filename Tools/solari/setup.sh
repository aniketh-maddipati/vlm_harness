#!/usr/bin/env bash
# Runs once inside a fresh Solari "base" sandbox (Debian 12, root), then runner.mjs snapshots it as
# lumina-tests-<sha of this file + Tools/parity/requirements.txt>: later runs boot from the snapshot. Change this file and the next
# run builds a new one. Installs only public packages; nothing of the repo is here yet.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "20";' 'Acquire::https::Timeout "20";' > /etc/apt/apt.conf.d/80-lumina
apt-get update -qq
# WebKitGTK sandbox (Tests/web/webkit.py), ffmpeg (the skim-*-browser suites make their clips), make, venv
apt-get install -y -qq --no-install-recommends ffmpeg gir1.2-webkit2-4.1 python3-gi python3-gi-cairo xvfb xauth make python3-venv ca-certificates curl xz-utils >/dev/null

# Node, the same major as the owner's Mac (local baseline), from nodejs.org with its published checksum
NODE=v24.18.0
case "$(uname -m)" in x86_64) A=x64 ;; aarch64) A=arm64 ;; *) echo "arch $(uname -m)"; exit 1 ;; esac
cd /tmp
curl -fsSLO "https://nodejs.org/dist/$NODE/node-$NODE-linux-$A.tar.xz"
curl -fsSL "https://nodejs.org/dist/$NODE/SHASUMS256.txt" | grep " node-$NODE-linux-$A.tar.xz\$" | sha256sum -c -
tar -xJf "node-$NODE-linux-$A.tar.xz" -C /usr/local --strip-components=1
rm "node-$NODE-linux-$A.tar.xz"
hash -r; node --version

# Playwright pinned as in lumina.yml, Chromium + its system deps
npm i -g --no-audit --no-fund playwright@1.56.1 >/dev/null
npx -y playwright@1.56.1 install --with-deps chromium >/dev/null

# Python deps of the parity / culleval / masklab tests (Tools/parity/requirements.txt), in a venv first on PATH
python3 -m venv /opt/py
/opt/py/bin/pip install -q -r /tmp/lumina-requirements.txt   # runner.mjs uploads the repo's copy first

apt-get clean; rm -rf /var/lib/apt/lists/* /root/.npm/_cacache
df -h / | tail -1
echo setup-ok
