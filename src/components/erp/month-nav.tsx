import Link from "next/link";

// 월 단위로 지난 기록을 넘겨 보는 공용 줄 — [◀ 이전 달] 2026-11 [다음 달 ▶] [이번 달]. 근태·급여처럼 "달마다 기록이 쌓이는" 화면이 같이 쓴다(화면마다 월 이동을 따로 만들지 않는다).
// 서버 컴포넌트(링크만): 달은 주소의 ?<param>=YYYY-MM 으로 가진다. keep 은 월 말고 유지할 다른 조회 조건.
export const isMonthStr = (v: string | undefined | null): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

export function shiftMonthStr(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function MonthNav({ basePath, month, currentMonth, param = "month", keep }: { basePath: string; month: string; currentMonth: string; param?: string; keep?: Record<string, string | undefined> }) {
  const href = (m: string) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(keep ?? {})) if (v) qs.set(k, v);
    qs.set(param, m);
    return `${basePath}?${qs.toString()}`;
  };
  return (
    <div className="erp-price-edit-bulk" aria-label="월 이동">
      <Link href={href(shiftMonthStr(month, -1))} className="erp-btn erp-btn-sm" aria-label="이전 달">
        ◀ {shiftMonthStr(month, -1)}
      </Link>
      <b>{month}</b>
      <Link href={href(shiftMonthStr(month, 1))} className="erp-btn erp-btn-sm" aria-label="다음 달">
        {shiftMonthStr(month, 1)} ▶
      </Link>
      {month !== currentMonth && (
        <Link href={href(currentMonth)} className="erp-btn erp-btn-sm">
          이번 달
        </Link>
      )}
    </div>
  );
}
