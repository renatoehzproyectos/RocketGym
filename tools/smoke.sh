#!/usr/bin/env bash
# Smoke e2e en Firefox con WebGL por software (llvmpipe) bajo xvfb. Variables opcionales: FIREFOX_BIN, GECKODRIVER_BIN.
set -e
cd "$(dirname "$0")/.."
export HEADED=1 LIBGL_ALWAYS_SOFTWARE=1
[ -d dist ] || npm run build
exec xvfb-run -a -s "-screen 0 1280x720x24 +extension GLX" python3 tests/e2e/smoke.py "$@"
