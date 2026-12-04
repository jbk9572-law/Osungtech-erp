// 서버(Node.js) 프로세스는 보통 UTC로 실행되는데, "오늘"을 new Date()의
// getFullYear/getMonth/getDate로 그대로 구하면 한국 자정~오전 9시 사이엔
// 서버가 아직 어제라고 착각한다(UTC가 KST보다 9시간 느리므로). 이 시스템은
// 한국에서만 쓰이므로 타임존을 Asia/Seoul(UTC+9, DST 없음)로 고정해서 "지금"
// 시각의 한국 기준 연/월/일을 구한다.
//
// 클라이언트 컴포넌트("use client")는 브라우저의 로컬 시계를 그대로 쓰므로
// 이 헬퍼가 필요 없다 — 서버 컴포넌트/서버 액션/API 라우트에서 "오늘"을
// 구할 때만 쓴다.
//
// nowInKst()가 돌려주는 Date는 실제 시각(getTime())이 아니라 "UTC getter로
// 읽으면 한국 벽시계 값이 나오도록 9시간 밀어둔 값"이다. 그 필드를
// getUTCFullYear()/getUTCMonth()/getUTCDate() 등으로 뽑아서
// new Date(y, m, d) 같은 로컬 산술의 시작값으로만 쓴다 — 그 이후의 산술은
// 같은 프로세스 안에서 구성·해석이 다 로컬 타임존으로 일관되게 이뤄지므로
// 서버가 어느 타임존이든 결과가 달라지지 않는다.
export function nowInKst(now: Date = new Date()): Date {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function todayKstStr(now: Date = new Date()): string {
  const kst = nowInKst(now);
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}`;
}

// 오늘(한국 기준)에서 n일 뒤(음수면 전) 날짜 YYYY-MM-DD — "최근 30일" 같은 기준일 계산용.
export function kstDateStrOffset(days: number, now: Date = new Date()): string {
  return todayKstStr(new Date(now.getTime() + days * 86_400_000));
}

// 임의의 Date(주로 now에서 며칠 더한 값)를 한국 기준 YYYY-MM-DD 문자열로
// 바꾼다. 예: 마감 3일 이내 할일을 구할 때 "3일 뒤"를 한국 기준으로 정확히
// 표기해야 한다.
export function toKstDateStr(date: Date): string {
  return todayKstStr(date);
}

// tenant_monthly_usage(increment_tenant_email_usage RPC가 쓰는
// to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')와 같은 값)를
// 조회할 때 쓰는 "이번 달" 키 — todayKstStr()의 앞 7자리와 같다.
export function currentKstYearMonth(now: Date = new Date()): string {
  return todayKstStr(now).slice(0, 7);
}

// ── 화면 표시용 날짜·시각 (항상 한국 시간) ──────────────────────────────
// 서버(UTC)와 브라우저(KST)가 같은 시각을 서로 다르게 찍으면 KST 00~09시에 날짜가 하루 다르고,
// 새로고침마다 hydration 불일치 경고가 난다. 화면에 날짜/시각을 찍을 때는 toLocale*String("ko-KR")을
// 직접 쓰지 말고 아래 함수를 쓴다(check-kst-display.mjs 가 lint에서 막는다).
type KstInput = Date | string | number;

export function formatKstDate(value: KstInput = new Date(), options?: Intl.DateTimeFormatOptions): string {
  return new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", ...options });
}

/** 목록·카드·패널의 날짜 표시 — "26.11.18"(YY.MM.DD, 한국 시간). 공식 문서(인쇄물·세금계산서·엑셀)는 4자리 년도 그대로 formatKstDate 를 쓴다. 값이 비었거나 날짜가 아니면 "-". */
export function formatShortDate(value: KstInput | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); // YYYY-MM-DD
  return `${p.slice(2, 4)}.${p.slice(5, 7)}.${p.slice(8, 10)}`;
}

export function formatKstDateTime(value: KstInput = new Date(), options?: Intl.DateTimeFormatOptions): string {
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", ...options });
}

export function formatKstTime(value: KstInput = new Date(), options?: Intl.DateTimeFormatOptions): string {
  return new Date(value).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", ...options });
}

/** 지금부터 n일 전의 시각(ISO) — 최근 n일 집계 조건용. 서버 컴포넌트에서 Date.now 를 직접 부르지 않게 함수로 둔다. */
export function isoDaysAgo(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

/** YYYY-MM-DD 이면서 실제로 있는 날짜인가 — Date.parse 는 2025-02-31 같은 날짜를 3월 3일로 받아들여 통과시킨다(감사에서 발견). */
export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
