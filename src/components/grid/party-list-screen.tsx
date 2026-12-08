import { createClient } from "@/lib/supabase/server";
import { fetchAllRows, fetchLimitedRows, selectInChunks } from "@/lib/fetch-all-rows";
import { matchesSearch } from "@/lib/search-match";
import { getAllCustomerBalances, getAllSubcontractorBalances, getAllSupplierBalances, daysSince, type PartyBalance } from "@/lib/ar-ap";
import { PARTY_BALANCE_PAGE, PARTY_KIND_TEXT, type PartyKind } from "@/lib/party-kind";
import { kstDateStrOffset } from "@/lib/kst-date";
import { fetchCustomerLastOrderDates, fetchSupplierLastOrderDates } from "@/lib/party-last-order";
import { PartyPageA } from "@/components/grid/party-page-a";
import { canViewPage } from "@/lib/department-page-access";
import { bulkDeleteCustomers } from "@/app/(dashboard)/customers/actions";
import { bulkDeleteSuppliers } from "@/app/(dashboard)/suppliers/actions";
import { bulkDeleteSubcontractors } from "@/app/(dashboard)/subcontractors/actions";
import type { PartyListRow } from "@/components/grid/party-list-a";

const DEFAULT_LIST_LIMIT = 300;
const LIST_LIMIT_STEP = 300;

// 거래처·공급처·하청업체가 목록에서 쓰는 칸만 모은 공통 모양(코드 칸 이름만 테이블마다 다르다)
type PartyDbRow = {
  id: string;
  code: string | null;
  name: string;
  business_number: string | null;
  contact_name: string | null;
  representative_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  payment_terms: string | null;
};

const KIND = {
  customer: {
    listPath: "/customers",
    title: "거래처관리 > 출고처관리",
    placeholder: "업체명, 사업자번호, 담당자 검색",
    deleteWarning: "관련 매출 내역이 있는 거래처는 삭제되지 않습니다.",
    empty: "조건에 맞는 거래처가 없습니다.",
    excel: "/api/customers/export",
  },
  supplier: {
    listPath: "/suppliers",
    title: "거래처관리 > 공급처관리",
    placeholder: "업체명, 사업자번호, 담당자 검색",
    deleteWarning: "관련 매입 내역이 있는 공급처는 삭제되지 않습니다.",
    empty: "조건에 맞는 공급처가 없습니다.",
    excel: undefined,
  },
  subcontractor: {
    listPath: "/subcontractors",
    title: "생산관리 > 하청업체관리",
    placeholder: "업체명, 담당자, 연락처 검색",
    deleteWarning: "발급된 포털 계정도 함께 삭제됩니다.",
    empty: "조건에 맞는 업체가 없습니다.",
    excel: "/api/subcontractor-payables/export",
  },
} as const;

type Supabase = Awaited<ReturnType<typeof createClient>>;

// 거래처/공급처/하청업체 한 줄을 공통 모양으로 — 칸 이름만 맞춰 준다(하청업체는 없는 칸이 비어 있다).
function toDbRow(kind: PartyKind, r: Record<string, unknown>): PartyDbRow {
  const s = (k: string) => (r[k] as string | null | undefined) ?? null;
  return {
    id: r.id as string,
    code: kind === "subcontractor" ? null : s(kind === "customer" ? "customer_code" : "supplier_code"),
    name: r.name as string,
    business_number: s("business_number"),
    contact_name: s("contact_name"),
    representative_name: s("representative_name"),
    phone: s("phone"),
    email: s("email"),
    address: s("address"),
    notes: s("notes"),
    payment_terms: s("payment_terms"),
  };
}

async function fetchParties(supabase: Supabase, kind: PartyKind, opts: { all: true } | { limit: number } | { ids: string[] }) {
  const table = kind === "customer" ? "customers" : kind === "supplier" ? "suppliers" : "subcontractors";
  // 하청업체는 포털 계정 같은 민감한 칸이 있어 목록에 쓰는 칸만 읽는다.
  const columns = kind === "subcontractor" ? "id, name, contact_name, phone" : "*";
  const base = () => supabase.from(table).select(columns as "*").order("created_at", { ascending: false });
  if ("ids" in opts) {
    // 잔액이 있는 거래처만 id로 가져온다 — 최근 등록순 상한(limit)에 걸려 오래된 거래처가 빠지지 않게(id 목록은 공용 헬퍼가 나눠 묻는다).
    const { data, error } = await selectInChunks<Record<string, unknown>, string>(opts.ids, (chunk) => supabase.from(table).select(columns as "*").in("id", chunk));
    if (error) throw new Error(error.message);
    return { rows: data.map((r) => toDbRow(kind, r)), hasMore: false };
  }
  if ("all" in opts) {
    const rows = await fetchAllRows<Record<string, unknown>>((from, to) => base().range(from, to) as never);
    return { rows: rows.map((r) => toDbRow(kind, r)), hasMore: false };
  }
  const result = await fetchLimitedRows<Record<string, unknown>>((from, to) => base().range(from, to) as never, opts.limit);
  return { rows: result.rows.map((r) => toDbRow(kind, r)), hasMore: result.hasMore };
}

