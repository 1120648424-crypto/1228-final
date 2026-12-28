#!/bin/bash
set -euo pipefail
base=$(cd "$(dirname "$0")" && pwd)
exec "${PYTHON:-/usr/bin/python3}" -B "$base/build.py" "$@"
