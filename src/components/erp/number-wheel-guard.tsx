"use client";

import { useEffect } from "react";

// 숫자 입력칸에 포커스가 있을 때 마우스 휠을 굴리면 값이 바뀌어 금액·수량이 조용히 틀어진다(Chrome 동작).
// 앱 전체에서 한 번만 막는다 — 숫자 칸 78곳을 하나씩 고치지 않는다(개발헌법 2번). 칸에서 휠을 굴리면 포커스만 풀고 화면은 그대로 스크롤된다.
export function NumberWheelGuard() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === "number" && document.activeElement === t) t.blur();
    };
    document.addEventListener("wheel", onWheel, { passive: true, capture: true });
    return () => document.removeEventListener("wheel", onWheel, { capture: true });
  }, []);
  return null;
}
