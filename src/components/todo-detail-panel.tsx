import { FormulaMark } from "@/components/grid/formula-mark";
import { loadInputFormulas } from "@/lib/input-formulas-server";
import { attachFormulaRows } from "@/lib/item-formulas";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { TodoCompleteButton } from "@/components/todo-complete-button";
import { DeleteButton } from "@/components/delete-button";
import { TodoForm, type TodoInitialItem } from "@/components/todo-form";
import { PaperCalcNavLink } from "@/modules/paper-calc/ui";
import { formatPaperCalcSizeLines, mergePaperCalcInputItems, type PaperCalcSizeRow } from "@/modules/paper-calc/public";
import { todoTypeLabel } from "@/lib/todo-flow";
import { formatKstDate, todayKstStr } from "@/lib/kst-date";
import { deleteTodo, updateTodo } from "@/app/(dashboard)/todos/actions";
import { getCurrentActor } from "@/lib/current-actor";
import { canManage } from "@/lib/can-manage";
import { GridBadge } from "@/components/grid/badge";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatNumber } from "@/lib/format-number";

// todos/page.tsx의 목록+상세 분할 화면에서, 목록 옆 패널에 이 컴포넌트를
// 그대로 렌더링한다. 모달/직접 URL 접근(todos/[id]/page.tsx)도 같은
// 컴포넌트를 쓴다.
//   mode="view"(기본 아님): 목록 옆 패널 — 읽기 전용 + [수정] 버튼(C형 모달로 열림). 수정 폼을 패널 안에 직접 넣지 않는다(개발헌법 12번 B형).
//   mode="edit": 모달/직접 URL(todos/[id]) — 작성자·관리자는 수정 폼.
export async function TodoDetailPanel({ id, mode = "edit" }: { id: string; mode?: "view" | "edit" }) {
  const supabase = await createClient();
  const [{ data: row, error }, products, { data: calcs }, suppliers, customers, actor] = await Promise.all([
    supabase
      .from("todos")
      .select(
        "id, title, memo, items, todo_type, ship_date, supplier_id, customer_id, purchase_done_at, sale_done_at, due_date, done, created_by, profiles!created_by(full_name), suppliers(name), customers(name)"
      )
      .eq("id", id)
      .maybeSingle(),
    fetchAllRows<{
      id: string;
      sku: string;
      name: string;
      spec: string | null;
      unit: string;
      base_package_qty: number | null;
      cost: number;
      price: number;
    }>((from, to) =>
      supabase
        .from("products")
        .select("id, sku, name, spec, unit, base_package_qty, cost, price")
        .order("name")
        .range(from, to),
    ),
    supabase
      .from("paper_calculations")
      .select("id, input_items, total_sheet")
      .eq("todo_id", id)
      .order("created_at", { ascending: false }),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("suppliers").select("id, name").order("name").range(from, to),
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("customers").select("id, name").order("name").range(from, to),
    ),
    getCurrentActor(supabase),
  ]);

  if (error) {
    return (
      <div className="erp-grid-empty" style={{ padding: "var(--erp-space-6)" }}>
        할 일을 불러오지 못했습니다: {error.message}
      </div>
    );
  }

  if (!row) {
    notFound();
  }

  const storedItems: TodoInitialItem[] = Array.isArray(row.items) ? (row.items as TodoInitialItem[]) : [];
  // 입력 때 쓴 계산식(fx) — 줄 값이 식의 결과와 맞는 것만 붙는다(lib/item-formulas.ts).
  const formulas = attachFormulaRows(
    storedItems.map((item) => ({ productId: item.productId, quantity: item.quantity, price: 0 })),
    await loadInputFormulas(supabase, "todo", row.id),
  );
  const items: TodoInitialItem[] = storedItems.map((item, i) => ({ ...item, quantityFormula: formulas[i].quantityFormula }));

  let paperCalcSizes: PaperCalcSizeRow[] = [];
  let paperCalcTotalSheet = 0;
  for (const calc of calcs ?? []) {
    paperCalcSizes = mergePaperCalcInputItems(paperCalcSizes, calc.input_items);
    paperCalcTotalSheet += calc.total_sheet;
  }
  const paperCalcSizeLines = formatPaperCalcSizeLines(paperCalcSizes);
  const latestCalcId = calcs?.[0]?.id;
  const allowManage = canManage(row.created_by, actor.userId, actor.isAdmin);
  const editing = mode === "edit" && allowManage;
  const overdue = !row.done && !!row.due_date && row.due_date < todayKstStr();
  const statusLabel = row.done
    ? "완료"
    : row.todo_type === "both"
      ? `진행중 (매입 ${row.purchase_done_at ? "완료" : "전"} · 매출 ${row.sale_done_at ? "완료" : "전"})`
      : "진행중";

  return (
    <>
      {mode === "edit" && (
        <div className="mb-1 erp-detail-header-row">
          <h1 className="erp-h1">{allowManage ? "수정" : "상세"}</h1>
          {allowManage && (
            <div className="erp-toolbar erp-u-mb-0">
              <DeleteButton action={deleteTodo} id={row.id} confirmMessage="이 할 일을 삭제하시겠습니까?" />
            </div>
          )}
        </div>
      )}

      <div className="erp-post-header">
        <div className="erp-u-flex erp-u-gap-s2 erp-u-mb-s3">
          <GridBadge tone="muted">{todoTypeLabel(row.todo_type, row.ship_date, row.due_date)}</GridBadge>
          {overdue && <GridBadge tone="danger">기한초과</GridBadge>}
          {row.done && <GridBadge tone="ok">완료</GridBadge>}
        </div>
        <div className="erp-post-title">{row.title}</div>
      </div>
      <div className="erp-post-body">
        <div className="erp-info-grid">
          <div className="erp-info-cell">
            <div className="erp-info-label">작성자</div>
            <div className="erp-info-value">{row.profiles?.full_name ?? "-"}</div>
          </div>
          {row.suppliers?.name && (
            <div className="erp-info-cell">
              <div className="erp-info-label">공급처</div>
              <div className="erp-info-value">{row.suppliers.name}</div>
            </div>
          )}
          {row.customers?.name && (
            <div className="erp-info-cell">
              <div className="erp-info-label">출고처</div>
              <div className="erp-info-value">{row.customers.name}</div>
            </div>
          )}
          <div className="erp-info-cell">
            <div className="erp-info-label">마감일</div>
            <div className="erp-info-value" style={overdue ? { color: "var(--erp-danger)" } : undefined}>
              {row.due_date ? formatKstDate(row.due_date) : "-"}
            </div>
          </div>
          <div className="erp-info-cell">
            <div className="erp-info-label">상태</div>
            <div className="erp-info-value">{statusLabel}</div>
          </div>
        </div>

        {paperCalcSizeLines.length > 0 && (
          <>
            <div className="erp-grid-wrap has-card-view mb-4">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>
                      모조지 계산 <GridBadge tone="muted">연결됨</GridBadge>
                    </th>
                    <th className="erp-col-xl">규격</th>
                    <th className="num erp-col-m">
                      수량
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paperCalcSizeLines.map((line, i) => {
                    const [spec, qty] = line.split(" : ");
                    return (
                      <tr key={i}>
                        <td className="erp-u-muted">ㄴ 모조지</td>
                        <td className="erp-u-muted">{spec}</td>
                        <td className="num">{qty}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="erp-u-bold" colSpan={2}>
                      합계 {formatNumber(paperCalcTotalSheet)}연
                    </td>
                    <td className="num">
                      {latestCalcId && (
                        <PaperCalcNavLink href={`/paper-calc/view/${latestCalcId}`} style={{ color: "var(--erp-text)", fontWeight: 700 }}>
                          도면 보기 →
                        </PaperCalcNavLink>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="erp-row-card-list mb-4">
              {paperCalcSizeLines.map((line, i) => {
                const [spec, qty] = line.split(" : ");
                return (
                  <div className="erp-row-card" key={i}>
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">
                        모조지 <GridBadge tone="muted">연결됨</GridBadge>
                      </span>
                    </div>
                    <dl className="erp-order-item-fields">
                      <div>
                        <dt>규격</dt>
                        <dd>{spec}</dd>
                      </div>
                      <div>
                        <dt>수량</dt>
                        <dd>{qty}</dd>
                      </div>
                    </dl>
                  </div>
                );
              })}
              <div className="erp-row-card-foot erp-u-bold">
                <span>합계 {formatNumber(paperCalcTotalSheet)}연</span>
                {latestCalcId && (
                  <PaperCalcNavLink href={`/paper-calc/view/${latestCalcId}`} style={{ color: "var(--erp-text)" }}>
                    도면 보기 →
                  </PaperCalcNavLink>
                )}
              </div>
            </div>
          </>
        )}

        {editing ? (
          <TodoForm
            action={updateTodo}
            submitLabel="수정"
            initial={{
              id: row.id,
              title: row.title,
              memo: row.memo,
              dueDate: row.due_date,
              items,
              todoType: row.todo_type,
              shipDate: row.ship_date,
              supplierId: row.supplier_id,
              customerId: row.customer_id,
            }}
            products={products ?? []}
            suppliers={suppliers ?? []}
            customers={customers ?? []}
          />
        ) : (
          <div>
            {row.due_date && (
              <p className="mb-3 text-sm erp-u-muted">
                마감일: {formatKstDate(row.due_date)}
              </p>
            )}
            {row.memo && (
              <p
                className="mb-4 erp-u-text"
                style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.7 }}
              >
                {row.memo}
              </p>
            )}
            {items.length > 0 && (
              <>
                <div className="erp-grid-wrap has-card-view erp-range-copy">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        <th>품목</th>
                        <th className="erp-col-xxl">규격</th>
                        <th className="erp-col-l">관리번호</th>
                        <th className="num erp-col-l">
                          수량
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item, i) => {
                        const product = (products ?? []).find((p) => p.id === item.productId);
                        return (
                          <tr key={i}>
                            <td>{product ? `${product.sku} · ${product.name}` : "-"}</td>
                            <td className="erp-u-muted">{item.spec || product?.spec || "-"}</td>
                            <td className="erp-u-muted">{item.lotNumber || "-"}</td>
                            <td className="num">
                              {formatNumber(item.quantity)} {product?.unit ?? ""}
                              <FormulaMark formula={item.quantityFormula} value={formatNumber(item.quantity)} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="erp-row-card-list">
                  {items.map((item, i) => {
                    const product = (products ?? []).find((p) => p.id === item.productId);
                    return (
                      <div className="erp-row-card" key={i}>
                        <div className="erp-row-card-head">
                          <span className="erp-row-card-partner">
                            {product ? `${product.sku} · ${product.name}` : "-"}
                          </span>
                        </div>
                        <dl className="erp-order-item-fields">
                          <div>
                            <dt>규격</dt>
                            <dd>{item.spec || product?.spec || "-"}</dd>
                          </div>
                          <div>
                            <dt>관리번호</dt>
                            <dd>{item.lotNumber || "-"}</dd>
                          </div>
                          <div>
                            <dt>수량</dt>
                            <dd>
                              {formatNumber(item.quantity)} {product?.unit ?? ""}
                              <FormulaMark formula={item.quantityFormula} value={formatNumber(item.quantity)} />
                            </dd>
                          </div>
                        </dl>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {mode === "view" && allowManage ? (
              <div className="erp-toolbar erp-u-mt-12">
                <TodoCompleteButton id={row.id} done={row.done} />
                <Link href={`/todos/${row.id}`} className="erp-btn erp-act-edit">
                  수정
                </Link>
                <DeleteButton action={deleteTodo} id={row.id} confirmMessage="이 할 일을 삭제하시겠습니까?" />
              </div>
            ) : (
              !allowManage && (
                <p className="mt-4 text-xs erp-u-muted">
                  본인이 등록한 할 일만 수정할 수 있습니다. (완료 체크는 누구나 할 수 있습니다.)
                </p>
              )
            )}
          </div>
        )}
      </div>
    </>
  );
}
