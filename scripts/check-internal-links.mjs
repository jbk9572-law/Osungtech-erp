// 앱 안 주소 링크(href="/x/…", href: "/x/…", router.push("/x") 등)가 실제로 있는 화면(page.tsx)을 가리키는지 검사한다.
// 전례: 미수금현황을 거래처관리로 합친 뒤에도 패널 [상세 보기]가 사라진 /receivables/{id} 로 가서 404가 났다(문자열이라 tsc가 못 잡음).
// 동적 부분(${…})은 아무 값으로 보고, 라우트 그룹 (x)·슬롯 @x·가로채기 (.)x 폴더는 주소에서 뺀다. 오탐은 ALLOW에 "주소"와 이유를 적는다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "src", "app");
const ALLOW = new Set([]);

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) walk(f, out);
    else out.push(f);
  }
  return out;
}

const routes = [];
for (const f of walk(APP)) {
  if (!/\/(page|route)\.(tsx|ts)$/.test(f)) continue;
  const all = path.relative(APP, path.dirname(f)).split(path.sep);
  if (all.some((s) => s.startsWith("@") || s.startsWith("(."))) continue; // 슬롯·가로채기 라우트는 별도 주소가 아니다(캐치올이 모든 주소를 맞다고 하게 만든다)
  routes.push(all.filter((s) => s && !s.startsWith("(")));
}

function matches(segs) {
  return routes.some((r) => {
    let i = 0;
    for (; i < r.length; i++) {
      if (r[i].startsWith("[...") || r[i].startsWith("[[...")) return true;
      if (i >= segs.length) return false;
      if (r[i].startsWith("[")) continue;
      if (r[i] !== segs[i] && segs[i] !== "\u0000") return false;
    }
    return i === segs.length;
  });
}

const problems = [];
const re = /(?:href\s*=\s*\{?\s*|href\s*:\s*|Href\s*[:=]\s*|\.(?:push|replace)\(\s*)([`"'])(\/[^`"'\s]*)\1/g;
for (const f of walk(path.join(ROOT, "src"))) {
  if (!/\.(tsx|ts)$/.test(f) || /\.test\.|[\\/]db-tests[\\/]/.test(f)) continue;
  const text = readFileSync(f, "utf8");
  let m;
  while ((m = re.exec(text))) {
    let url = m[2].split(/[?#]/)[0];
    if (url === "/" || /\.[a-z0-9]+$/i.test(url) || url.startsWith("//") || /^\/(api|_next|favicon)/.test(url)) continue;
    url = url.replace(/\$\{[^}]*\}/g, "\u0000");
    const segs = url.split("/").filter(Boolean);
    if (segs.some((s) => s.includes("\u0000") && s !== "\u0000")) continue; // 일부만 동적인 조각(예: a${x}b)은 판단 보류
    if (ALLOW.has(m[2]) || matches(segs)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    problems.push(`${path.relative(ROOT, f)}:${line}  ${m[2]}`);
  }
}
if (problems.length) {
  console.error(`✗ 없는 화면을 가리키는 링크 ${problems.length}건:\n` + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log(`✓ 앱 안 링크 검사 통과 (화면 ${routes.length}개 기준)`);
