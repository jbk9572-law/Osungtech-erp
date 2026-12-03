// 목록 [더보기]를 <Link href={moreHref}>로 만들지 못하게 막는다 — Link 이동은 스크롤을 맨 위로 되돌려 "새로고침되는 것 같다"는 지적이 있었다.
// [더보기]는 공용 LoadMoreButton(components/erp/load-more-button.tsx) 하나만 쓴다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const bad = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const f = path.join(d, n);
    if (statSync(f).isDirectory()) walk(f);
    else if (/\.tsx$/.test(f)) {
      const t = readFileSync(f, "utf8");
      const re = /<Link\b[^>]*href=\{\s*more\w*\s*\}/g;
      let m;
      while ((m = re.exec(t))) bad.push(`${path.relative(path.join(ROOT, ".."), f)}:${t.slice(0, m.index).split("\n").length}`);
    }
  }
})(ROOT);
if (bad.length) { console.error("✗ <Link href={moreHref}> 사용 — LoadMoreButton으로 바꾸세요:\n  " + bad.join("\n  ")); process.exit(1); }
console.log("✓ 더보기 링크 검사 통과");
