"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { createSale } from "@/app/(dashboard)/sales/actions";
import {
  getPurchaseItemsForDate,
  type TodayPurchaseItem,
} from "@/app/(dashboard)/purchases/actions";
import { ProductSearchSelect } from "@/components/product-search-select";
import { PartyBalanceLine } from "@/components/erp/party-balance-line";
import { PartySearchSelect } from "@/components/party-search-select";
import { NotesBanner, NoteDot, usePartyProductNotes } from "@/components/erp/notes-banner";
import { QuickAddProductSearch } from "@/components/quick-add-product-search";
import { FormMessage, type FormState } from "@/components/form-message";
import { PriceHistoryHint } from "@/components/price-history-hint";
import { NumberInput } from "@/components/number-input";
import { CustomEntryToggle, RemarkActionCells, SpecLotUnitCells } from "@/components/erp/order-form-row-cells";
import type { RowOption } from "@/components/erp/row-options";
import { QuantityWithBoxInput } from "@/components/quantity-with-box-input";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { KeyboardHintBar, ORDER_GRID_KEY_HINTS } from "@/components/erp/keyboard-hint-bar";
import { ErpSelect } from "@/components/erp/erp-select";
import { preventEnterSubmit } from "@/lib/prevent-enter-submit";
import { TodoImportPopover } from "@/components/todo-import-popover";
import { AlwaysCreditOption, CarryoverToggle, FormCheckOption, FormSaveButtons, PaymentMethodFields } from "@/components/erp/order-form-fields";
import { ResizableTh } from "@/components/grid/resizable-th";
import {
  focusSameColumnNextRow,
  focusGridArrowNav,
  focusGridRowShortcuts,
} from "@/lib/grid-enter-nav";
import {
  getOpenTodos,
  type OpenTodoSummary,
} from "@/app/(dashboard)/todos/actions";
import { DELIVERY_METHODS } from "@/lib/delivery-method";
import { fieldStateClass, VOUCHER_LABELS } from "@/lib/voucher-labels";
import { TAX_TYPES, EVIDENCE_TYPES } from "@/lib/tax-evidence-type";
import { RETURN_REASONS } from "@/lib/return-reason";
import { nextMonthLabel } from "@/lib/carryover";
import { calcOrderVat, calcVat } from "@/lib/tax";
import { buildPartyProductMap,
  buildPartyProductNoteMap,
  lookupPartyProductValue,
  getMostRecentLotNumber, refillDraftPrices } from "@/lib/party-price-lookup";
import { useKeyedRows } from "@/lib/use-keyed-rows";
import { useDraftAutosave, useDraftKey } from "@/lib/use-draft-autosave";
import { DraftResumeBanner } from "@/components/draft-resume-banner";
import { OrderRowStockCell, OrderRowStockHint, rowStockRemaining } from "@/components/order-row-stock-hint";
import { saleStockShortages, type FutureStock } from "@/lib/stock-timeline-preview";
import { useThemeFeatures } from "@/lib/erp-theme-features";
import { ManualPriceToggle } from "@/components/order-manual-price-toggle";
import { OrderTotalsRow } from "@/components/erp/order-totals-row";
import { PartyContextStrip } from "@/components/erp/party-context-strip";
import { useDocSheetClass, VoucherBasicHead, VoucherChip, VoucherFooter, VoucherAddRow, VoucherDocNoChip, VoucherTitle, VoucherToggleChip, VoucherWarning } from "@/components/erp/voucher-chrome";
import {
  PaperCalcGridRows,
  PaperCalcHiddenInputs,
  PaperCalcLinkedGuide,
  PaperCalcOverrideInput,
  PaperCalcToolbarButtons,
  useOrderPaperCalc,
} from "@/modules/paper-calc/order-form";
import { PageGuide } from "@/components/erp/page-guide";
import { useFormRedirect } from "@/lib/use-form-redirect";
import { ITEM_GRID_COLUMN_PX_WIDTHS } from "@/lib/item-grid-columns";
import { useResizableColumns } from "@/lib/use-resizable-columns";
import { findMultiLocationItems, type LocationAllocationChoice, type LocationOption } from "@/lib/location-stock-sync";
import { LocationAllocationModal, type MultiLocationItem } from "@/components/location-allocation-modal";
import { formatNumber } from "@/lib/format-number";
import type { ItemKind } from "@/lib/item-kinds";
import { buildSaleItemsPayload } from "@/lib/sale-items-payload";
import { CustomLineOptions, rememberedKindId, CustomLineStatus } from "@/components/erp/custom-line-options";
import { MobileItemEntryPanel } from "@/components/erp/mobile-item-entry-panel";

type Customer = { id: string; name: string; notes?: string | null };
type Product = {
  id: string;
  sku: string;
  name: string;
  spec?: string | null;
  unit?: string | null;
  price: number;
  stock?: number;
  base_package_qty?: number | null; package_type?: string | null; parent_product_id?: string | null;
};
type CustomerPrice = {
  customer_id: string;
  product_id: string;
  unit_price: number;
  notes?: string | null;
};
type PriceHistoryEntry = {
  customerId: string;
  productId: string;
  unitPrice: number;
  orderDate: string;
  lotNumber?: string | null;
};

type Row = {
  key: number;
  productId: string;
  // 품목마스터 없이 1회성으로 입력하는 줄(예: "소프너 교체")일 때만 쓴다 —
  // productId는 빈 문자열로 두고 이 이름을 그대로 저장한다. 재고 연동 없이
  // 매출 합계에만 잡힌다(inventory_transactions은 생성되지 않음).
  customName: string;
  isCustomEntry: boolean;
  spec: string;
  manualSpec: boolean;
  lotNumber: string;
  quantity: number;
  unitPrice: number;
  // 수량·단가 칸에 엑셀식("=600*2")으로 입력했을 때 그 식 — 저장해서 다시 열어도 보이게 한다(lib/item-formulas).
  quantityFormula?: string | null;
  unitPriceFormula?: string | null;
  manualPrice: boolean;
  remark: string;
  // 입고 불러오기로 가져온 줄이 나갈 입고분(매입 품목) id — 저장 때 연결 기록으로만 남긴다(재고 차감은 선입선출 그대로). 품목을 바꾸면 비운다.
  sourcePurchaseItemId?: string | null;
  // 품목 없는 줄(isCustomEntry)의 구분(item_kinds.id)과 원가(선택, 비우면 null = "원가 미입력") — lib/item-kinds.
  kindId?: string | null;
  customCost?: number | null;
};

// 임시저장(useDraftAutosave)에 담아두는 값 — 서버로 실제 제출되는 값과
// 거의 같지만, 신규 등록 화면에서만 의미가 있는 폼 상태 그대로다.
type SaleDraft = {
  customerId: string;
  orderDate: string;
  memo: string;
  alwaysCredit: boolean;
  paymentMethod: string;
  deliveryMethod: string;
  isCarryover: boolean;
  isSample: boolean;
  returnReason: string;
  taxType: string;
  evidenceType: string;
  rows: Row[];
};

function draftHasContent(d: SaleDraft): boolean {
  return !!d.customerId || !!d.memo.trim() || d.rows.some((r) => r.productId || r.customName.trim() || r.quantity > 0);
}

export type SaleInitial = {
  id: string;
  customerId: string;
  warehouseId: string;
  orderDate: string;
  memo: string;
  paymentMethod?: string | null;
  deliveryMethod?: string | null;
  docNo?: number | null;
  isReturn?: boolean;
  returnReason?: string | null;
  isCarryover?: boolean;
  isSample?: boolean;
  taxType?: string | null;
  evidenceType?: string | null;
  items: {
    productId: string | null;
    customName?: string | null;
    spec?: string | null;
    quantity: number;
    unitPrice: number;
    quantityFormula?: string | null;
    unitPriceFormula?: string | null;
    remark?: string | null;
    lotNumber?: string | null;
    sourcePurchaseItemId?: string | null;
    kindId?: string | null;
    customCost?: number | null;
  }[];
};

