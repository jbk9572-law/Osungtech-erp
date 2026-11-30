"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getGridColumnVisibility, saveGridColumnVisibility } from "@/lib/grid-column-visibility-actions";
import { ListToolbar, ToolbarKey } from "@/components/erp/list-toolbar";
import { useThemeFeatures } from "@/lib/erp-theme-features";
import { currentMonth, getMonthRange, shiftMonth, type DatePreset } from "@/lib/date-presets";

// 목록·보고서 공용 "조회 도구줄" — 어느 화면이든 한 줄, 같은 순서(개발헌법 3번):
//   [조회 F5] [작업 버튼…] | [도구…] | [◀ 기간 ▶] | 검색 칸
// 조회·기간·검색은 이 부품이 한 곳에서 정한다 — 화면은 값(기간·검색어·자리표시)과 버튼만 넘긴다.
// 폼은 비어 있는 <form id>이고 입력칸은 form="id" 속성으로 붙는다: 도구줄은 화면 위쪽 자리(포털)에 그려질 수 있어 DOM이 폼 밖에 놓이기 때문이다.
// 모던이 아니면(appChrome 없음) legacy(예전 칩+폼 줄)를 그대로 그린다 — 클래식은 동결.
export function ListFilterBar({
  formId,
  basePath,
  from,
  to,
  month,
  asOf,
  q,
  searchPlaceholder,
  actions,
  tools,
  presets = [],
  monthButtons = [],
  hidden,
  legacy,
  after,
  extra,
  showReset,
}: {
  formId: string;
  basePath: string;
  /** 기간 조회(시작·종료일) 화면 — from/to를 주면 [◀ 기간 ▶] */
  from?: string;
  to?: string;
  /** 기준월(YYYY-MM) 화면 — month를 주면 [◀ 2026년 11월 ▶] */
  month?: string;
  /** 기준일(YYYY-MM-DD) 화면(예: 기준일 재고) — 주면 [기준일 ▢] 칸. 값이 없으면 ""(= 오늘 기준) */
  asOf?: string;
  q?: string;
  /** 주면 검색 칸을 그린다(조건이 검색뿐이거나 기간이 없는 화면은 생략 가능) */
  searchPlaceholder?: string;
  actions?: ReactNode;
  tools?: ReactNode;
  presets?: DatePreset[];
  monthButtons?: DatePreset[];
  /** 조회할 때 같이 보내야 하는 주소 값(보기 방식 view 등) */
  hidden?: Record<string, string>;
  legacy: ReactNode;
  /** 모던에서만 도구줄 바로 아래에 그리는 내용(보기 전환 탭 등) — 클래식은 legacy 안에 이미 들어 있다 */
  after?: ReactNode;
  /** 추가 선택 칸(창고·품목 같은 드롭다운) — 기간과 검색 사이. 입력칸에는 form={formId}를 달아야 조회에 같이 실린다 */
  extra?: ReactNode;
  showReset?: boolean;
}) {
  const { appChrome } = useThemeFeatures();
  if (!appChrome) return <>{legacy}</>;
  return (
    <>
      <FilterBarForm formId={formId} basePath={basePath} hidden={hidden} />
      <ListToolbar
        actions={
          <>
            <QueryButton formId={formId} />
            {actions}
          </>
        }
        tools={tools}
        filters={<FilterControls formId={formId} basePath={basePath} from={from} to={to} month={month} asOf={asOf} q={q} searchPlaceholder={searchPlaceholder} presets={presets} monthButtons={monthButtons} showReset={showReset} extra={extra} />}
      />
      {after}
    </>
  );
}

/** 조회 조건을 보내는 빈 GET 폼 — 입력칸은 form="id" 속성으로 붙는다(도구줄이 화면 위쪽 자리에 그려져도 제출되게). */
export function FilterBarForm({ formId, basePath, hidden }: { formId: string; basePath: string; hidden?: Record<string, string> }) {
  return (
    <form id={formId} method="get" action={basePath}>
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </form>
  );
}

