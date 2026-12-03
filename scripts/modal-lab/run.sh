#!/usr/bin/env bash
# 모달 열기·닫기·수정 조합 시험실 — 로그인·DB 없이, 실제 모달 셸(registration-modal-shell)과 공용 함수를 복사해 작은 Next 앱에서 돌린다.
#   사용: npm run test:modal-lab            (전체: 정해진 시험 40건 + 무작위 6세트)
#         npm run test:modal-lab -- "무작위"   (이름에 들어간 글자로 일부만)
#         SEEDS=7,8,9 npm run test:modal-lab -- "무작위"  (무작위 세트 번호 지정)
# 모달 셸·모달 컨텍스트·스크롤 잠금·소프트 GET 폼 처리를 고친 뒤 돌려 보는 용도다(verify 에는 넣지 않는다 — 개발 서버를 띄우느라 오래 걸린다).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LAB="$(mktemp -d "${TMPDIR:-/tmp}/modal-lab.XXXXXX")"
cleanup() { kill "${SRV:-0}" 2>/dev/null || true; wait "${SRV:-0}" 2>/dev/null || true; rm -rf "$LAB" 2>/dev/null || true; }
trap cleanup EXIT
cp -r "$ROOT/scripts/modal-lab/app" "$LAB/app"
cp "$ROOT/scripts/modal-lab/next.config.js" "$ROOT/scripts/modal-lab/tsconfig.json" "$LAB/"
echo '{"name":"modal-lab","private":true}' > "$LAB/package.json"
mkdir -p "$LAB/src/lib" "$LAB/src/components/erp"
for f in use-record-page-url.ts print-in-place.ts modal-context.tsx use-scroll-lock.ts nav-start.ts modal-origin.ts route-progress.ts soft-get-form.ts; do cp "$ROOT/src/lib/$f" "$LAB/src/lib/"; done
cp "$ROOT/src/components/erp/registration-modal-shell.tsx" "$LAB/src/components/erp/"
cp "$ROOT/src/components/print-button.tsx" "$LAB/src/components/"
cp "$ROOT/src/app/erp-theme.css" "$LAB/app/erp-theme.css"
ln -s "$ROOT/node_modules" "$LAB/node_modules"
PORT="${LAB_PORT:-3210}"
(cd "$LAB" && exec node node_modules/next/dist/bin/next dev --webpack -p "$PORT" > "$LAB/dev.log" 2>&1) &
SRV=$!
for i in $(seq 1 40); do curl -sf -o /dev/null "http://localhost:$PORT/list" && break; sleep 2; done
for u in /list /item/1 /new /other /print-page; do curl -s -o /dev/null "http://localhost:$PORT$u"; done
cd "$ROOT"
STATUS=0
LAB_URL="http://localhost:$PORT" node scripts/modal-lab/matrix.mjs "$@" || STATUS=$?
cleanup
trap - EXIT
exit $STATUS
