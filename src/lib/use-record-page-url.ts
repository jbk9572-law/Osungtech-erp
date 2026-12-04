"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { recordPageUrl } from "@/lib/modal-origin";

// 화면 주소(경로 + 검색 조건)가 바뀔 때마다 방문 기록에 남긴다 — 모달을 닫을 때 "열었던 화면"(검색어·기간·정렬·더보기 범위 포함)으로 돌아가는 데 쓴다(modal-origin.ts).
// 예전엔 경로가 바뀔 때만 기록해서, 같은 목록 안에서 검색해도 기록엔 검색 전 주소만 남아 상세 모달을 닫으면 검색 전 목록으로 돌아갔다(품목관리 "아트지" 검색 사례).
// 모달 셸 시험실(scripts/modal-lab)도 이 훅을 그대로 쓴다.
export function useRecordPageUrl() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    recordPageUrl(pathname + (search ? `?${search}` : ""));
  }, [pathname, search]);
}