/** 도구줄 맨 앞 [조회 F5] — 폼(formId)을 제출한다. */
export function QueryButton({ formId }: { formId: string }) {
  return (
    <button type="submit" form={formId} className="erp-btn erp-btn-primary erp-u-nowrap erp-tb-query">
      조회 <ToolbarKey>F5</ToolbarKey>
    </button>
  );
}

/** 도구줄의 조건 칸들: [기간 또는 기준월] [추가 선택 칸(extra)] 검색 — 해당 없는 칸은 그리지 않는다. */
export function FilterControls({
  formId,
  basePath,
  from,
  to,
  month,
  asOf,
  q,
  searchPlaceholder,
  presets = [],
  monthButtons = [],
  showReset,
  extra,
}: {
  formId: string;
  basePath: string;
  from?: string;
  to?: string;
  month?: string;
  asOf?: string;
  q?: string;
  searchPlaceholder?: string;
  presets?: DatePreset[];
  monthButtons?: DatePreset[];
  showReset?: boolean;
  extra?: ReactNode;
}) {
  return (
    <>
      {((from && to) || presets.length > 0) && <PeriodControl formId={formId} basePath={basePath} from={from ?? ""} to={to ?? ""} presets={presets} monthButtons={monthButtons} showReset={!!showReset} />}
      {month && <MonthControl formId={formId} month={month} />}
      {asOf !== undefined && <AsOfControl formId={formId} value={asOf} />}
      {extra}
      {searchPlaceholder && (
        <input
          type="text"
          name="q"
          form={formId}
          className="erp-input erp-fb-search"
          autoComplete="off"
          defaultValue={q ?? ""}
          placeholder={searchPlaceholder}
          aria-label="검색"
        />
      )}
    </>
  );
}

