import { ListTitleBar } from "@/components/erp/page-header";
import { ListSearchForm } from "@/components/erp/list-search-form";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { PartyListA, type PartyListRow } from "@/components/grid/party-list-a";
import type { FormState } from "@/components/form-message";
import { formatNumber } from "@/lib/format-number";
import { LoadMoreButton } from "@/components/erp/load-more-button";
import type { PartyKind } from "@/lib/party-kind";

// 거래처·공급처관리 A형(업무 목록) 화면의 서버 틀 — 제목줄 + 도구 줄(조회·신규·수정·삭제·엑셀·열 설정, PartyListA 안) + 검색 + 표/패널(PartyListA) + 더보기.
// 두 화면이 같은 틀을 쓰도록 한 곳에서 그린다. 신규·수정은 C형 모달(`${basePath}/new`, `${basePath}/[id]` 가로채기 경로).
export function PartyPageA({
  kind,
  title,
  basePath,
  rows,
  detailHrefBase,
  recentSince,
  q,
  hasMore,
  moreHref,
  moreStep,
  partyLabel,
  balanceLabel,
  searchPlaceholder,
  bulkDeleteAction,
  warningText,
  emptyMessage,
  excelHref,
  listPath,
  showBalance,
  initialFilter,
}: {
  kind: PartyKind;
  title: string;
  basePath: string;
  rows: PartyListRow[];
  detailHrefBase: string;
  recentSince: string;
  q?: string;
  hasMore: boolean;
  moreHref: string;
  moreStep: number;
  partyLabel: string;
  balanceLabel: string;
  searchPlaceholder: string;
  bulkDeleteAction: (state: FormState, formData: FormData) => Promise<FormState>;
  warningText: string;
  emptyMessage: string;
  /** 전체 목록 엑셀 내려받기 경로 — 없으면 [엑셀] 버튼을 그리지 않는다. */
  excelHref?: string;
  /** 이 화면의 실제 주소(검색 초기화 링크용) — 기본은 basePath. 미수금현황처럼 같은 목록을 다른 주소로 보여 줄 때만 다르다. */
  listPath?: string;
  /** 잔액 보기 권한이 있는가 — 없으면 잔액·연체 열·요약·필터를 그리지 않는다(서버도 금액을 보내지 않는다). */
  showBalance: boolean;
  /** 처음 켜 둘 필터 — 옛 미수금현황 주소가 [미수 있음]으로 이동할 때. */
  initialFilter: "all" | "balance" | "overdue";
}) {
  const formId = `${kind}s-search-form`;
  return (
    <div>
      <KeyboardShortcuts
        shortcuts={{
          F2: { href: `${basePath}/new` },
          F5: { submitFormSelector: `#${formId}` },
          Escape: { href: "/dashboard" },
        }}
      />
      <ListTitleBar title={<>{title}</>} />
      <PartyListA
        kind={kind}
        rows={rows}
        hrefBase={basePath}
        detailHrefBase={detailHrefBase}
        recentSince={recentSince}
        partyLabel={partyLabel}
        balanceLabel={balanceLabel}
        searchSlot={
          <ListSearchForm formId={formId} q={q} placeholder={searchPlaceholder} ariaLabel={`${partyLabel} 검색`} resetHref={listPath ?? basePath} hideSubmit />
        }
        searchFormId={formId}
        newHref={`${basePath}/new`}
        excelHref={excelHref}
        showBalance={showBalance}
        initialFilter={initialFilter}
        partial={!q && hasMore}
        bulkDeleteAction={bulkDeleteAction}
        warningText={warningText}
        emptyMessage={emptyMessage}
      />
      {!q && hasMore && (
        <div className="erp-u-p-8">
          <LoadMoreButton href={moreHref} className="erp-btn erp-u-w-full">
            더보기 ({formatNumber(moreStep)}개 더)
          </LoadMoreButton>
        </div>
      )}
    </div>
  );
}
