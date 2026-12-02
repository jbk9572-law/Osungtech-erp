// 판매 입력 화면의 "저장 전 영향 미리보기" — DB 의 재고 시간축 검사(마이그레이션 301)와 같은 규칙을 화면에서 미리 계산한다.
//   규칙: 이 판매(수량 qty, 날짜 date)를 저장했을 때, 그 날짜(과거면 오늘) 이후 어느 날이든 예상 재고가 0 아래로 내려가면 부족이다.
//   미래 날짜 입고는 그날이 되어야 재고로 치고, 약속된 미래 판매는 그 날짜부터 재고를 줄인다.
// 필요한 자료는 작다: 창고별 "총 재고(inventory.quantity, 모든 날짜 포함)"와 "오늘 이후 날짜의 입출고 순변화(미래 기록)"만 있으면 된다.
// 수정 화면에서는 이 전표가 이미 반영돼 있으므로 원래 수량·날짜의 효과를 빼고(되돌리고) 새 값을 넣어 계산한다.

export type FuturePoint = { date: string; delta: number };
/** 품목 → 창고 → 오늘 이후 날짜별 순변화 */
export type FutureStock = Record<string, Record<string, FuturePoint[]>>;

type Args = {
  /** 이 품목·창고의 저장 재고(모든 날짜 포함 = inventory.quantity) */
  totalQty: number;
  /** 이 품목·창고의 오늘 이후(오늘 제외) 날짜별 순변화 — 이 전표(수정 중이면 원래 값)의 기록도 들어 있다 */
  points: readonly FuturePoint[];
  /** 오늘(KST, YYYY-MM-DD) */
  today: string;
  /** 저장하려는 판매 날짜와 수량 */
  date: string;
  qty: number;
  /** 수정 중인 전표의 원래 날짜·수량(이 전표가 이미 반영돼 있어서 먼저 되돌린다). 새 전표면 생략 */
  originalDate?: string;
  originalQty?: number;
};

/** 어느 날이든 날짜 문자열 비교는 사전순이 곧 시간순이다(YYYY-MM-DD). 오늘보다 이전이면 오늘로 본다. */
const eff = (d: string, today: string) => (d < today ? today : d);

/**
 * 일반형: "기록을 이렇게 바꾸면" 어느 날 예상 재고가 0 아래로 내려가는가. changes 는 (날짜, 부호 있는 변화량) 목록 — 새 기록은 +/−, 지우거나 줄이는 기록은 반대 부호.
 * from 은 검사를 시작할 날짜(DB 규칙: 재고를 줄이는 기록의 날짜, 과거면 오늘). 그 날짜 이후 모든 시점의 예상 재고 최저점이 0 미만이면 {short, date}.
 */
export function shortfallAfterChanges(a: { totalQty: number; points: readonly FuturePoint[]; today: string; changes: readonly FuturePoint[]; from: string }): { short: number; date: string } | null {
  const futureSum = a.points.reduce((s, p) => s + p.delta, 0);
  const base = a.totalQty - futureSum; // 오늘 끝 시점의 재고(오늘 이전 기록 포함, 미래 기록 제외)
  const events: FuturePoint[] = a.points.filter((p) => p.date > a.today).map((p) => ({ date: p.date, delta: p.delta }));
  for (const c of a.changes) if (c.delta) events.push({ date: eff(c.date, a.today), delta: c.delta });
  const from = eff(a.from, a.today);
  // from 이후 검사 시점: from 자체 + 그 뒤의 모든 이벤트 날짜
  const checkDates = [...new Set([from, ...events.map((e) => e.date).filter((d) => d > from)])].sort();
  let worst: { qty: number; date: string } | null = null;
  for (const t of checkDates) {
    let s = base;
    for (const e of events) if (e.date <= t) s += e.delta;
    if (!worst || s < worst.qty) worst = { qty: s, date: t };
  }
  return worst && worst.qty < 0 ? { short: -worst.qty, date: worst.date } : null;
}

/** 부족하면 {short(부족 수량, 양수), date(가장 부족한 날짜)}, 괜찮으면 null. (판매 한 건을 저장할 때) */
export function projectedShortfall(a: Args): { short: number; date: string } | null {
  if (!(a.qty > 0)) return null;
  const changes: FuturePoint[] = [{ date: a.date, delta: -a.qty }];
  if (a.originalQty && a.originalDate) changes.push({ date: a.originalDate, delta: a.originalQty });
  return shortfallAfterChanges({ totalQty: a.totalQty, points: a.points, today: a.today, changes, from: a.date });
}

/** 서버가 읽어 온 미래 기록(품목·창고·날짜·부호 있는 수량)을 품목 → 창고 → 날짜별 순변화로 묶는다. */
export function groupFuturePoints(rows: readonly { product_id: string; warehouse_id: string | null; type: string; quantity: number | string; transaction_date: string }[]): FutureStock {
  const sums = new Map<string, number>();
  for (const r of rows) {
    const delta = r.type === "out" ? -Math.abs(Number(r.quantity)) : Number(r.quantity);
    if (!delta) continue;
    const key = `${r.product_id}\u0000${r.warehouse_id ?? ""}\u0000${r.transaction_date}`;
    sums.set(key, (sums.get(key) ?? 0) + delta);
  }
  const out: FutureStock = {};
  for (const [key, delta] of sums) {
    if (!delta) continue;
    const [product, warehouse, date] = key.split("\u0000");
    ((out[product] ??= {})[warehouse] ??= []).push({ date, delta });
  }
  for (const byWh of Object.values(out)) for (const list of Object.values(byWh)) list.sort((a, b) => (a.date < b.date ? -1 : 1));
  return out;
}

type ShortageProduct = { id: string; name: string; unit?: string | null; stock?: number | null; parent_product_id?: string | null };

/** 판매 입력 화면의 부족 경고 목록. futureStock 이 있으면 날짜 시점 예상 재고로, 없으면 fallbackShort(예전 방식: 저장 재고와 단순 비교)로 계산한다. */
export function saleStockShortages(a: {
  qtyByProduct: ReadonlyMap<string, number>;
  products: readonly ShortageProduct[];
  originalQtyByProduct: ReadonlyMap<string, number>;
  warehouseId: string;
  orderDate: string;
  originalDate?: string;
  futureStock?: FutureStock;
  todayKst?: string;
  fallbackShort: (stock: number, originalQty: number, qty: number) => number;
}): { name: string; short: number; unit: string; date?: string }[] {
  return [...a.qtyByProduct].flatMap(([pid, qty]) => {
    const p = a.products.find((x) => x.id === pid);
    if (!p) return [];
    const unit = p.unit ?? "";
    if (a.futureStock && a.todayKst) {
      // 파생 SKU 는 모품목 하나에서만 재고 기록이 쌓인다(resolveEffectiveInventory) — 미래 기록도 모품목 것을 본다.
      const ledgerId = p.parent_product_id ?? pid;
      const r = projectedShortfall({
        totalQty: p.stock ?? 0,
        points: a.futureStock[ledgerId]?.[a.warehouseId] ?? [],
        today: a.todayKst,
        date: a.orderDate,
        qty,
        originalQty: a.originalQtyByProduct.get(pid),
        originalDate: a.originalDate,
      });
      return r ? [{ name: p.name, short: r.short, unit, date: r.date }] : [];
    }
    const short = a.fallbackShort(p.stock ?? 0, a.originalQtyByProduct.get(pid) ?? 0, qty);
    return short > 0 ? [{ name: p.name, short, unit }] : [];
  });
}
