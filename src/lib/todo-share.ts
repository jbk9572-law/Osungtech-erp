// 할일 목록 → 공유 이미지·글 재료. 거래처 발주를 할일에 적어 두고 체크해서 그대로 공유하는 용도.
// 전표 공유와 같은 모양(share-model)으로 만들어서 이미지·글·미리보기(체크로 고르기)를 그대로 쓴다.
import { formatNumber } from "@/lib/format-number";
import { sortShareEntries, type ShareEntry, type ShareModel } from "@/lib/share-model";

export type TodoShareItem = { name: string; spec: string; lot: string; quantity: number; unit: string };
export type TodoShareRow = { id: string; date: string; party: string; done: boolean; items: TodoShareItem[] };

export function buildTodoShareModel(rows: readonly TodoShareRow[], today: string): ShareModel {
  const entries: ShareEntry[] = rows
    .filter((r) => r.items.length > 0)
    .map((r) => ({
      date: r.date, // YYYY-MM-DD — 날짜 띠·정렬이 읽을 수 있는 모양이다. 기한이 없는 할일은 빈 글자(맨 앞 "이월" 자리)
      party: r.party,
      docNo: "",
      extras: [],
      // 처음 열었을 때는 아직 안 끝난 할일만 체크해 둔다(끝난 것은 필요하면 직접 체크)
      include: !r.done,
      items: r.items.map((it) => ({
        name: it.name,
        spec: it.spec,
        lot: it.lot,
        qty: `${formatNumber(it.quantity)}${it.unit ? ` ${it.unit}` : ""}`,
        price: "",
        amount: "",
        tax: "",
        remark: "",
        include: true,
      })),
    }));
  return { title: "할일", today: today.replace(/-/g, "."), roles: ["name", "spec", "lot", "qty"], entries: sortShareEntries(entries), recognized: true };
}
