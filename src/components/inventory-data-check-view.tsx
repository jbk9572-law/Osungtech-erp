"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { FormMessage, type FormState } from "@/components/form-message";
import { GridBadge } from "@/components/grid/badge";
import { PageGuide } from "@/components/erp/page-guide";
import {
  MobileDetailSheet,
  SheetCard,
} from "@/components/grid/mobile-detail-sheet";
import { formatNumber } from "@/lib/format-number";
import { isDeletedOrderRemnant, rowLinks, rowText } from "@/lib/data-check-row-text";
import { formatKstDateTime } from "@/lib/kst-date";
import {
  ackDataCheckRows,
  fixOrderDateMismatches,
  fixOrphanOrderTransactions,
  recalculateAndRecheck,
  setDataCheckItemOff,
  runDataChecks,
} from "@/app/(dashboard)/inventory/data-check/actions";

export type CheckSummary = {
  key: string;
  label: string;
  severity: "error" | "info";
  target: number;
  count: number;
  /** 사람이 [확인함]으로 건수에서 뺀 줄 수(옛 이력에는 없다) */
  acked?: number;
  /** [이 항목 끄기]로 점검에서 뺀 항목 */
  off?: boolean;
};
export type CheckDetail = {
  key: string;
  severity: "error" | "info";
  product_id: string | null;
  warehouse_id: string | null;
  ref_id: string | null;
  label: string;
  expected: number | null;
  actual: number | null;
  detail: string | null;
};
export type CheckRun = {
  id: string;
  runAt: string;
  triggerKind: "auto" | "manual" | "fix";
  runByName: string | null;
  durationMs: number;
  checkCount: number;
  problemCount: number;
  infoCount: number;
  summary: CheckSummary[];
  details: CheckDetail[];
};
export type CheckHistoryRow = {
  id: string;
  runAt: string;
  kindLabel: string;
  checkCount: number;
  problemCount: number;
  infoCount: number;
  note: string | null;
};

// 항목마다 "무슨 뜻인지"와 눌러서 할 수 있는 조치. 날짜·재고 합계 두 가지만 버튼으로 고치고 나머지는 사람이 판단한다(자동으로 고치면 더 큰 문제가 될 수 있어서).
const HELP: Record<
  string,
  { meaning: string; fix?: "dates" | "cache" | "orphan"; hint?: string }
