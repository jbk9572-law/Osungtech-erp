#!/usr/bin/env node
// 머리글 왼쪽 고정 칸(체크박스·날짜)의 배경이 다른 머리글 칸과 같은 색인지 지키는 검사.
// 예전에는 stickyHeaderStyle 이 페이지 배경색(--erp-bg)을 칸에 직접 박아서, 매출·매입 목록에서 왼쪽 두 칸만 연하게 보였다.
// 평소 머리글 색은 --erp-grid-header-bg(erp-theme.css 의 .erp-grid thead th) — 고정 칸도 반드시 같은 토큰을 쓴다.
import { readFileSync } from "node:fs";

const src = readFileSync("src/lib/grid-sticky.ts", "utf8");
const m = src.match(/export function stickyHeaderStyle[\s\S]*?\n}\n/);
if (!m) {
  console.error("stickyHeaderStyle 함수를 찾지 못했습니다 — 이 검사(scripts/check-sticky-header-bg.mjs)를 함수 이름에 맞게 고치세요.");
  process.exit(1);
}
if (!m[0].includes("--erp-grid-header-bg")) {
  console.error("stickyHeaderStyle 의 배경이 머리글 토큰(--erp-grid-header-bg)이 아닙니다 — 왼쪽 고정 칸만 다른 색으로 보입니다.");
  process.exit(1);
}
console.log("머리글 고정 칸 색 검사 통과 (--erp-grid-header-bg 사용)");