/** 기준일 칸 — 고르면 바로 조회한다. 값이 있으면 [오늘]로 지운다(오늘 기준으로 돌아감). 기준월(MonthControl)과 같은 모양의 공용 칸. */
function AsOfControl({ formId, value }: { formId: string; value: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const submit = () => (document.getElementById(formId) as HTMLFormElement | null)?.requestSubmit();
  return (
    <span className="erp-fb-period">
      <span className="erp-fb-label">기준일</span>
      <input
        ref={ref}
        type="date"
        name="asof"
        form={formId}
        className="erp-input"
        autoComplete="off"
        defaultValue={value}
        aria-label="기준일 — 그날까지의 입출고로 계산한 재고"
        title="그날까지의 입출고로 계산한 재고를 봅니다(조회용). 비우면 오늘 기준입니다."
        onChange={submit}
      />
      {value && (
        <button
          type="button"
          className="erp-btn erp-btn-sm"
          onClick={() => {
            if (ref.current) ref.current.value = "";
            submit();
          }}
        >
          오늘
        </button>
      )}
    </span>
  );
}

function MonthControl({ formId, month }: { formId: string; month: string }) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const ref = useRef<HTMLInputElement>(null);
  function go(m: string) {
    if (ref.current) ref.current.value = m;
    setOpen(false);
    (document.getElementById(formId) as HTMLFormElement | null)?.requestSubmit();
  }
  const label = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
  const thisMonth = currentMonth();
  return (
    <span className="erp-fb-period">
      <input ref={ref} type="hidden" name="month" form={formId} defaultValue={month} />
      <button type="button" className="erp-btn erp-btn-sm erp-u-minw-0" aria-label="이전 달" onClick={() => go(shiftMonth(month, -1))}>
        ◀
      </button>
      <button type="button" className="erp-btn erp-fb-period-main" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="erp-fb-label">기준월</span>
        <b>{label}</b> ▾
      </button>
      <button type="button" className="erp-btn erp-btn-sm erp-u-minw-0" aria-label="다음 달" onClick={() => go(shiftMonth(month, 1))}>
        ▶
      </button>
      {open && (
        <>
          <div className="erp-fb-backdrop" onClick={() => setOpen(false)} aria-hidden />
          <div className="erp-fb-pop" role="dialog" aria-label="기준월 선택">
            <div className="erp-fb-pop-group">
              <b>빠른 선택</b>
              <button type="button" className={`erp-date-preset-btn${month === thisMonth ? " active" : ""}`} onClick={() => go(thisMonth)}>
                이번 달
              </button>
              <button type="button" className="erp-date-preset-btn" onClick={() => go(shiftMonth(thisMonth, -1))}>
                지난달
              </button>
            </div>
            <div className="erp-fb-pop-group">
              <b>
                <button type="button" className="erp-btn erp-btn-xs erp-u-minw-0" aria-label="이전 해" onClick={() => setYear((y) => y - 1)}>
                  ◀
                </button>{" "}
                {year}년{" "}
                <button type="button" className="erp-btn erp-btn-xs erp-u-minw-0" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}>
                  ▶
                </button>
              </b>
              <div className="erp-fb-pop-months">
                {Array.from({ length: 12 }, (_, i) => {
                  const m = `${year}-${String(i + 1).padStart(2, "0")}`;
                  return (
                    <button key={m} type="button" className={`erp-date-preset-btn${m === month ? " active" : ""}`} onClick={() => go(m)}>
                      {i + 1}월
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </span>
  );
}

function monthOf(from: string, to: string): string | null {
  const m = from.slice(0, 7);
  const r = getMonthRange(m);
  return r.from === from && r.to === to ? m : null;
}

function PeriodControl({
  formId,
  basePath,
  from,
  to,
  presets,
  monthButtons,
  showReset,
}: {
  formId: string;
  basePath: string;
  from: string;
  to: string;
  presets: DatePreset[];
  monthButtons: DatePreset[];
  showReset: boolean;
}) {
  const [open, setOpen] = useState(false);
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);
  const month = from && to ? monthOf(from, to) : null;

  function go(f: string, t: string) {
    if (fromRef.current) fromRef.current.value = f;
    if (toRef.current) toRef.current.value = t;
    setOpen(false);
    (document.getElementById(formId) as HTMLFormElement | null)?.requestSubmit();
  }
  function shift(delta: number) {
    const r = getMonthRange(shiftMonth(month ?? (from ? from.slice(0, 7) : currentMonth()), delta));
    go(r.from, r.to);
  }
  const label = month ? `${month.slice(0, 4)}년 ${Number(month.slice(5))}월` : from && to ? `${from.slice(5)} ~ ${to.slice(5)}` : "전체";

  return (
    <span className="erp-fb-period">
      <input ref={fromRef} type="hidden" name="from" form={formId} defaultValue={from} />
      <input ref={toRef} type="hidden" name="to" form={formId} defaultValue={to} />
      <button type="button" className="erp-btn erp-btn-sm erp-u-minw-0" aria-label="이전 달" onClick={() => shift(-1)}>
        ◀
      </button>
      <button type="button" className="erp-btn erp-fb-period-main" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="erp-fb-label">기간</span>
        <b>{label}</b> ▾
      </button>
      <button type="button" className="erp-btn erp-btn-sm erp-u-minw-0" aria-label="다음 달" onClick={() => shift(1)}>
        ▶
      </button>
      {open && (
        <>
          <div className="erp-fb-backdrop" onClick={() => setOpen(false)} aria-hidden />
          <div className="erp-fb-pop" role="dialog" aria-label="기간 선택">
            <div className="erp-fb-pop-group">
              <b>빠른 선택</b>
              {presets.map((p) => (
                <button key={p.label} type="button" className={`erp-date-preset-btn${from === p.from && to === p.to ? " active" : ""}`} onClick={() => go(p.from, p.to)}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="erp-fb-pop-group">
              <b>월 바로 선택</b>
              <div className="erp-fb-pop-months">
                {monthButtons.map((p) => (
                  <button key={p.label} type="button" className={`erp-date-preset-btn${from === p.from && to === p.to ? " active" : ""}`} onClick={() => go(p.from, p.to)}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="erp-fb-pop-group">
              <b>직접 지정</b>
              <span className="erp-fb-pop-range">
                <input type="date" className="erp-input" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} aria-label="시작일" />
                ~
                <input type="date" className="erp-input" value={customTo} onChange={(e) => setCustomTo(e.target.value)} aria-label="종료일" />
                <button type="button" className="erp-btn erp-btn-primary erp-btn-sm" onClick={() => customFrom && customTo && go(customFrom, customTo)}>
                  적용
                </button>
              </span>
            </div>
            {showReset && (
              <div className="erp-fb-pop-group">
                <a href={basePath} className="erp-btn erp-btn-sm">
                  조건 초기화
                </a>
              </div>
            )}
          </div>
        </>
      )}
    </span>
  );
}

export type ExtraFilterDef = { key: string; label: string; placeholder: string };

/** 사용자 정의 필터 — [필터 ＋]로 이 화면에서 쓸 수 있는 추가 조건(출고처·규격 …)을 골라 도구줄에 붙인다.
 *  고른 조합은 계정별로 저장된다(기존 화면 설정 저장소 재사용 — grid_key "list-filters:<화면>", 자기 행만 읽고 쓰는 규칙). 화면이 정한 목록(defs) 밖의 조건은 받지 않는다. */
export function ExtraFilters({ formId, screenKey, defs, values }: { formId: string; screenKey: string; defs: ExtraFilterDef[]; values: Record<string, string | undefined> }) {
  const allowed = new Set(defs.map((d) => d.key));
  const [enabled, setEnabled] = useState<string[]>(() => defs.filter((d) => values[d.key]).map((d) => d.key));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getGridColumnVisibility(`list-filters:${screenKey}`)
      .then((saved) => {
        if (cancelled || !saved) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 추가 조건을 마운트 뒤 한 번 불러온다
        setEnabled((cur) => Array.from(new Set([...cur, ...saved.filter((k) => allowed.has(k))])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);

  // 지금 결과를 실제로 걸러내고 있는 추가 조건 수(조건 칸이 도구줄에 있고 값이 들어 있는 것) — 필터 버튼의 배지로 보여준다(좁은 화면은 아이콘뿐이라 이 숫자가 단서다).
  const activeCount = defs.filter((d) => enabled.includes(d.key) && values[d.key]).length;

  function toggle(key: string) {
    const next = enabled.includes(key) ? enabled.filter((k) => k !== key) : [...enabled, key];
    setEnabled(next);
    saveGridColumnVisibility(`list-filters:${screenKey}`, next).catch(() => undefined);
  }

  return (
    <>
      {defs
        .filter((d) => enabled.includes(d.key))
        .map((d) => (
          <input
            key={d.key}
            type="text"
            name={d.key}
            form={formId}
            className="erp-input erp-fb-extra"
            autoComplete="off"
            defaultValue={values[d.key] ?? ""}
            placeholder={d.placeholder}
            aria-label={d.label}
          />
        ))}
      <span className="erp-fb-period">
        <button type="button" className="erp-btn erp-u-nowrap" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          필터 ＋
          {activeCount > 0 && (
            <span className="erp-fb-badge" aria-label={`적용 중인 추가 조건 ${activeCount}개`}>
              {activeCount}
            </span>
          )}
        </button>
        {open && (
          <>
            <div className="erp-fb-backdrop" onClick={() => setOpen(false)} aria-hidden />
            <div className="erp-fb-pop erp-fb-pop-narrow" role="dialog" aria-label="추가 조건">
              <div className="erp-fb-pop-group">
                <b>추가 조건 (체크하면 도구줄에 생깁니다)</b>
                {defs.map((d) => (
                  <label key={d.key} className="erp-fb-check">
                    <input type="checkbox" checked={enabled.includes(d.key)} onChange={() => toggle(d.key)} /> {d.label}
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
      </span>
    </>
  );
}