> = {
  cache_vs_ledger: {
    meaning: "화면에 보이는 저장 재고가 입출고 기록을 전부 더한 값과 다릅니다.",
    fix: "cache",
  },
  order_date: {
    meaning:
      "수정·삭제로 생긴 되돌림 기록의 날짜가 원래 전표 날짜와 달라, 입출고내역의 순서와 잔량이 틀어질 수 있습니다.",
    fix: "dates",
  },
  order_net: {
    meaning: "전표 수량과 그 전표에 딸린 입출고 기록의 합이 맞지 않습니다. '삭제된 전표'는 전표를 지웠는데 입출고 기록이 남은 옛 데이터라 전표를 열 수 없습니다.",
    hint: "살아 있는 전표는 전표를 열어 수량을 확인하고, 필요하면 한 번 수정해 저장하면 기록이 다시 만들어집니다.",
    fix: "orphan",
  },
  fifo_layer: {
    meaning:
      "입고분의 남은 수량이 (입고 수량 − 출고에 쓴 수량)과 다릅니다. 원가(선입선출) 계산에 영향이 있습니다.",
    hint: "해당 매입 전표와 그 입고분을 쓴 매출을 확인해 주세요.",
  },
  fifo_overuse: {
    meaning: "한 출고 줄이 쓴 입고분의 합이 그 줄의 출고 수량보다 많습니다.",
    hint: "해당 매출 전표를 열어 확인해 주세요.",
  },
  transfer_net: {
    meaning: "창고 이동의 출발·도착 기록 합이 0이 아닙니다.",
    hint: "창고 화면의 이동 이력에서 해당 이동을 확인해 주세요.",
  },
  negative_stock: {
    meaning:
      "재고가 0보다 작은 품목입니다(마이너스 허용 회사에서는 정상일 수 있어 '참고'로만 알려드립니다).",
  },
  pending_future: {
    meaning:
      "날짜가 아직 안 된 입출고(예정분)가 있어 '재고수량'과 '실재고'가 다르게 보이는 품목입니다. 오류가 아닙니다.",
  },
  invoice_total: {
    meaning: "세금계산서의 공급가액 + 세액이 합계 금액과 다릅니다.",
    hint: "해당 세금계산서(매출 상세의 세금계산서 또는 받은 세금계산서)를 열어 금액을 확인해 주세요.",
  },
  invoice_items: {
    meaning: "발행한 세금계산서의 금액이 품목 줄 금액의 합과 다릅니다.",
    hint: "해당 매출의 세금계산서를 열어 품목 줄과 합계를 확인해 주세요.",
  },
  invoice_vs_order: {
    meaning:
      "발행한 세금계산서의 공급가액이 그 매출 전표의 품목 합계와 다릅니다. 계산서를 발행한 뒤 전표를 고쳤다면 수정발행이 필요할 수 있습니다(오류가 아닌 '참고').",
  },
  payment_sign: {
    meaning:
      "0원 이하로 입력된 수금·지급 기록입니다. 환불·정정이면 정상이고, 입력 실수일 수도 있어 '참고'로만 알려드립니다.",
  },
  item_quantity: {
    meaning:
      "수량이 0 이하인 품목 줄입니다. 입력 실수일 수 있어 '참고'로만 알려드립니다.",
  },
  order_no_tx: {
    meaning:
      "입출고 기록이 하나도 없는 전표입니다. 직납(재고를 거치지 않는 전표)이나 재고를 쓰지 않는 회사의 전표라면 정상입니다. 그렇지 않다면 입출고 기록이 빠진 것입니다(오류가 아닌 '참고').",
    hint: "재고에 반영돼야 하는 전표인데 기록이 없다면, 그 전표를 한 번 열어 수정 저장하면 기록이 다시 만들어집니다.",
  },
  fifo_layer_empty: {
    meaning:
      "입고는 했는데 원가 계산용 기록(남은 수량)이 비어 있는 건입니다. 직납·이관분이면 정상이라 오류가 아니라 '참고'로만 알려 드립니다.",
    hint: "원가(입고단가)를 쓰지 않는 회사면 무시해도 됩니다. 나중에 이 전표에 단가를 넣어 수정하려면 '이미 소진됨'으로 막힐 수 있다는 점만 알아 두세요.",
  },
  stock_timeline_negative: {
    meaning:
      "오늘 이후 어느 날 예상 재고가 0 미만이 되는 품목·창고입니다. 아직 안 들어온 입고 예정분을 믿고 판매했거나, 입고 날짜를 뒤로 미룬 경우입니다. 입고 전 판매를 일부러 하는 회사라면 정상입니다(오류가 아닌 '참고').",
    hint: "해당 품목의 입고 예정일·수량이 맞는지, 판매 날짜가 입고보다 앞서지 않았는지 확인하세요. 입고가 이미 도착했다면 입고 전표 날짜를 실제 날짜로 고치면 됩니다.",
  },
  cost_zero: {
    meaning:
      "매출에 팔린 적이 있는데 품목 원가가 0원입니다. 원가가 없으면 매출이익이 실제보다 크게 보입니다. 용역·서비스·무상 제공 품목이거나 원가를 쓰지 않는 회사라면 정상입니다(오류가 아닌 '참고').",
    hint: "원가를 관리하는 품목이라면 품목 관리에서 원가를 넣어 주세요. 원가를 쓰지 않는다면 무시해도 됩니다. 표의 숫자는 그 품목의 매출 줄 수입니다.",
  },
  direct_group_orphan: {
    meaning:
      "직납(매입+매출 동시등록)으로 만든 두 전표 중 한쪽만 남아 있습니다. 한쪽만 지웠다면 의도한 것일 수 있어 오류가 아닌 '참고'로만 알려드립니다.",
    hint: "둘 다 지우려던 거라면 남은 전표에서 삭제하세요. 의도한 거라면 무시해도 됩니다.",
  },
  future_adjustment: {
    meaning:
      "수기 재고조정·실사·모조지 자동반영 기록의 날짜가 오늘 이후입니다. 이런 기록은 입력한 날짜로만 남아야 하며 '예정'이 될 수 없습니다. 있으면 예정 입고/출고와 재고 합계가 어긋납니다.",
    hint: "해당 품목의 입출고내역에서 그 기록을 확인하고 플랫폼 운영자에게 알려 주세요(직접 DB 수정·가져오기로 생긴 값일 수 있습니다).",
  },
  tenant_mix: {
    meaning:
      "다른 회사 품목·거래처·창고가 우리 회사의 전표·기록에 연결돼 있습니다. 보안과 관련된 문제라 바로 알려주세요.",
    hint: "즉시 플랫폼 운영자에게 알려 주세요.",
  },
};

