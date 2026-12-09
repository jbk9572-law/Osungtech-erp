#!/usr/bin/env node
// 화면 데이터를 불러오지 못했을 때의 안내는 공용 부품(LoadFailedNotice — 위험 톤 안내 박스)만 쓴다.
// 화면마다 빨간 글자 한 줄(<p className="…erp-u-danger…">…불러오지 못했습니다…)을 따로 만들면 박스 밖에서 정렬·간격·디자인 언어가 깨진다.
// 대상: (dashboard) 화면 페이지. 포털(src/app/portal)과 작은 패널 안의 상태 글자(price-*)는 화면 안내가 아니라 제외한다.
import fs from "node:fs";
import path from "node:path";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(e.name)) out.push(full);
  }
  return out;
}
const problems = [];
for (const f of walk("src/app/(dashboard)")) {
  const rel = f.split(path.sep).join("/");
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    if (/<p [^>]*erp-u-danger[^>]*>[^<]*불러오지 못했습니다/.test(line)) problems.push(`${rel}:${i + 1}  ${line.trim().slice(0, 110)}`);
  });
}
if (problems.length) {
  console.error("불러오기 실패 안내를 빨간 글자 한 줄로 따로 만든 곳:\n  " + problems.join("\n  ") + "\n공용 부품 LoadFailedNotice(src/components/erp/load-failed-notice.tsx)를 쓰세요.");
  process.exit(1);
}
console.log("check-load-failed-notice: OK");