// 거래처·공급처관리(모던 A형) 서버 화면 — 목록 한 화면에 잔액·연체 열이 같이 있다(예전 미수금·미지급금현황은 이 화면의 [미수 있음] 필터로 합쳤다).
// 잔액·연체 정보는 "잔액 보기 권한"(department-page-access의 /receivables·/payables 키)이 있는 계정에만 서버가 계산해 내려보낸다 — 권한이 없으면 금액을 아예 읽지 않고, 열·요약·필터도 화면에 없다.
// 최근 등록순 상한(300)까지만 불러오므로, 권한이 있을 때는 잔액이 있는 곳을 상한 밖에서도 함께 불러와 [미수 있음]·[연체] 필터가 빠짐없이 나오게 한다(검색하면 전체).
export async function PartyListScreen({
  kind,
  searchParams,
}: {
  kind: PartyKind;
  searchParams: Promise<{ q?: string; limit?: string; filter?: string }>;
}) {
  const cfg = KIND[kind];
  const text = PARTY_KIND_TEXT[kind];
  const { q, limit: limitParam, filter: filterParam } = await searchParams;
  const parsedLimit = limitParam ? parseInt(limitParam, 10) : NaN;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_LIST_LIMIT;
  const keyword = q?.trim().toLowerCase();
  const supabase = await createClient();
  const showBalance = await canViewPage(supabase, PARTY_BALANCE_PAGE[kind]);
  const initialFilter = showBalance && (filterParam === "balance" || filterParam === "overdue") ? filterParam : "all";

  // 잔액(미수/미지급)은 보조 정보라 실패해도 목록은 뜬다.
  const loadBalances = (): Promise<PartyBalance[]> =>
    kind === "customer" ? getAllCustomerBalances(supabase) : kind === "supplier" ? getAllSupplierBalances(supabase) : getAllSubcontractorBalances(supabase);
  const balances = showBalance ? await loadBalances().catch(() => [] as PartyBalance[]) : [];
  const balanceMap = new Map(balances.map((b) => [b.id, b]));

  const found = await fetchParties(supabase, kind, keyword ? { all: true } : { limit });
  let parties = found.rows;
  if (!keyword && showBalance) {
    const have = new Set(parties.map((x) => x.id));
    const extraIds = balances.filter((b) => b.balance !== 0 && !have.has(b.id)).map((b) => b.id);
    if (extraIds.length) parties = [...parties, ...(await fetchParties(supabase, kind, { ids: extraIds })).rows];
  }
  if (keyword) {
    parties = parties.filter((c) => matchesSearch(keyword, c.name, c.business_number, c.contact_name, c.phone, c.email, c.representative_name, c.address, c.notes));
  }

  // 하청업체는 "최근 거래일"을 계산하지 않는다(전표가 아니라 공정 단계라 기준이 다르다) — 빈 값.
  const lastOrderMap =
    kind === "subcontractor" ? new Map<string, string>() : await (kind === "customer" ? fetchCustomerLastOrderDates : fetchSupplierLastOrderDates)(supabase, parties.map((x) => x.id));
  const rows: PartyListRow[] = parties.map((c) => {
    const b = balanceMap.get(c.id);
    return {
      id: c.id,
      code: c.code ?? "",
      name: c.name,
      person: c.representative_name ?? c.contact_name,
      phone: c.phone,
      email: c.email,
      businessNumber: c.business_number,
      address: c.address,
      paymentTerms: c.payment_terms,
      total: b?.total ?? 0,
      paid: b?.paid ?? 0,
      balance: b?.balance ?? 0,
      daysOverdue: b && b.balance > 0 && b.oldestUnpaidDate ? daysSince(b.oldestUnpaidDate) : 0,
      lastOrderDate: lastOrderMap.get(c.id) ?? null,
    };
  });

  const currentPath = cfg.listPath;
  const moreParams = new URLSearchParams();
  if (q) moreParams.set("q", q);
  moreParams.set("limit", String(limit + LIST_LIMIT_STEP));

  return (
    <PartyPageA
      kind={kind}
      title={cfg.title}
      basePath={cfg.listPath}
      listPath={currentPath}
      excelHref={cfg.excel}
      showBalance={showBalance}
      initialFilter={initialFilter}
      rows={rows}
      detailHrefBase={cfg.listPath}
      recentSince={kstDateStrOffset(-30)}
      q={q}
      hasMore={found.hasMore}
      moreHref={`${currentPath}?${moreParams.toString()}`}
      moreStep={LIST_LIMIT_STEP}
      partyLabel={text.partyLabel}
      balanceLabel={text.balanceLabel}
      searchPlaceholder={cfg.placeholder}
      bulkDeleteAction={kind === "customer" ? bulkDeleteCustomers : kind === "supplier" ? bulkDeleteSuppliers : bulkDeleteSubcontractors}
      warningText={cfg.deleteWarning}
      emptyMessage={cfg.empty}
    />
  );
}