// 오류가 아닌 "참고" 항목만 [확인함]·[끄기]가 된다(DB 함수 data_check_ackable_keys 와 같은 목록 — 서버가 다시 막는다).
const ACKABLE_KEYS = new Set([
  "negative_stock", "pending_future", "invoice_vs_order", "payment_sign", "item_quantity",
  "order_no_tx", "fifo_layer_empty", "direct_group_orphan", "stock_timeline_negative", "cost_zero",
]);
const rowKeyOf = (d: CheckDetail) => `${d.product_id ?? ""}|${d.warehouse_id ?? ""}|${d.ref_id ?? ""}`;

const SHORT_TIME = {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
} as const;
const KIND_LABEL: Record<string, string> = {
  auto: "자동",
  manual: "수동",
  fix: "바로잡기",
};

function toneOf(s: CheckSummary): "ok" | "danger" | "warn" {
  if (s.count === 0) return "ok";
  return s.severity === "error" ? "danger" : "warn";
}
const STATE_LABEL = { ok: "정상", danger: "문제", warn: "참고" } as const;

export function ActionButton({
  action,
  label,
  pendingLabel,
  primary,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  label: string;
  pendingLabel: string;
  primary?: boolean;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    undefined,
  );
  return (
    <form
      action={formAction}
      className="erp-u-flex erp-u-col erp-u-items-start erp-u-gap-6"
    >
      <button
        type="submit"
        disabled={pending}
        className={primary ? "erp-btn erp-btn-primary" : "erp-btn"}
      >
        {pending ? pendingLabel : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

// 삭제된 전표에 남은 입출고 기록 정리 — 재고(저장 재고)가 바뀌므로 확인 창을 한 번 거친다.
function OrphanFixButton({ onDone }: { onDone: (msg: { error?: string; success?: string }) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="erp-btn" onClick={() => setOpen(true)}>
        재고도 되돌리기 (고급)
      </button>
      {open && (
        <ConfirmDialog
          title="삭제된 전표에 남은 기록을 정리할까요?"
          body="삭제된 전표에 남아 있는 입출고 기록마다 되돌림 기록을 더해 합을 0으로 맞춥니다. 기록은 지우지 않고, 해당 품목의 현재 재고가 그만큼 바뀝니다(전표를 지울 때 못 돌려놓은 수량이 돌아옵니다). 그 재고가 이미 쓰여 되돌리면 모자라는 건은 건너뜁니다. 이미 재고실사로 수량을 맞춰 둔 품목이라면 실제 재고와 어긋날 수 있으니 먼저 해당 입출고내역을 확인해 주세요."
          confirmLabel="정리하기"
          onConfirm={async () => {
            const r = await fixOrphanOrderTransactions(undefined, new FormData());
            if (r?.error) throw new Error(r.error);
            onDone({ success: r?.success });
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function InventoryDataCheckView({
  run,
  history,
  isAdmin,
}: {
  run: CheckRun | null;
  history: CheckHistoryRow[];
  isAdmin: boolean;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ error?: string; success?: string } | null>(null);
  const [acking, startAck] = useTransition();
  const pick = (key: string) => {
    setActiveKey(key);
    setSelected(new Set());
    setNote(null);
  };
  const summary = run?.summary ?? [];
  const active = summary.find((s) => s.key === activeKey) ?? null;
  const rows =
    run && active ? run.details.filter((d) => d.key === active.key) : [];
  const help = active ? HELP[active.key] : null;
  // 확인함이 되는 줄 — 참고 항목의 모든 줄, 그리고 오류 항목 중 "삭제된 전표에 남은 기록"(재고가 이미 그 기록을 반영해 맞게 쓰이고 있을 수 있어서).
  // 살아 있는 전표의 수량 불일치 같은 나머지 오류는 숨길 수 없다(DB 함수도 같은 규칙으로 막는다).
  const canAckRow = (d: CheckDetail) => isAdmin && (ACKABLE_KEYS.has(d.key) || isDeletedOrderRemnant(d));
  const canAck = !!active && rows.some(canAckRow);
  const needsReason = active?.key === "order_net";
  const [reason, setReason] = useState("");
  const allRowKeys = rows.filter(canAckRow).map(rowKeyOf);
  const runAck = (fn: () => Promise<{ error?: string; success?: string }>) =>
    startAck(async () => {
      const r = await fn();
      setNote(r);
      if (!r.error) setSelected(new Set());
    });
  const itemsChecked = summary.length;
  const sorted = [...summary].sort(
    (x, y) =>
      Number(y.count > 0) - Number(x.count > 0) ||
      (x.severity === "error" ? 0 : 1) - (y.severity === "error" ? 0 : 1),
  );
  const [sheetOpen, setSheetOpen] = useState(false);

  const panel = (
    <>
      {!active || !help ? (
        <p className="erp-detail-side-empty">
          왼쪽 표에서 항목을 고르면 어긋난 곳과 조치를 보여줍니다.
        </p>
      ) : (
        <>
          <div className="erp-detail-side-hero">
            <div className="erp-detail-side-chips">
              <GridBadge tone={toneOf(active)}>
                {STATE_LABEL[toneOf(active)]}
              </GridBadge>
            </div>
            <b className="erp-detail-side-title">{active.label}</b>
            <span className="erp-detail-side-date">
              대상 {formatNumber(active.target)} · {active.count}건
            </span>
          </div>
          <div className="erp-detail-side-sec">
            <h4>무슨 뜻인가요?</h4>
            <p className="erp-detail-side-note">{help.meaning}</p>
          </div>
          {active.count === 0 ? (
            <div className="erp-detail-side-sec">
              <p className="erp-detail-side-note">
                이 항목은 어긋난 것이 없습니다.
              </p>
            </div>
          ) : (
            <div className="erp-detail-side-sec">
              <h4>
                어긋난 곳{" "}
                {rows.length < active.count
                  ? `(앞 ${rows.length}건만 표시)`
                  : ""}
              </h4>
              {rows.map((d, i) => {
                const ackable = canAckRow(d);
                return (
                  <div
                    key={`${d.ref_id ?? d.product_id}-${i}`}
                    className="erp-detail-side-sec"
                  >
                    {ackable ? (
                      <label className="erp-u-flex erp-u-items-center erp-u-gap-6">
                        <input
                          type="checkbox"
                          checked={selected.has(rowKeyOf(d))}
                          onChange={(e) =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(rowKeyOf(d));
                              else next.delete(rowKeyOf(d));
                              return next;
                            })
                          }
                        />
                        <b>{d.label}</b>
                      </label>
                    ) : (
                      <b>{d.label}</b>
                    )}
                    <p className="erp-detail-side-note">{rowText(d)}</p>
                    <div className="erp-price-edit-foot-actions">
                      {rowLinks(d).map((l) => (
                        <Link key={l.href} href={l.href} className="erp-btn erp-btn-sm">
                          {l.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {canAck && active.count > 0 && (
            <div className="erp-detail-side-sec">
              <p className="erp-detail-side-note">
                {needsReason
                  ? "전표를 지울 때 입출고 기록이 남은 옛 건입니다. 지금 재고가 이미 맞게 쓰이고 있다면 [확인함]을 누르세요 — 재고 수량은 바뀌지 않고 이 목록에서만 빠집니다. 나중에 이 전표의 남은 수량이 달라지거나 새로 생긴 건은 다시 문제로 알려 드립니다. 사유를 꼭 적어 주세요."
                  : "확인한 줄은 숫자에서 빠지고, 나중에 새로 생긴 건만 다시 알려 드립니다. 이 항목이 우리 회사에 해당 없으면 [이 항목 끄기]를 누르세요."}
              </p>
              <label className="erp-u-flex erp-u-items-center erp-u-gap-6">
                <input
                  type="checkbox"
                  checked={allRowKeys.length > 0 && selected.size === allRowKeys.length}
                  onChange={(e) => setSelected(e.target.checked ? new Set(allRowKeys) : new Set())}
                />
                <span>확인할 수 있는 {allRowKeys.length}건 모두 선택</span>
              </label>
              {needsReason && (
                <input className="erp-input erp-u-w-full" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="확인한 사유 (예: 재고실사로 현재 재고가 맞음)" aria-label="확인한 사유" />
              )}
              <div className="erp-price-edit-foot-actions">
                {ACKABLE_KEYS.has(active.key) && (
                  <button type="button" className="erp-btn" disabled={acking} onClick={() => runAck(() => setDataCheckItemOff(active.key, true))}>
                    이 항목 끄기
                  </button>
                )}
                <button
                  type="button"
                  className="erp-btn erp-btn-primary"
                  disabled={acking || selected.size === 0 || (needsReason && reason.trim().length < 2)}
                  onClick={() =>
                    runAck(() =>
                      ackDataCheckRows(
                        active.key,
                        rows.filter((d) => selected.has(rowKeyOf(d))).map((d) => ({ product_id: d.product_id, warehouse_id: d.warehouse_id, ref_id: d.ref_id })),
                        needsReason ? reason : null,
                      ),
                    )
                  }
                >
                  {acking ? "처리 중…" : needsReason ? `${selected.size}건 확인함 (재고 그대로)` : `${selected.size}건 확인함`}
                </button>
              </div>
            </div>
          )}
          {isAdmin && (ACKABLE_KEYS.has(active.key) || active.key === "order_net") && ((active.acked ?? 0) > 0 || active.off) && (
            <div className="erp-detail-side-sec">
              <p className="erp-detail-side-note">
                {active.off ? "이 항목은 꺼져 있어 점검하지 않습니다." : `확인함으로 뺀 ${active.acked}건이 있습니다.`}
              </p>
              <button
                type="button"
                className="erp-btn"
                disabled={acking}
                onClick={() => runAck(() => setDataCheckItemOff(active.key, false))}
              >
                {active.off ? "다시 켜기" : "확인함 모두 취소"}
              </button>
            </div>
          )}
          {note && (
            <div className="erp-detail-side-sec">
              <FormMessage state={note} />
            </div>
          )}
          {active.count > 0 && (
            <>
              <div className="erp-detail-side-sec">
                {help.fix === "dates" && (
                  <p className="erp-detail-side-note">
                    수량·금액·현재 재고는 그대로이고, 입출고내역의 순서와 잔량
                    표시만 바로잡힙니다. 이전 날짜는 이력에 남습니다.
                  </p>
                )}
                {help.fix && !isAdmin && (
                  <p className="erp-detail-side-note">
                    바로잡기는 관리자만 할 수 있습니다. 관리자에게 알려 주세요.
                  </p>
                )}
                {!help.fix && help.hint && (
                  <p className="erp-detail-side-note">{help.hint}</p>
                )}
              </div>
              {isAdmin && help.fix && (
                <div className="erp-detail-side-actions">
                  {help.fix === "dates" && (
                    <ActionButton
                      action={fixOrderDateMismatches}
                      label={`날짜 바로잡기 (${active.count}건)`}
                      pendingLabel="바로잡는 중…"
                      primary
                    />
                  )}
                  {help.fix === "orphan" && rows.some((d) => d.detail?.includes("삭제된 전표")) && (
                    <OrphanFixButton onDone={setNote} />
                  )}
                  {help.fix === "cache" && (
                    <ActionButton
                      action={recalculateAndRecheck}
                      label="저장 재고를 기록 합계에 맞추기"
                      pendingLabel="맞추는 중…"
                      primary
                    />
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );

  return (
    <>
      <div className="erp-kpi-row">
        <div className="erp-hero-card">
          <div className="erp-hero-label">마지막 검사</div>
          <div className="erp-hero-value">
            {run ? formatKstDateTime(run.runAt, SHORT_TIME) : "-"}
          </div>
          <div className="erp-hero-sub">
            {run
              ? `${KIND_LABEL[run.triggerKind]}${run.runByName ? ` · ${run.runByName}` : ""} · ${(run.durationMs / 1000).toFixed(1)}초`
              : "아직 검사한 적이 없습니다"}
          </div>
        </div>
        <div className="erp-hero-card">
          <div className="erp-hero-label">검사 항목</div>
          <div className="erp-hero-value">{itemsChecked}개</div>
          <div className="erp-hero-sub">
            {run
              ? `${formatNumber(summary.find((s) => s.key === "cache_vs_ledger")?.target ?? 0)}개 (품목·창고) 재고`
              : "-"}
          </div>
        </div>
        <div
          className="erp-hero-card"
          style={
            run && run.problemCount > 0
              ? { borderLeftColor: "var(--erp-danger)" }
              : undefined
          }
        >
          <div className="erp-hero-label">문제</div>
          <div
            className={`erp-hero-value${run && run.problemCount > 0 ? " erp-u-danger" : ""}`}
          >
            {run ? `${run.problemCount}건` : "-"}
          </div>
          <div className="erp-hero-sub">
            {run
              ? `${summary.filter((s) => s.severity === "error" && s.count > 0).length}개 항목`
              : ""}
          </div>
        </div>
        <div className="erp-hero-card">
          <div className="erp-hero-label">참고</div>
          <div className="erp-hero-value">
            {run ? `${run.infoCount}건` : "-"}
          </div>
          <div className="erp-hero-sub">오류는 아니지만 알아둘 것</div>
        </div>
      </div>

      <div className="erp-toolbar">
        <ActionButton
          action={runDataChecks}
          label="지금 검사"
          pendingLabel="검사 중…"
          primary
        />
      </div>

      {!run ? (
        <p className="erp-grid-empty">
          아직 검사 결과가 없습니다. [지금 검사]를 눌러 주세요. 매일 새벽에도
          자동으로 검사합니다.
        </p>
      ) : (
        <div className="erp-master-detail">
          <div className="erp-master-detail-main">
            {run.problemCount === 0 && (
              <PageGuide tone="success">
                <b>문제 없음</b> — {summary.length}개 항목을 검사했고 어긋난
                것이 없습니다. 아래 표에서 무엇을 봤는지 확인할 수 있습니다.
              </PageGuide>
            )}
            <div className="erp-grid-wrap has-card-view erp-sheet">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>상태</th>
                    <th>검사 항목</th>
                    <th className="num">검사 대상</th>
                    <th className="num">건수</th>
                    <th className="num">확인함</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((s) => {
                    const tone = toneOf(s);
                    return (
                      <tr
                        key={s.key}
                        className={
                          activeKey === s.key ? "master-active" : undefined
                        }
                        onClick={() => pick(s.key)}
                      >
                        <td>
                          <GridBadge tone={tone}>{STATE_LABEL[tone]}</GridBadge>
                        </td>
                        <td>{s.label}</td>
                        <td className="num">{formatNumber(s.target)}</td>
                        <td className="num">
                          {s.count > 0 ? <b>{formatNumber(s.count)}</b> : "0"}
                        </td>
                        <td className="num erp-u-muted">{s.off ? "끔" : (s.acked ?? 0) > 0 ? formatNumber(s.acked ?? 0) : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="erp-row-card-list">
              {sorted.map((s) => {
                const tone = toneOf(s);
                return (
                  <SheetCard
                    key={s.key}
                    href="/inventory/data-check"
                    onOpen={() => {
                      pick(s.key);
                      setSheetOpen(true);
                    }}
                  >
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">{s.label}</span>
                    </div>
                    <div className="erp-row-card-foot">
                      <GridBadge tone={tone}>{STATE_LABEL[tone]}</GridBadge>
                      <span className="erp-u-muted erp-u-text-compact">
                        대상 {formatNumber(s.target)} · {s.count}건
                      </span>
                    </div>
                  </SheetCard>
                );
              })}
            </div>

            {history.length > 0 && (
              <div className="erp-u-mt-16">
                <div className="erp-u-bold erp-u-mb-8">검사 이력</div>
                <div className="erp-grid-wrap erp-sheet">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        <th>시각</th>
                        <th>실행</th>
                        <th className="num">항목</th>
                        <th className="num">문제</th>
                        <th className="num">참고</th>
                        <th>조치</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td>{formatKstDateTime(h.runAt, SHORT_TIME)}</td>
                          <td>{h.kindLabel}</td>
                          <td className="num">{h.checkCount || "-"}</td>
                          <td className="num">
                            {h.checkCount ? h.problemCount : "-"}
                          </td>
                          <td className="num">
                            {h.checkCount ? h.infoCount : "-"}
                          </td>
                          <td className="erp-u-muted">{h.note ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <aside className="erp-detail-side" aria-label="점검 항목 상세">
            {panel}
          </aside>
        </div>
      )}
      {sheetOpen && active && (
        <MobileDetailSheet onClose={() => setSheetOpen(false)}>
          {panel}
        </MobileDetailSheet>
      )}
    </>
  );
}
