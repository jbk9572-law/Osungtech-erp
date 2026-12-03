"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

// 목록 [더보기] 공용 버튼 — 주소의 limit을 늘려 다음 묶음을 불러오되, 화면이 맨 위로 튀지 않는다.
// 예전엔 Link 이동(주소 링크)이었고, Link 이동은 이동할 때마다 스크롤을 맨 위로 되돌려 "새로고침되는 것 같다"는 지적이 있었다
// (시험: 같은 조건에서 Link는 스크롤 2461→0, 이 버튼은 2461→2461 유지. 입력칸 값·표 상태는 둘 다 유지).
// 모든 목록의 더보기가 이 버튼 하나를 쓴다 — 목록마다 따로 Link를 쓰면 같은 문제가 다시 생긴다(check:load-more-link가 막는다).
export function LoadMoreButton({ href, className = "erp-btn", children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} aria-busy={pending || undefined} onClick={() => start(() => router.replace(href, { scroll: false }))}>
      {pending ? "불러오는 중…" : children}
    </button>
  );
}