export function NewSaleForm({
  customers,
  products: rawProducts,
  warehouseId: defaultWarehouseId,
  warehouses = [],
  stockByWarehouse = {},
  futureStock, todayKst,
  prices,
  history,
  productLocations = {},
  action = createSale,
  initial,
  submitLabel = "매출 등록",
  backParam,
  initialIsReturn = false,
  initialIsSample = false,
  initialColWidths,
  paperCalcEnabled = true,
  itemKinds: initialItemKinds = [],
}: {
  customers: Customer[];
  products: Product[];
  warehouseId: string;
  // 창고가 2개 이상이면 위 warehouseId는 "기본값"일 뿐이고, 실제로는
  // 이 목록에서 사용자가 직접 고른다 — 창고가 1개(기존 테넌트 대부분)면
  // 목록이 비어있거나 1개뿐이라 선택 UI 자체가 안 뜨고 예전과 동일하게
  // warehouseId 그대로 쓰인다.
  warehouses?: { id: string; name: string }[];
  // 품목별로 창고마다 다른 현재 재고 — 선택한 창고가 바뀌면 아래 products
  // 배열의 stock 필드도 그 창고 기준으로 다시 계산된다(오버셀 경고 등에
  // 쓰는 그 stock 그대로다). 창고 선택 UI가 없는 화면(1창고)에서는 빈
  // 객체로 넘어와 기존처럼 product.stock 값을 그대로 쓴다.
  stockByWarehouse?: Record<string, Record<string, number>>;
  // 재고 시간축 미리보기용(없으면 저장 재고와 단순 비교) — 규칙: lib/stock-timeline-preview.ts
  futureStock?: FutureStock; todayKst?: string;
  prices: CustomerPrice[];
  history: PriceHistoryEntry[];
  // 품목별 보관 위치 목록(2곳 이상인 품목만 저장 시 확인 모달을 띄우는 데
  // 쓰인다) — 페이지에서 미리 한 번에 내려받는다.
  productLocations?: Record<string, LocationOption[]>;
  action?: (state: FormState, formData: FormData) => Promise<FormState>;
  initial?: SaleInitial;
  submitLabel?: string;
  // 목록에서 검색/필터를 걸어둔 채로 상세 → 수정으로 들어온 경우, 저장 후
  // 그 목록으로 돌아가기 위해 서버 액션(updateSale)에 그대로 넘긴다.
  backParam?: string;
  // 신규 등록 화면에서 매출/수금/반품 3버튼 중 "반품"으로 들어온 경우에만
  // 쓴다(NewSaleTypeSwitcher 참고) — 수정 화면은 initial.isReturn을 그대로 쓴다.
  initialIsReturn?: boolean;
  initialIsSample?: boolean;
  // 페이지(서버 컴포넌트)가 미리 조회해 내려준 품목 그리드 칸 너비 —
  // useResizableColumns 참고, 마운트 후 재조회로 인한 폭 "확 늘어남"
  // 깜빡임을 없애기 위한 값이다.
  initialColWidths?: Record<string, number> | null;
  // 테넌트가 환경설정 > 기능 관리에서 "모조지 계산"을 꺼두면 false — 이
  // 등록 폼 안의 계산 진입 버튼 자체를 안 보이게 한다(paper-calc-sync.ts의
  // isPaperCalcEnabled 참고). 페이지에서 안 내려주는 옛 호출부가 있어도
  // 기본값 true로 기존 동작(SI 테넌트)을 그대로 유지한다.
  paperCalcEnabled?: boolean;
  /** 품목 없는 줄에 달 수 있는 구분 목록(서비스·용역 등) — 없으면 구분·원가 입력이 보이지 않는다. */
  itemKinds?: ItemKind[];
}) {
  const [itemKinds, setItemKinds] = useState<ItemKind[]>(initialItemKinds);
  const [warehouseId, setWarehouseId] = useState(initial?.warehouseId ?? defaultWarehouseId);
  // 선택한 창고 기준으로 재고를 다시 계산한다 — products.find(...)를 쓰는
  // 아래 모든 곳(오버셀 경고 등)이 이 값을 그대로 쓰므로, 창고를 바꾸면
  // 화면 전체가 자동으로 그 창고 기준 재고로 갱신된다.
  const products = useMemo(
    () => rawProducts.map((p) => ({ ...p, stock: stockByWarehouse[p.id]?.[warehouseId] ?? p.stock ?? 0 })),
    [rawProducts, stockByWarehouse, warehouseId],
  );
  const [customerId, setCustomerId] = useState(initial?.customerId ?? "");
  const [orderDate, setOrderDate] = useState(
    // toISOString()은 UTC 기준이라, 자정~오전 9시(KST) 사이에는 오늘이 아니라
    // "어제" 날짜가 잡힌다. 로컬 날짜를 그대로 쓰는 toLocaleDateString("sv-SE")로
    // 통일한다(price-schedule.ts 등 다른 곳의 "오늘" 계산과 동일한 방식).
    () => initial?.orderDate ?? new Date().toLocaleDateString("sv-SE"),
  );
  const [memo, setMemo] = useState(initial?.memo ?? "");
  // "항상 외상"이 기본값(체크됨)이라 결제방법 없이 등록하면 미수금 잔액
  // 계산 대상에 그대로 잡힌다. 체크를 풀고 결제방법을 고르면 그 자리에서
  // 결제가 끝난 거래로 보고 미수금 계산에서 빠진다(lib/ar-ap.ts).
  const [alwaysCredit, setAlwaysCredit] = useState(!initial?.paymentMethod);
  const [paymentMethod, setPaymentMethod] = useState(
    initial?.paymentMethod ?? "",
  );
  // 대부분 직납이라 매번 고를 필요 없게 기본값으로 채워둔다 — 다른 방법이면
  // 그때만 직접 바꾸면 된다.
  const [deliveryMethod, setDeliveryMethod] = useState(
    initial?.deliveryMethod ?? "직납",
  );
  // 세금계산서 발행 화면이 이 값을 보고 종류(일반/영세율)를 자동으로
  // 맞추고, 면세 건은 발행 대상에서 뺀다(sales/[id]/tax-invoice/page.tsx).
  const [taxType, setTaxType] = useState(initial?.taxType ?? "과세");
  // 증빙유형을 현금영수증/카드매출전표/계산서로 정해두면, 그 증빙이 이미
  // 세금계산서를 대신하므로 "세금계산서 작성" 진입점을 숨긴다. 아직
  // 안 정했으면(기본값, 빈 문자열=null) 평소대로 세금계산서 작성 가능.
  const [evidenceType, setEvidenceType] = useState(initial?.evidenceType ?? (initialIsSample ? "샘플증정" : ""));
  // 인쇄되는 거래명세표의 No와 값을 맞출 수 있게, 비워두면 자동 채번되는
  // 전표번호를 직접 입력/수정할 수 있게 한다.
  const [docNo, setDocNo] = useState(
    initial?.docNo ? String(initial.docNo) : "",
  );
  // 반품(잘못 납품해 되돌아온 건)으로 등록하면 이 매출과 똑같은 폼/품목
  // 구조를 그대로 쓰되, 서버 액션이 재고를 출고(out) 대신 입고(in)로
  // 반영하고, 매출 합계·미수금·리포트에서는 이 건의 금액을 차감 처리한다.
  const isReturn = initial?.isReturn ?? initialIsReturn;
  const [returnReason, setReturnReason] = useState(
    initial?.returnReason ?? RETURN_REASONS[0],
  );
  // 거래일자는 항상 실제 처리일 그대로 두고, "다음 달 실적으로 잡을지"만
  // 이 체크박스로 명시적으로 관리한다(예전에는 거래일자 자체를 미래 날짜로
  // 입력해서 이월을 표현했다 — 그 방식은 달력/명세표에 실제 날짜가 안
  // 보이는 문제가 있었다).
  const [isCarryover, setIsCarryover] = useState(
    initial?.isCarryover ?? false,
  );
  // 샘플(무상증정) — 체크하면 모든 품목의 단가가 0원으로 강제되고(아래
  // resolvePrice/useEffect 참고), 증빙유형이 자동으로 "샘플증정"으로
  // 맞춰져 세금계산서 발행 대상에서도 자동으로 빠진다
  // (canIssueTaxInvoice가 null/"세금계산서" 외의 값은 전부 걸러낸다).
  const [isSample, setIsSample] = useState(initial?.isSample ?? initialIsSample);
  function handleSampleChange(checked: boolean) {
    setIsSample(checked);
    if (checked) {
      setEvidenceType("샘플증정");
    } else if (evidenceType === "샘플증정") {
      setEvidenceType("");
    }
  }
  function makeBlankRow(key: number): Row {
    return {
      key,
      productId: "",
      customName: "",
      isCustomEntry: false,
      spec: "",
      manualSpec: false,
      lotNumber: "",
      quantity: 0,
      unitPrice: 0,
      manualPrice: false,
      remark: "",
    };
  }
  const { rows, setRows, addRow, insertRowAfter, removeRow, addFilledRow, addFilledRows, undoRows, redoRows } = useKeyedRows<Row>(
    initial?.items.length
      ? initial.items.map((item, i) => ({
          key: i,
          productId: item.productId ?? "",
          customName: item.customName ?? "",
          isCustomEntry: !item.productId && !!item.customName,
          spec: item.spec ?? "",
          manualSpec: Boolean(item.spec) || (!item.productId && !!item.customName),
          lotNumber: item.lotNumber ?? "",
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          quantityFormula: item.quantityFormula ?? null,
          unitPriceFormula: item.unitPriceFormula ?? null,
          manualPrice: true, // 수정 화면: 저장된 단가는 처음부터 바로 고칠 수 있다(거래처를 바꿔도 직접 입력한 단가는 덮어쓰지 않음). 새 전표만 거래처 단가 잠금
          remark: item.remark ?? "",
          sourcePurchaseItemId: item.sourcePurchaseItemId ?? null,
          kindId: item.kindId ?? null,
          customCost: item.customCost ?? null,
        }))
      : [makeBlankRow(0)],
    makeBlankRow, { idleUndoShortcut: true },
  );
  // 이 폼에서 "빈 줄"의 기준 — 검색/가져오기로 채워진 줄(들)을 넣을 때
  // 아직 아무것도 안 고른 첫 줄이면 그 줄을 교체한다(quickAddProduct/
  // addPurchaseItem/importTodoItems 공용).
  const isBlankRow = (row: Row) => !row.productId && row.quantity === 0;
  const [state, formAction, pending] = useActionState(action, undefined);

  // 전표 입력 중 이탈(뒤로가기/새로고침/다른 메뉴 클릭) 시 입력 내용이
  // 날아가지 않게, 신규 등록일 때만(수정 화면은 "임시저장 값 vs 실제
  // 저장된 값"이 헷갈릴 수 있어 제외) 이 브라우저에 임시저장한다.
  const draftKey = useDraftKey(initial?.id ? null : "erp-draft:sale:new");
  const { draft, draftLoaded, save: saveDraft, clear: clearDraft, savedAt } = useDraftAutosave<SaleDraft>(draftKey);
  const [draftChoiceMade, setDraftChoiceMade] = useState(false);
  const showDraftBanner = !initial?.id && draftLoaded && !!draft && draftHasContent(draft) && !draftChoiceMade;

  function resumeDraft() {
    if (!draft) return;
    setCustomerId(draft.customerId);
    setOrderDate(draft.orderDate);
    setMemo(draft.memo);
    setAlwaysCredit(draft.alwaysCredit);
    setPaymentMethod(draft.paymentMethod);
    setDeliveryMethod(draft.deliveryMethod);
    setIsCarryover(draft.isCarryover);
    setIsSample(draft.isSample);
    setReturnReason(draft.returnReason);
    setTaxType(draft.taxType);
    setEvidenceType(draft.evidenceType);
    addFilledRows((startKey) => refillDraftPrices(draft.rows, "unitPrice", (id) => resolvePrice(draft.customerId, id), draft.isSample).map((r, i) => ({ ...r, key: startKey + i })), () => true);
    setDraftChoiceMade(true);
  }

  function discardDraft() {
    clearDraft();
    setDraftChoiceMade(true);
  }

  // 임시저장된 값이 있는데 아직 "이어서 작성"/"새로 시작"을 고르지
  // 않았으면, 지금 화면의 빈 초기값으로 덮어써버리지 않게 자동저장을
  // 잠깐 멈춘다.
  const draftAutosaveReady = !initial?.id && draftLoaded && (!draft || draftChoiceMade);
  useEffect(() => {
    if (!draftAutosaveReady) return;
    const data: SaleDraft = {
      customerId,
      orderDate,
      memo,
      alwaysCredit,
      paymentMethod,
      deliveryMethod,
      isCarryover,
      isSample,
      returnReason,
      taxType,
      evidenceType,
      rows,
    };
    if (!draftHasContent(data)) {
      clearDraft();
      return;
    }
    saveDraft(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draftAutosaveReady,
    customerId,
    orderDate,
    memo,
    alwaysCredit,
    paymentMethod,
    deliveryMethod,
    isCarryover,
    isSample,
    returnReason,
    taxType,
    evidenceType,
    rows,
  ]);

  // 저장(F7)이든 "저장 후 계속 등록"이든 성공하면 항상 state.redirectTo가
  // 채워진다(useFormRedirect가 그걸로 이동시킨다) — 그 순간 임시저장은
  // 더 이상 필요 없으니 지운다.
  useEffect(() => {
    if (state?.redirectTo) clearDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  // 서버 액션의 redirect()는 모달로 열린 폼을 전체 페이지로 튕겨내므로, 액션은 경로만 반환하고 이동은 클라이언트 라우터로 한다.
  useFormRedirect(state);
  // 품목 그리드 칸 너비 — 마우스로 드래그해서 직접 조절할 수 있고, 조절한
  // 값은 DB에 저장되어 다음에 열어도, 다른 직원 화면에서도 유지된다.
  // 매출 등록 폼과 매입 등록 폼(기본형, "매출도 같이 등록" 아닌 상태)이
  // 칸 구성이 완전히 같아서(ITEM_GRID_COLUMN_PX_WIDTHS 공유) 저장 키도
  // 같이 쓴다 — 한쪽에서 조절하면 다른 쪽에도 그대로 반영된다.
  const { widths: colWidths, startResize, resizingCol } = useResizableColumns(
    "erp-item-grid-columns",
    ITEM_GRID_COLUMN_PX_WIDTHS,
    initialColWidths,
  );
  const { voucherLayout } = useThemeFeatures();
  const itemGridTotalWidth = Object.values<number>(colWidths).reduce((a, b) => a + b, 0) + (voucherLayout ? 180 - colWidths.unit - colWidths.remark : 0);
  // 등록 실패 메시지는 실제로 다시 제출하기 전까지는 useActionState가 값을
  // 갱신하지 않는다. 값을 수정한 뒤에도 이전 실패 메시지가 그대로 남아있으면
  // "고쳤는데도 계속 실패한다"고 오해하게 되므로, 입력을 건드리는 순간
  // 화면에서만 숨긴다 (다시 제출하면 onSubmit에서 원복해 새 결과를 보여줌).
  const [messageDismissed, setMessageDismissed] = useState(false);
  const submitRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // "저장" 버튼과 "저장 후 계속 등록" 버튼 중 실제로 어느 쪽을 눌러
  // 제출했는지 기억해둔다 — 위치 배분 확인 모달 때문에 제출이 한 번
  // 가로채져도(아래 onSubmit), 모달 확인 후 다시 제출할 때 같은 버튼으로
  // 제출해야 "계속 등록" 의도가 안 사라진다.
  const lastSubmitterRef = useRef<HTMLButtonElement | null>(null);
  useKeyShortcut("F7", submitRef);

  // 품목이 보관 위치 2곳 이상에 나뉘어 있으면, 저장 직전에 어디서 얼마나
  // 뺄지/넣을지 한 번 확인받는다(1곳뿐이면 자동 반영, 0곳이면 건너뜀 — 이
  // 갈림은 서버 액션에서 처리). confirmedAllocation.signature가 지금 저장
  // 대상과 다르면(품목/수량이 바뀌었으면) 다시 확인받는다.
  const [allocationModalOpen, setAllocationModalOpen] = useState(false);
  const [confirmedAllocation, setConfirmedAllocation] = useState<{
    signature: string;
    choices: LocationAllocationChoice[];
  } | null>(null);

  // 신규 등록일 때만 의미가 있다: 수정 화면은 이미 sales_order_id가 있어서
  // 모조지 계산 화면에서 바로 저장하면 되고, 여기서 또 붙일 필요가 없다.
  // 이 값을 채우는 경로는 두 가지다.
  // 1) 이 폼 안의 모달(PaperCalcModalTrigger)에서 "이 계산 적용하기"를
  //    누르면 onApply 콜백으로 바로 이 state에 꽂힌다.
  // 2) 트리메뉴/탭바를 통해 독립적으로 연 "확장모듈 > 모조지 계산"
  //    화면에서 미리 테스트 계산을 해보고 "새 판매 등록에 연결"을 누른
  //    경우 — 그 화면은 이 폼과 다른 페이지라 직접 콜백을 넘길 수 없어,
  //    localStorage에 잠깐 담아뒀다가 이 폼이 마운트될 때(혹은 이미 열려
  //    있는 다른 탭에서 나중에 저장했을 때 storage 이벤트로) 읽어온다.

  // 당일 입고된 품목을 그대로 매출로 옮겨 담는 기능(모조지처럼 당일 입고 후
  // 바로 당일 출고되는 품목을 이중 입력하지 않게 하려는 용도). 거래일자와
  // 별도로 조회할 날짜를 고를 수 있게 한다 — 매출 등록일과 실제 입고일이
  // 다른 경우(예: 어제 입고분을 오늘 매출로 처리)도 있기 때문.
  const [purchaseLookupDate, setPurchaseLookupDate] = useState(orderDate);
  const [purchaseCandidates, setPurchaseCandidates] = useState<
    TodayPurchaseItem[] | null
  >(null);
  const [loadingPurchases, setLoadingPurchases] = useState(false);
  const [addedPurchaseItemIds, setAddedPurchaseItemIds] = useState<Set<string>>(
    new Set(),
  );
  const [addingItemId, setAddingItemId] = useState<string | null>(null);
  // 모조지(TG0) 입고 품목은 수량만 옮기면 사이즈별 배치 내역이 사라지므로,
  // 그 매입 건에 연결된 모조지 계산 자체를 통째로 복사해서 등록 시 같이 붙인다.

  async function loadPurchasesForDate() {
    setLoadingPurchases(true);
    setAddedPurchaseItemIds(new Set());
    try {
      const items = await getPurchaseItemsForDate(purchaseLookupDate);
      setPurchaseCandidates(items);
    } finally {
      setLoadingPurchases(false);
    }
  }

  async function addPurchaseItem(item: TodayPurchaseItem) {
    if (item.sku === "TG0") {
      setAddingItemId(item.id);
      try {
        if (await pc.copyFromPurchaseOrder(item.purchaseOrderId)) {
          setAddedPurchaseItemIds((prev) => new Set(prev).add(item.id));
          return;
        }
      } finally {
        setAddingItemId(null);
      }
    }

    addFilledRow(
      (key) => ({
        key,
        productId: item.productId,
        customName: "",
        isCustomEntry: false,
        spec: item.spec,
        manualSpec: Boolean(item.spec),
        lotNumber: item.lotNumber,
        quantity: item.quantity,
        sourcePurchaseItemId: item.id,
        unitPrice: resolvePrice(customerId, item.productId),
        manualPrice: unlockWhenUnknown(resolvePrice(customerId, item.productId)),
        remark: "",
      }),
      isBlankRow,
    );
    setAddedPurchaseItemIds((prev) => new Set(prev).add(item.id));
  }

  // 우리 쪽 품목은 대부분 당일 입고 후 바로 당일 출고돼서, 출고 예정을
  // 잊지 않으려고 미리 적어둔 할일이 사실상 이번 매출 품목 목록과 같다.
  // 할일의 구조화된 items를 그대로 품목 행으로 옮겨 담는다 — 이미 productId
  // 기준으로 골라둔 데이터라 이름 매칭 같은 추측이 필요 없다. 할일에
  // 모조지 계산이 붙어있으면 그것도 통째로 복사해온다.
  const [openTodos, setOpenTodos] = useState<OpenTodoSummary[] | null>(null);
  const [loadingTodos, setLoadingTodos] = useState(false);
  const [importingTodoId, setImportingTodoId] = useState<string | null>(null);
  // 가져온 할일 id들 — 등록이 실제로 성공하면 서버 액션이 이 id들의 매출
  // 방향을 완료 처리한다(가져오기만 하고 등록을 안 하면 아무 일도 없음).
  const [importedTodoIds, setImportedTodoIds] = useState<string[]>([]);

  async function loadOpenTodos() {
    setLoadingTodos(true);
    try {
      setOpenTodos(await getOpenTodos("sale"));
    } finally {
      setLoadingTodos(false);
    }
  }

  async function importTodoItems(todo: OpenTodoSummary) {
    // 할일에 출고처를 골라뒀으면 그걸 그대로 확정하고, 없으면(예전 데이터)
    // 제목이 거래처명과 일치할 때만 추측으로 채운다. setState는 비동기라
    // 아래 단가 계산에 새 거래처가 바로 반영되도록 값을 따로 들고 간다.
    let effectiveCustomerId = customerId;
    if (!customerId) {
      const fromTodo =
        todo.customer_id && customers.some((c) => c.id === todo.customer_id)
          ? todo.customer_id
          : null;
      const matched =
        fromTodo ??
        customers.find(
          (c) =>
            c.name.trim().toLowerCase() === todo.title.trim().toLowerCase(),
        )?.id ??
        null;
      if (matched) {
        handleCustomerChange(matched);
        effectiveCustomerId = matched;
      }
    }

    if (todo.items.length > 0) {
      addFilledRows(
        (startKey) =>
          todo.items.map((item, i) => {
            const product = products.find((p) => p.id === item.productId);
            return {
              key: startKey + i,
              productId: item.productId,
              customName: "",
              isCustomEntry: false,
              spec: item.spec ?? product?.spec ?? "",
              manualSpec: Boolean(item.spec),
              lotNumber: item.lotNumber ?? "",
              quantity: item.quantity,
              unitPrice: product
                ? resolvePrice(effectiveCustomerId, product.id)
                : 0,
              manualPrice: unlockWhenUnknown(product ? resolvePrice(effectiveCustomerId, product.id) : 0),
              remark: "",
            };
          }),
        isBlankRow,
      );
    }

    setImportingTodoId(todo.id);
    try {
      await pc.copyFromTodo(todo.id);
    } finally {
      setImportingTodoId(null);
    }

    setImportedTodoIds((prev) =>
      prev.includes(todo.id) ? prev : [...prev, todo.id],
    );
    setOpenTodos(null);
  }

  const priceMap = useMemo(
    () => buildPartyProductMap(prices, (p) => p.customer_id, (p) => p.product_id, (p) => Number(p.unit_price)),
    [prices],
  );

  // 이 거래처+이 품목 조합에만 해당하는 특이사항(customer_product_prices.notes)
  // — 거래처 하나만 골랐을 때 뜨는 거래처 전체 특이사항과는 별개로, 품목까지
  // 같이 골랐을 때만 추가로 보여준다.
  const noteMap = useMemo(
    () => buildPartyProductNoteMap(prices, (p) => p.customer_id, (p) => p.product_id, (p) => p.notes),
    [prices],
  );

  function resolveNote(forCustomerId: string, productId: string): string | null {
    return lookupPartyProductValue(noteMap, forCustomerId, productId) ?? null;
  }

  const noteItems = usePartyProductNotes(rows, noteMap, customerId, products);

  // 수정 화면의 product.stock은 이 거래가 이미 출고된 뒤의 재고라, 이 거래의 원래 수량은 되돌려받은 셈 치고 비교해야 한다.
  const originalQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of initial?.items ?? []) {
      if (!item.productId) continue;
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [initial]);

  // 같은 상품을 관리번호(롯)별로 여러 줄에 나눠 넣을 수 있으므로, 재고 부족은 줄 하나가 아니라 이 주문의 같은 상품 전체 합계로 따진다.
  const rowQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) {
      if (!row.productId) continue;
      map.set(row.productId, (map.get(row.productId) ?? 0) + row.quantity);
    }
    return map;
  }, [rows]);
  const stockShortages = isReturn ? [] : saleStockShortages({ qtyByProduct: rowQtyByProduct, products, originalQtyByProduct, warehouseId, orderDate, originalDate: initial?.orderDate, futureStock, todayKst, fallbackShort: (stock, originalQty, qty) => -rowStockRemaining({ stock, originalQty, quantity: qty, totalQty: qty, isReturn: false }).remaining });

  // "품목없이 직접입력" 켜고 끄기 — 켜면 품목 대신 이름을 직접 적고(규격·단가 직접입력도 함께 켜짐), 끄면 직접 입력한 값을 비운다.
  function toggleCustomEntry(key: number, isCustomEntry: boolean) {
    updateRow(
      key,
      isCustomEntry
        ? { isCustomEntry, productId: "", manualSpec: true, manualPrice: true, kindId: rememberedKindId(itemKinds) }
        : { isCustomEntry, customName: "", spec: "", manualSpec: false, manualPrice: false, unitPrice: 0, kindId: null, customCost: null },
    );
  }
  // 줄 단위 켜고 끄기 목록 — voucherLayout 테마의 줄 끝 [⚙ 행 옵션]에 나온다(클래식은 같은 체크가 칸 아래에 있다).
  function rowOptionsOf(row: Row, recentPrice: number): RowOption[] {
    const productSpec = products.find((p) => p.id === row.productId)?.spec ?? "";
    return [
      { key: "custom", label: "품목없이 직접입력", checked: row.isCustomEntry, onChange: (v) => toggleCustomEntry(row.key, v) },
      ...(row.productId ? [{ key: "spec", label: "규격 직접입력", checked: row.manualSpec, onChange: (v: boolean) => updateRow(row.key, { manualSpec: v, ...(v ? {} : { spec: productSpec }) }) }] : []),
      ...(row.productId && customerId && !isSample ? [{ key: "price", label: "단가 직접입력", checked: row.manualPrice, onChange: (v: boolean) => updateRow(row.key, { manualPrice: v, ...(v ? {} : { unitPrice: recentPrice }) }) }] : []),
    ];
  }

  function resolvePrice(forCustomerId: string, productId: string) {
    // 샘플(무상증정)이면 거래처 단가/품목 기본가와 무관하게 항상 0원 —
    // 이 함수 하나로 품목 추가/거래처 변경/입고·할일 가져오기 등 품목 줄을
    // 채우는 모든 경로가 자동으로 0원을 받는다.
    if (isSample) return 0;
    const fromCustomer = lookupPartyProductValue(priceMap, forCustomerId, productId);
    if (fromCustomer !== undefined) return fromCustomer;
    const product = products.find((p) => p.id === productId);
    return product ? Number(product.price) : 0;
  }
  // resolvePrice가 0을 주면(거래처별 단가도, 품목 기본가도 없다는 뜻)
  // 보호할 "알려진 단가"가 없으므로 직접입력 잠금을 자동으로 풀어준다.
  // 매입 등록 폼(new-purchase-form.tsx)과 같은 이유의 같은 수정 — 샘플
  // (무상증정) 건은 이 함수와 무관하게 disabled={isSample || ...}가
  // 따로 막아주므로 여기서 또 구분할 필요가 없다.
  function unlockWhenUnknown(resolvedPrice: number) {
    return resolvedPrice === 0;
  }

  // 샘플 체크를 켜는 순간, 그 전에 이미 입력해둔 줄들의 단가도 한 번에
  // 0원으로 맞춘다(새로 추가되는 줄은 위 resolvePrice가 이미 0원을 준다).
  useEffect(() => {
    if (!isSample) return;
    setRows((prev) =>
      prev.map((row) => (row.unitPrice !== 0 || row.manualPrice ? { ...row, unitPrice: 0, manualPrice: false } : row)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSample]);

  // 케이아이티솔루션·제니스테크·타이거일렉처럼 같은 거래처+품목 조합에
  // 매번 같은 관리번호를 써온 경우, 지난번 값을 다시 찾아 입력할 필요
  // 없게 가장 최근 값을 그대로 이어서 채운다.
  function getRecentLotNumber(
    forCustomerId: string,
    productId: string,
  ): string | null {
    if (!forCustomerId) return null;
    return getMostRecentLotNumber(
      history,
      (h) => h.customerId === forCustomerId && h.productId === productId,
      (h) => h.orderDate,
      (h) => h.lotNumber,
    );
  }

  // 임시 저장된 모조지 계산 + 입고 불러오기로 복사해온 계산들을 합쳐서,
  // 등록 버튼을 누르기 전에도 TG0 품목 줄이 실제로 어떤 수량으로 들어갈지
  // 그리드에 미리 보여준다. 이 줄은 편집 가능한 rows에는 넣지 않는다 —
  // 실제 저장은 createSale이 주문 생성 직후 attachPendingPaperCalculation/
  // attachCopiedPaperCalculations으로 처리하고(재고는 건드리지 않음), 여기서
  // rows에 섞으면 일반 품목과 똑같이 재고가 차감돼버린다.
  const pc = useOrderPaperCalc({
    side: "sales",
    isEdit: !!initial?.id,
    products,
    unitPriceOf: (tg0) => resolvePrice(customerId, tg0.id),
  });

  function updateRow(key: number, patch: Partial<Row>) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function handleProductChange(key: number, productId: string) {
    const product = products.find((p) => p.id === productId);
    const currentRow = rows.find((r) => r.key === key);
    const recentLotNumber = getRecentLotNumber(customerId, productId);
    const unitPrice = resolvePrice(customerId, productId);
    updateRow(key, {
      productId,
      // 다른 품목으로 바꾸면 이전에 연결한 입고분은 더 이상 맞지 않는다.
      sourcePurchaseItemId: null,
      spec: product?.spec ?? "",
      unitPrice,
      manualPrice: unlockWhenUnknown(unitPrice),
      ...(recentLotNumber && !currentRow?.lotNumber
        ? { lotNumber: recentLotNumber }
        : {}),
    });
  }

  function handleCustomerChange(newCustomerId: string) {
    setCustomerId(newCustomerId);
    setRows((prev) =>
      prev.map((row) => {
        if (!row.productId) return row;
        const recentLotNumber = getRecentLotNumber(
          newCustomerId,
          row.productId,
        );
        const unitPrice = resolvePrice(newCustomerId, row.productId);
        return {
          ...row,
          ...(row.manualPrice
            ? {}
            : { unitPrice, manualPrice: unlockWhenUnknown(unitPrice) }),
          ...(recentLotNumber && !row.lotNumber
            ? { lotNumber: recentLotNumber }
            : {}),
        };
      }),
    );
  }

  // 검색창에서 Enter로 바로 추가할 때 쓴다 — "+ 품목 추가"로 빈 줄을
  // 만들고 그 안에서 다시 검색하는 2단계 대신, 검색해서 고른 품목이
  // 바로 채워진 새 줄을 만든다(입고 불러오기의 addPurchaseItem과 동일한
  // 방식으로, 아직 아무것도 안 고른 첫 빈 줄이면 그 줄을 그대로 채운다).
  function quickAddProduct(productId: string) {
    const product = products.find((p) => p.id === productId);
    const unitPrice = resolvePrice(customerId, productId);
    addFilledRow(
      (key) => ({
        key,
        productId,
        customName: "",
        isCustomEntry: false,
        spec: product?.spec ?? "",
        manualSpec: false,
        lotNumber: getRecentLotNumber(customerId, productId) ?? "",
        quantity: 0,
        unitPrice,
        manualPrice: unlockWhenUnknown(unitPrice),
        remark: "",
      }),
      isBlankRow,
    );
  }

  function getHistoryFor(productId: string) {
    return history
      .filter((h) => h.customerId === customerId && h.productId === productId)
      .sort((a, b) => (a.orderDate < b.orderDate ? 1 : -1));
  }

  // 모바일 품목 추가 패널(mobile-item-entry-panel.tsx) 전용 — 수량/단가를
  // 이미 다 받은 상태로 줄 하나를 바로 채워 넣는다. quickAddProduct와
  // 거의 같지만 quantity가 0이 아니라 호출부가 받은 값을 그대로 쓰고,
  // 단가도 "고른 시점의 기본값"이 아니라 사용자가 시트에서 직접 고친
  // 값을 그대로 받는다(수동 입력 취급 — manualPrice: true).
  function addMobileItem(productId: string, quantity: number, unitPrice: number) {
    const product = products.find((p) => p.id === productId);
    addFilledRow(
      (key) => ({
        key,
        productId,
        customName: "",
        isCustomEntry: false,
        spec: product?.spec ?? "",
        manualSpec: false,
        lotNumber: getRecentLotNumber(customerId, productId) ?? "",
        quantity,
        unitPrice,
        manualPrice: unitPrice !== resolvePrice(customerId, productId),
        remark: "",
      }),
      isBlankRow,
    );
  }

  // 자주 쓰는 품목 퀵칩(1탭 추가) — 거래처가 정해져 있으면 이 거래처에
  // 최근 판매한 품목을, 아니면(신규 거래처 등) 전체 거래처 기준 최근
  // 판매 품목을 최신순으로 중복 없이 최대 6개 보여준다. 수량은 일단
  // 1개로 넣고(정확한 "지난번 수량"은 history에 없음) 이후 모바일
  // 카드에서 바로 고칠 수 있다.
  const mobileQuickPicks = useMemo(() => {
    const seen = new Set<string>();
    const picks: { productId: string; sku: string; name: string; spec?: string | null }[] = [];
    const sorted = [...history]
      .filter((h) => !customerId || h.customerId === customerId)
      .sort((a, b) => (a.orderDate < b.orderDate ? 1 : -1));
    for (const h of sorted) {
      if (seen.has(h.productId)) continue;
      const product = products.find((p) => p.id === h.productId);
      if (!product) continue;
      seen.add(h.productId);
      picks.push({ productId: product.id, sku: product.sku, name: product.name, spec: product.spec });
      if (picks.length >= 6) break;
    }
    return picks;
  }, [history, customerId, products]);

  // 모바일 패널에 보여줄 "이미 등록된 품목" 목록 — 데스크톱 표와 같은
  // rows를 그대로 쓰되, 아직 아무것도 안 고른 빈 줄은 제외한다.
  const mobileItems = useMemo(
    () =>
      rows
        .filter((r) => !isBlankRow(r))
        .map((r) => ({
          key: r.key,
          name: r.isCustomEntry ? r.customName || "(이름 없음)" : (products.find((p) => p.id === r.productId)?.name ?? r.customName),
          spec: r.spec,
          quantity: r.quantity,
          price: r.unitPrice,
          amount: r.quantity * r.unitPrice,
        })),
    [rows, products],
  );
  const mobileTotalAmount = mobileItems.reduce((sum, item) => sum + item.amount, 0);

  // 화면에 보여주는 합계가 실제 제출되는(itemsJson) 값과 항상 같도록,
  // 제출에서 제외되는 행(품목 미선택, 수량 0 이하)은 합계에서도 뺀다.
  const submittedRows = rows.filter(
    (row) =>
      (row.productId || (row.isCustomEntry && row.customName.trim())) &&
      row.quantity > 0,
  );
  const supplyAmount =
    submittedRows.reduce((sum, row) => sum + row.quantity * row.unitPrice, 0) +
    pc.amount;
  const taxAmount = calcOrderVat([...submittedRows.map((row) => row.quantity * row.unitPrice), pc.amount], "과세"); // 줄별 계산
  const total = supplyAmount + taxAmount;

  const itemsJson = JSON.stringify(buildSaleItemsPayload(submittedRows));

  // 위치가 2곳 이상인 품목만 뽑아서(0곳/1곳은 서버에서 자동 처리) 확인
  // 모달에 보여줄 형태로 정리한다. signature가 바뀌면(품목/수량이
  // 달라지면) 이전에 확인받았던 배분값은 더 이상 유효하지 않다고 보고
  // 다시 확인받는다.
  const multiLocationRaw = findMultiLocationItems(
    submittedRows.filter((r) => r.productId).map((r) => ({ productId: r.productId, quantity: r.quantity })),
    productLocations,
  );
  const multiLocationItems: MultiLocationItem[] = multiLocationRaw.map((m) => {
    const product = products.find((p) => p.id === m.productId);
    return {
      groupKey: m.productId,
      productId: m.productId,
      productName: product?.name ?? m.productId,
      spec: product?.spec ?? null,
      unit: product?.unit ?? "EA",
      quantity: m.quantity,
      locations: m.locations,
    };
  });
  const locationSignature = JSON.stringify(
    multiLocationRaw.map((m) => [m.productId, m.quantity]).sort((a, b) => (a[0] as string).localeCompare(b[0] as string)),
  );
  const locationAllocationsJson =
    confirmedAllocation && confirmedAllocation.signature === locationSignature
      ? JSON.stringify(confirmedAllocation.choices)
      : "[]";

  // 품목 그리드 칸 헤더 — 칸 오른쪽 경계에 드래그 손잡이를 같이 넣어서
  // 마우스로 끌어 너비를 직접 조절할 수 있게 한다.
  function resizableTh(
    col: keyof typeof colWidths,
    label: React.ReactNode,
    className?: string,
  ) {
    return (
      <ResizableTh
        className={className}
        width={colWidths[col]}
        resizing={resizingCol === col}
        onResizeStart={startResize(col)}
      >
        {label}
      </ResizableTh>
    );
  }

  const docSheetClass = useDocSheetClass();
  const appendRowIfFilled = () => {
    const filled = !!(rows[rows.length - 1]?.productId || rows[rows.length - 1]?.customName?.trim());
    if (filled) addRow();
    return filled;
  };
  const saveButtons = <FormSaveButtons isEdit={!!initial?.id} pending={pending} submitRef={submitRef} label={isReturn ? `반품 ${initial?.id ? "수정" : "등록"}` : submitLabel} />;

  return (
    <form
      ref={formRef}
      action={formAction}
      className={docSheetClass}
      onKeyDown={(e) => {
        preventEnterSubmit(e);
        // ESC = F7과 같은 "저장 후 닫기"(실패하면 에러만 뜨고 안 닫힘). 상단 ✕는 저장 없이 닫기. stopPropagation으로
        // 모달 셸/페이지의 "그냥 닫기" ESC가 같은 키에 반응해 저장 전에 닫히는 걸 막는다(자동완성 ESC는 캡처 단계에서 먼저 소비됨).
        if (e.key === "Escape") {
          e.stopPropagation();
          submitRef.current?.click();
        }
      }}
      onChangeCapture={() => setMessageDismissed(true)}
      onClickCapture={() => setMessageDismissed(true)}
      onSubmit={(e) => {
        lastSubmitterRef.current = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (multiLocationItems.length > 0 && locationSignature !== confirmedAllocation?.signature) {
          e.preventDefault();
          setAllocationModalOpen(true);
          return;
        }
        setMessageDismissed(false);
        // 제출 시점에 임시 계산을 같이 넘기고 나면 더 이상 필요 없으니
        // 지운다(모달 콜백으로 들어온 값은 애초에 localStorage에 쓴 적이
        // 없어 지울 것도 없다). 등록이 실패해도 계산 자체는 다시 하면
        // 되므로 감수할 만한 트레이드오프다.
        pc.clearStorageOnSubmit();
      }}
    >
      <div className="erp-doc-paper flex flex-col gap-6">
      <VoucherTitle title={isReturn ? "반품전표" : "매출전표"} savedAt={savedAt}>
        <VoucherDocNoChip value={docNo} onChange={setDocNo} />
        <VoucherToggleChip checked={isCarryover} onChange={setIsCarryover}>이월 처리</VoucherToggleChip>
        {initial?.id && isReturn && <VoucherChip tone="warning">반품</VoucherChip>}
        {initial?.id && isSample && <VoucherChip>샘플</VoucherChip>}
      </VoucherTitle>
      <PartyContextStrip kind="customer" partyId={customerId} partyName={customers.find((x) => x.id === customerId)?.name ?? ""} />
      <LocationAllocationModal
        open={allocationModalOpen}
        items={multiLocationItems}
        actionLabel={isReturn ? "반품 입고" : "출고"}
        onCancel={() => setAllocationModalOpen(false)}
        onConfirm={(result) => {
          const choices: LocationAllocationChoice[] = result.map((r) => ({
            productId: r.productId,
            allocations: r.allocations,
          }));
          setConfirmedAllocation({ signature: locationSignature, choices });
          setAllocationModalOpen(false);
          // 다음 렌더에서 hidden input이 최신 배분값으로 채워진 뒤 다시
          // 제출한다 — 이 클릭 핸들러 안에서 곧장 폼을 submit()하면 아직
          // state가 반영되기 전이라 방금 만든 배분값 없이 나갈 수 있다.
          // 원래 눌렀던 버튼("저장" vs "저장 후 계속 등록")으로 다시
          // 제출해야 그 의도가 유지된다.
          requestAnimationFrame(() => formRef.current?.requestSubmit(lastSubmitterRef.current ?? undefined));
        }}
      />
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      {backParam && <input type="hidden" name="back" value={backParam} />}
      <input type="hidden" name="doc_no" value={docNo} />
      {warehouses.length <= 1 && <input type="hidden" name="warehouse_id" value={warehouseId} />}
      <input
        type="hidden"
        name="payment_method"
        value={alwaysCredit ? "" : paymentMethod}
      />
      <input type="hidden" name="delivery_method" value={deliveryMethod} />
      <input type="hidden" name="tax_type" value={taxType} />
      <input type="hidden" name="evidence_type" value={evidenceType} />
      <input type="hidden" name="is_return" value={isReturn ? "1" : ""} />
      {isReturn && <input type="hidden" name="return_reason" value={returnReason} />}
      <input type="hidden" name="is_carryover" value={isCarryover ? "1" : ""} />
      <input type="hidden" name="is_sample" value={isSample ? "1" : ""} />
      <input type="hidden" name="items" value={itemsJson} />
      <input type="hidden" name="location_allocations" value={locationAllocationsJson} />
      <PaperCalcHiddenInputs pc={pc} />
      {importedTodoIds.length > 0 && (
        <input
          type="hidden"
          name="importedTodoIds"
          value={JSON.stringify(importedTodoIds)}
        />
      )}
      <PaperCalcOverrideInput pc={pc} />

      {showDraftBanner && <DraftResumeBanner onResume={resumeDraft} onDiscard={discardDraft} />}

      <PaperCalcLinkedGuide pc={pc} includeCopied />

      {isReturn && (
        <PageGuide tone="danger">
          <div className="erp-u-mb-8">
            반품으로 등록하면 이 품목 수량만큼 재고가 증가하고, 매출 합계·미수금에서는 차감됩니다.
          </div>
          <label className="erp-u-items-center erp-u-gap-6 erp-u-bold erp-u-inline-flex"
          >
            반품 사유
            <ErpSelect
              value={returnReason}
              onChange={setReturnReason}
              style={{ height: 26, fontSize: 12.5 }}
              options={RETURN_REASONS.map((reason) => ({ value: reason, label: reason }))}
            />
          </label>
        </PageGuide>
      )}

      {isCarryover && (
        <PageGuide tone="warning">
          거래일자는 {orderDate} 그대로 저장되고, 월별 리포트·대시보드 집계에서만{" "}
          {nextMonthLabel(orderDate)} 실적으로 잡힙니다. 목록/달력에는 오늘 처리한 건으로
          그대로 표시됩니다.
        </PageGuide>
      )}

      {isSample && (
        <PageGuide>
          샘플(무상증정)로 등록하면 모든 품목의 단가가 0원으로 고정되어 재고만
          차감되고 매출·세액에는 반영되지 않습니다. 증빙유형도 자동으로
          &quot;샘플증정&quot;으로 설정되어 세금계산서 발행 대상에서 빠집니다.
          매출목록에서는 &quot;샘플&quot; 배지로 거래처별 제공 이력을 구분해
          조회할 수 있습니다.
        </PageGuide>
      )}

      <div>
        <VoucherBasicHead actions={saveButtons} />
        {!!(messageDismissed ? undefined : state) && (
          <div style={{ padding: "8px 14px 0" }}>
            <FormMessage state={messageDismissed ? undefined : state} />
          </div>
        )}
        <NotesBanner partyLabel="거래처" partyNote={customers.find((c) => c.id === customerId)?.notes} items={noteItems} />
        <div className={`erp-field-grid${warehouses.length > 1 ? " erp-vh-wh" : ""}`}>
          <div className="erp-field erp-vf-hide erp-span-2">
            <label htmlFor="sale-docno">No</label>
            <input
              id="sale-docno"
              type="text"
              inputMode="numeric"
              placeholder="자동"
              value={docNo}
              onChange={(e) => setDocNo(e.target.value.replace(/[^0-9]/g, ""))}
              className="erp-input erp-u-w-full"
              title="비워두면 자동으로 채번됩니다. 인쇄되는 거래명세표의 No와 같은 번호입니다."
            />
          </div>
          <div className={`erp-field erp-vf-party erp-span-4 ${fieldStateClass(true, !!customerId)}`}>
            <label htmlFor="sale-customer">{VOUCHER_LABELS.sale.party}</label>
            <PartySearchSelect
              id="sale-customer"
              name="customer_id"
              parties={customers}
              value={customerId}
              onChange={handleCustomerChange} placeholder="출고처명 검색" hideNote
            />
            <PartyBalanceLine kind="customer" partyId={customerId} />
          </div>
          <div className="erp-field erp-vf-date erp-span-2">
            <label htmlFor="sale-order-date">{VOUCHER_LABELS.sale.date}</label>
            <input
              id="sale-order-date"
              name="order_date"
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="erp-input"
            />
          </div>
          {warehouses.length > 1 && (
            <div className="erp-field erp-vf-wh erp-span-2">
              <label htmlFor="sale-warehouse">{VOUCHER_LABELS.sale.warehouse}</label>
              <ErpSelect
                id="sale-warehouse"
                name="warehouse_id"
                value={warehouseId}
                onChange={setWarehouseId}
                required
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
          )}
          <div className={`erp-field erp-vf-deliv ${warehouses.length > 1 ? "erp-span-2" : "erp-span-4"}`}>
            <label htmlFor="sale-delivery-method">{VOUCHER_LABELS.sale.method}</label>
            <ErpSelect
              id="sale-delivery-method"
              value={deliveryMethod}
              onChange={setDeliveryMethod}
              options={[{ value: "", label: "-" }, ...DELIVERY_METHODS.map((m) => ({ value: m, label: m }))]}
            />
          </div>
          <div className="erp-field erp-vf-tax erp-span-2">
            <label htmlFor="sale-tax-type">과세구분</label>
            <ErpSelect
              id="sale-tax-type"
              value={taxType}
              onChange={setTaxType}
              options={TAX_TYPES.map((t) => ({ value: t, label: t }))}
            />
          </div>
          <div className="erp-field erp-vf-evid erp-span-4">
            <label htmlFor="sale-evidence-type">증빙유형</label>
            <ErpSelect
              id="sale-evidence-type"
              value={evidenceType}
              onChange={setEvidenceType}
              options={[{ value: "", label: "(미정)" }, ...EVIDENCE_TYPES.map((t) => ({ value: t, label: t }))]}
            />
          </div>
          <div className="erp-field erp-vf-memo erp-span-6">
            <label htmlFor="sale-memo">적요 (선택)</label>
            <input
              id="sale-memo"
              name="memo"
              autoComplete="off"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              className="erp-input erp-u-w-full"
            />
          </div>
          <PaymentMethodFields alwaysCredit={alwaysCredit} paymentMethod={paymentMethod} onPaymentMethodChange={setPaymentMethod} onAlwaysCreditChange={setAlwaysCredit} />
          <div className="erp-form-options">
            {!voucherLayout && <CarryoverToggle checked={isCarryover} onChange={setIsCarryover} monthLabel={nextMonthLabel(orderDate)} />}
            {!voucherLayout && <FormCheckOption checked={isSample} onChange={handleSampleChange} tone="info">샘플(무상증정)</FormCheckOption>}
            <AlwaysCreditOption checked={alwaysCredit} onChange={setAlwaysCredit} />
          </div>
        </div>
      </div>

      <div>
        <div
          className="erp-form-section-head erp-u-relative"
        >
          <span className="erp-eyebrow erp-u-m-0">품목</span>
          <div className="erp-item-toolbar">
            <QuickAddProductSearch
              products={products}
              onAdd={quickAddProduct}
            />
            <input aria-label="입고 조회 날짜"
              type="date"
              value={purchaseLookupDate}
              onChange={(e) => setPurchaseLookupDate(e.target.value)}
              className="erp-input"
              style={{ width: 130 }}
            />
            <button
              type="button"
              onClick={() => {
                setOpenTodos(null);
                loadPurchasesForDate();
              }}
              className="erp-btn erp-u-minw-0"
              disabled={loadingPurchases}
            >
              {loadingPurchases ? "불러오는 중..." : "입고 불러오기"}
            </button>
            <button
              type="button"
              onClick={() => {
                setPurchaseCandidates(null);
                loadOpenTodos();
              }}
              className="erp-btn erp-u-minw-0"
              disabled={loadingTodos}
            >
              {loadingTodos ? "불러오는 중..." : "할일 가져오기"}
            </button>
            <button
              type="button"
              onClick={addRow}
              className="erp-btn erp-u-minw-0"
            >
              + 품목 추가
            </button>
            <PaperCalcToolbarButtons pc={pc} enabled={paperCalcEnabled} />
          </div>

          {purchaseCandidates !== null && (
            <div className="erp-u-absolute erp-u-bg-panel erp-u-border erp-u-radius-xl erp-u-overflow-y-auto"
              style={{ top: "100%", right: 4, zIndex: 20, width: 420, maxWidth: "90vw", maxHeight: 320, boxShadow: "var(--erp-shadow-md)" }}
            >
              <div className="erp-u-flex erp-u-items-center erp-u-justify-between erp-u-bold erp-u-pad-6-10 erp-u-text-compact erp-u-bb-border"
              >
                <span>{purchaseLookupDate} 입고 품목</span>
                <button
                  type="button"
                  onClick={() => setPurchaseCandidates(null)}
                  className="erp-btn erp-btn-dark erp-btn-xs erp-u-minw-0"
                >
                  닫기
                </button>
              </div>
              {purchaseCandidates.length === 0 ? (
                <p className="erp-home-empty erp-u-p-10">
                  해당 날짜에 출고할 입고 품목이 없습니다(이미 출고된 입고는 표시되지 않습니다).
                </p>
              ) : (
                purchaseCandidates.map((item) => {
                  const added = addedPurchaseItemIds.has(item.id);
                  const isAdding = addingItemId === item.id;
                  return (
                    <div className="erp-u-flex erp-u-items-center erp-u-justify-between erp-u-gap-8 erp-u-pad-6-10 erp-u-text-compact erp-u-bb-divider"
                      key={item.id}
                    >
                      <div className="erp-u-minw-0">
                        <div className="erp-u-semibold">
                          {item.productName}
                        </div>
                        <div className="erp-u-muted erp-u-text-caption"
                        >
                          {item.supplierName} · {item.spec || "규격 미지정"} :{" "}
                          {formatNumber(item.quantity)}
                          {item.unit}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => addPurchaseItem(item)}
                        className="erp-btn erp-btn-xs erp-u-minw-0 erp-u-shrink-0"
                        disabled={added || isAdding}
                      >
                        {added ? "추가됨" : isAdding ? "추가 중..." : "추가"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {openTodos !== null && (
            <TodoImportPopover
              side="sale"
              todos={openTodos}
              importingId={importingTodoId}
              onImport={importTodoItems}
              onClose={() => setOpenTodos(null)}
            />
          )}
        </div>

        {/* 가로 칸이 10개 안팎이라 모바일에서 횡스크롤 압박이 심하다는
            지적에 따라, 768px 미만에서는 이 표 대신 아래 모바일 패널이
            보인다(Tailwind 반응형 클래스 — 순수 CSS라 서버/클라이언트
            렌더가 항상 같다, mobile-item-entry-panel.tsx 주석 참고). */}
        <div className="hidden md:block">
        <div
          className="erp-grid-wrap"
          style={{ minHeight: "50vh" }}
        >
          <table
            className="erp-grid"
            style={{ tableLayout: "fixed", width: "100%", minWidth: itemGridTotalWidth }}
          >
            <thead>
              <tr>
                {voucherLayout && <th className="erp-col-xxs">No</th>}
                {resizableTh("product", "품목")}
                {resizableTh("spec", "규격")}
                {resizableTh("lotNumber", "관리번호")}
                {!voucherLayout && resizableTh("unit", "단위")}
                {resizableTh("quantity", "수량", "num erp-th-key")}
                {resizableTh("price", "단가", "num erp-th-key")}
                {resizableTh("supplyAmount", "공급가액", "num")}
                {resizableTh("tax", "세액", "num")}
                {resizableTh("total", "합계", "num")}
                {voucherLayout && <th className="erp-col-xl">재고 → 출고 후</th>}
                {!voucherLayout && resizableTh("remark", "비고")}
                <th style={{ width: colWidths.actions }} />
              </tr>
            </thead>
            <tbody
              onKeyDown={(e) => {
                focusSameColumnNextRow(e);
                focusGridArrowNav(e);
                focusGridRowShortcuts(e, { onAppendRow: appendRowIfFilled, onUndo: undoRows, onRedo: redoRows });
              }}
            >
              <PaperCalcGridRows pc={pc} />
              {rows.map((row, rowIndex) => {
                const product = products.find((p) => p.id === row.productId);
                const stockProps = product && row.productId ? { stock: product.stock ?? 0, originalQty: originalQtyByProduct.get(row.productId) ?? 0, unit: product.unit ?? "", quantity: row.quantity, totalQty: rowQtyByProduct.get(row.productId) ?? row.quantity, isReturn, basePackageQty: product.base_package_qty, packageType: product.package_type } : null;
                const recentPrice = row.productId
                  ? resolvePrice(customerId, row.productId)
                  : 0;
                return (
                  <tr key={row.key}>
                    {voucherLayout && <td className="erp-u-muted num">{rowIndex + 1}</td>}
                    <td>
                      {row.isCustomEntry ? (
                        <input
                          type="text"
                          placeholder="품목명 직접입력 (예: 소프너 교체)"
                          aria-label="품목명 직접입력"
                          value={row.customName}
                          onChange={(e) =>
                            updateRow(row.key, { customName: e.target.value })
                          }
                          className="erp-input w-full"
                        />
                      ) : (
                        <>
                          <ProductSearchSelect
                            products={products}
                            value={row.productId}
                            onChange={(productId) =>
                              handleProductChange(row.key, productId)
                            }
                          />
                          {row.productId && <NoteDot note={resolveNote(customerId, row.productId)} />}
                        </>
                      )}
                      <CustomEntryToggle checked={row.isCustomEntry} onChange={(v) => toggleCustomEntry(row.key, v)} />
                    </td>
                    <SpecLotUnitCells
                      spec={row.spec}
                      manualSpec={row.manualSpec}
                      hasProduct={!!row.productId}
                      productSpec={product?.spec}
                      lotNumber={row.lotNumber}
                      unit={product?.unit}
                      onPatch={(patch) => updateRow(row.key, patch)}
                    />
                    <td className="num">
                      <QuantityWithBoxInput
                        quantity={row.quantity}
                        onQuantityChange={(n) =>
                          updateRow(row.key, { quantity: n })
                        }
                        allowFormula
                        formula={row.quantityFormula}
                        onFormulaChange={(f) => updateRow(row.key, { quantityFormula: f })}
                        basePackageQty={product?.base_package_qty} packageType={product?.package_type}
                      />
                    </td>
                    <td className="num">
                      <NumberInput
                        placeholder="단가"
                        value={row.unitPrice}
                        onChange={(n) => updateRow(row.key, { unitPrice: n })}
                        allowFormula
                        formula={row.unitPriceFormula}
                        onFormulaChange={(f) => updateRow(row.key, { unitPriceFormula: f })}
                        disabled={isSample || !row.manualPrice}
                        className="erp-input w-full disabled:bg-[var(--erp-bg-disabled)] disabled:text-[var(--erp-text-muted)]"
                      />
                      {row.productId && customerId && !isSample && (
                        <ManualPriceToggle
                          checked={row.manualPrice}
                          onChange={(manualPrice) =>
                            updateRow(row.key, { manualPrice, ...(manualPrice ? {} : { unitPrice: recentPrice }) })
                          }
                        />
                      )}
                    </td>
                    <td className="num">
                      {formatNumber((row.quantity * row.unitPrice))}원
                      {!voucherLayout && stockProps && <OrderRowStockHint {...stockProps} />}
                    </td>
                    <td
                      className="num erp-u-muted"
                    >
                      {formatNumber(calcVat(row.quantity * row.unitPrice))}
                      원
                    </td>
                    <td className="num erp-u-semibold">
                      {formatNumber((
                        row.quantity * row.unitPrice +
                        calcVat(row.quantity * row.unitPrice)
                      ))}
                      원
                    </td>
                    {voucherLayout && <td className="erp-u-nowrap">{stockProps && <OrderRowStockCell {...stockProps} />}{row.isCustomEntry && itemKinds.length > 0 && <CustomLineStatus kinds={itemKinds} kindId={row.kindId ?? null} cost={row.customCost ?? null} />}</td>}
                    <RemarkActionCells
                      remark={row.remark}
                      onRemarkChange={(remark) => updateRow(row.key, { remark })}
                      onInsert={() => insertRowAfter(row.key)}
                      onRemove={() => removeRow(row.key)}
                      canRemove={rows.length > 1}
                      rowOptions={rowOptionsOf(row, recentPrice)}
                      rowOptionsExtra={row.isCustomEntry && itemKinds.length > 0 ? <CustomLineOptions kinds={itemKinds} kindId={row.kindId ?? null} cost={row.customCost ?? null} onChange={(patch) => updateRow(row.key, patch)} onKindAdded={(k) => setItemKinds((prev) => (prev.some((x) => x.id === k.id) ? prev : [...prev, k]))} /> : undefined}
                    />
                  </tr>
                );
              })}
              <VoucherAddRow colSpan={11} onAdd={addRow} />
            </tbody>
            <tfoot>
              <OrderTotalsRow count={rows.filter((r) => r.productId || r.customName).length} quantity={rows.reduce((n, r) => n + r.quantity, 0)} qtyLines={rows.filter((r) => r.productId).map((r) => ({ quantity: r.quantity, unit: products.find((p) => p.id === r.productId)?.unit }))} supply={supplyAmount} tax={taxAmount} total={total} classicSpans={[6, 5]} voucherLeadSpan={4} voucherTrailSpan={2} />
            </tfoot>
          </table>
        </div>
        </div>

        <div className="md:hidden">
          <MobileItemEntryPanel
            products={products}
            quickPicks={mobileQuickPicks}
            items={mobileItems}
            priceLabel="판매단가"
            totalAmount={mobileTotalAmount}
            onQuickAdd={(productId) => addMobileItem(productId, 1, resolvePrice(customerId, productId))}
            onAdd={addMobileItem}
            onUpdateQuantity={(key, quantity) => updateRow(key, { quantity })}
            onUpdatePrice={(key, price) => updateRow(key, { unitPrice: price, manualPrice: true })}
            onRemove={removeRow}
            resolvePrice={(productId) => resolvePrice(customerId, productId)}
          />
        </div>

        <VoucherWarning shortages={stockShortages} />
        <KeyboardHintBar items={ORDER_GRID_KEY_HINTS} />

        {rows.some(
          (r) =>
            r.productId && customerId && getHistoryFor(r.productId).length > 0,
        ) && (
          <div style={{ paddingTop: 8 }}>
            {rows
              .filter((r) => r.productId && customerId)
              .map((r) => {
                const hist = getHistoryFor(r.productId);
                if (!hist.length) return null;
                const product = products.find((p) => p.id === r.productId);
                return (
                  <div
                    key={r.key}
                    className="mb-1 flex items-center gap-2 text-xs"
                  >
                    <span className="erp-u-muted">
                      {product?.name}
                      {product?.spec && ` (${product.spec})`}:
                    </span>
                    <PriceHistoryHint history={hist} />
                    {hist[0]?.lotNumber && (
                      <span className="erp-u-muted">
                        · 최근 관리번호 {hist[0].lotNumber}
                      </span>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
      <VoucherFooter supply={supplyAmount} tax={taxAmount} total={total} actions={saveButtons} />
      </div>
    </form>
  );
}
