import { NewButton } from "@/components/erp/list-toolbar";
import Link from "next/link";
import { createClient, getUser } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader, FormSection } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { GridBadge } from "@/components/grid/badge";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { ClockInOutPanel } from "@/components/clock-in-out-panel";
import { GuardedLink } from "@/components/erp/guarded-link";
import { InlineConfirmDelete } from "@/components/inline-confirm-delete";
import { LeaveDecisionButton } from "@/components/leave-decision-button";
import { clockIn, clockOut, decideLeaveRequest, cancelLeaveRequest, cancelAttendanceCorrection } from "@/app/(dashboard)/hr/actions";
import { formatKstTime, todayKstStr } from "@/lib/kst-date";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { haversineDistanceMeters } from "@/lib/geo";
import { LEAVE_UNIT_LABEL, type LeaveUnit } from "@/lib/leave-unit";
import { getWeekRange, sumWorkedHours, weeklyHoursTone, WEEKLY_HOURS_WARNING } from "@/lib/weekly-hours";
import { requireFeatureEnabled } from "@/lib/require-feature-enabled";
import { formatNumber } from "@/lib/format-number";
import { resolveStatusLabel } from "@/lib/status-label";
import { isMonthStr, MonthNav, shiftMonthStr } from "@/components/erp/month-nav";

const STATUS_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "danger" }> = {
  pending: { label: "대기", tone: "warn" },
  approved: { label: "승인", tone: "ok" },
  rejected: { label: "반려", tone: "danger" },
};

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const supabase = await createClient();
  await requireFeatureEnabled(supabase, "hr");
  const user = await getUser();
  const { isAdmin } = await getCurrentActor(supabase);
  const { month: monthParam } = await searchParams;
  const today = todayKstStr();
  const currentMonth = today.slice(0, 7);
  const month = isMonthStr(monthParam) ? monthParam : currentMonth;
  const year = Number(today.slice(0, 4));
  const week = getWeekRange(today);

  const [
    { data: todayRecord },
    { data: myLeaves },
    { data: myCorrections },
    { data: balance },
    profiles,
    { data: company },
    myWeekRecords,
  ] = await Promise.all([
      supabase
        .from("attendance_records")
        .select(
          "clock_in_at, clock_out_at, clock_in_lat, clock_in_lng, clock_in_accuracy_m, clock_out_lat, clock_out_lng, clock_out_accuracy_m"
        )
        .eq("user_id", user!.id)
        .eq("work_date", today)
        .maybeSingle(),
      supabase
        .from("leave_requests")
        .select("id, start_date, end_date, days, leave_unit, reason, status, created_at, approval_document_id")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("attendance_correction_requests")
        .select("id, work_date, requested_clock_in_at, requested_clock_out_at, reason, status, created_at, approval_document_id")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.from("leave_balances").select("total_days").eq("user_id", user!.id).eq("year", year).maybeSingle(),
      fetchAllRows<{ id: string; full_name: string | null; position_title: string | null; department_id: string | null }>(
        (from, to) => supabase.from("profiles").select("id, full_name, position_title, department_id").order("full_name").range(from, to),
      ),
      supabase.from("company_profile").select("office_lat, office_lng, office_radius_m").maybeSingle(),
      fetchAllRows<{ clock_in_at: string | null; clock_out_at: string | null }>((from, to) =>
        supabase
          .from("attendance_records")
          .select("clock_in_at, clock_out_at")
          .eq("user_id", user!.id)
          .gte("work_date", week.start)
          .lte("work_date", week.end)
          .range(from, to).order("id", { ascending: true }),
      ),
    ]);

  // 지난 달 출퇴근 기록 — 오늘·이번 주만 보이면 본인 기록을 보지 못한 채 정정 신청을 해야 한다(감사에서 발견). 달 단위로 넘겨 본다.
  const monthRecords = await fetchAllRows<{ id: string; work_date: string; clock_in_at: string | null; clock_out_at: string | null }>((from, to) =>
    supabase
      .from("attendance_records")
      .select("id, work_date, clock_in_at, clock_out_at")
      .eq("user_id", user!.id)
      .gte("work_date", `${month}-01`)
      .lt("work_date", `${shiftMonthStr(month, 1)}-01`)
      .order("work_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  const monthHours = sumWorkedHours(monthRecords);
  const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

  // 관리자는 본인 주간 근무시간뿐 아니라, 지금 경고 임계값(48시간) 이상
  // 일한 구성원이 있는지도 한눈에 봐야 즉시 조치할 수 있다(근로기준법 주
  // 52시간 상한 — 초과하면 이미 늦다). 전 직원 기록을 한 번에 불러와
  // user_id별로 묶어서 계산한다.
  const teamWeekRecords = isAdmin
    ? await fetchAllRows<{ user_id: string; clock_in_at: string | null; clock_out_at: string | null }>((from, to) =>
        supabase
          .from("attendance_records")
          .select("user_id, clock_in_at, clock_out_at")
          .gte("work_date", week.start)
          .lte("work_date", week.end)
          .range(from, to).order("id", { ascending: true }),
      )
    : [];

  // 결재선 인프라가 생기기 전(마이그레이션 115 이전)에 등록된 레거시
  // 신청만 이 화면에서 관리자가 직접 처리한다 — 결재선이 연결된 신청은
  // 전자결재 기안함에서 처리하고 여기서는 상태만 보여준다.
  const { data: pendingLeaves } = isAdmin
    ? await supabase
        .from("leave_requests")
        .select("id, start_date, end_date, days, leave_unit, reason, created_at, profiles!user_id(full_name)")
        .eq("status", "pending")
        .is("approval_document_id", null)
        .order("created_at", { ascending: true })
        .limit(100)
    : { data: [] as never[] };

  const profileNameById: Record<string, string> = {};
  for (const p of profiles) profileNameById[p.id] = p.full_name || "구성원";

  const usedThisYear = (myLeaves ?? [])
    .filter((l) => l.status === "approved" && l.start_date.startsWith(String(year)))
    .reduce((sum, l) => sum + Number(l.days), 0);
  const totalDays = Number(balance?.total_days ?? 0);
  const remaining = totalDays - usedThisYear;

  const myWeekHours = sumWorkedHours(myWeekRecords);
  const myWeekTone = weeklyHoursTone(myWeekHours);

  const teamHoursByUser = new Map<string, { clock_in_at: string | null; clock_out_at: string | null }[]>();
  for (const r of teamWeekRecords) {
    const list = teamHoursByUser.get(r.user_id) ?? [];
    list.push({ clock_in_at: r.clock_in_at, clock_out_at: r.clock_out_at });
    teamHoursByUser.set(r.user_id, list);
  }
  const teamWarnings = Array.from(teamHoursByUser.entries())
    .map(([userId, records]) => ({ userId, hours: sumWorkedHours(records) }))
    .filter((row) => row.hours >= WEEKLY_HOURS_WARNING)
    .sort((a, b) => b.hours - a.hours);

  const fmtTime = (iso: string | null) =>
    iso ? formatKstTime(iso, { hour: "2-digit", minute: "2-digit" }) : null;

  // 사무실 좌표가 설정돼 있으면(환경설정 > 회사정보) 거리를, 없거나 GPS
  // 확인에 실패했으면 그 사실을 그대로 보여준다 — "확인했더니 멀다"와
  // "애초에 확인이 안 됐다"를 구분해야 의미가 있다(위 hr/actions.ts 주석
  // 참고).
  const describeLocation = (lat: number | null, lng: number | null): string => {
    if (lat == null || lng == null) return "위치 확인 안 됨";
    if (company?.office_lat == null || company?.office_lng == null) return "위치 기록됨 (사무실 위치 미설정)";
    const distance = haversineDistanceMeters(lat, lng, company.office_lat, company.office_lng);
    const radius = company.office_radius_m ?? 300;
    return distance <= radius
      ? `사무실에서 ${formatNumber(Math.round(distance))}m (반경 이내)`
      : `사무실에서 ${formatNumber(Math.round(distance))}m (반경 밖)`;
  };

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/dashboard" } }} />
      <ListPageHeader
        title="인사관리 > 근태"
        actions={
          <>
            <NewButton href="/hr/attendance/leave/new">휴가 신청</NewButton>
            {/* check-new-button:ignore 보조 신청 버튼(휴가 신청이 기본) */}
            <GuardedLink href="/hr/attendance/correction/new" className="erp-btn">
              근태 정정 신청
            </GuardedLink>
          </>
        }
      />

      <PageGuide>
        연차 총일수는 관리자가 &quot;연차관리&quot; 화면에서 직접 설정합니다(노동법
        발생 규칙 자동계산 아님) — 잔여 연차는 그 값에서 승인된 휴가일수를
        뺀 단순 계산입니다. 휴가 신청·근태 정정 신청 모두 전자결재와 같은
        결재선을 타므로, 진행 상황은 기안함에서도 확인할 수 있습니다.
      </PageGuide>

      {/* 출근 · 퇴근 · 연차 · 주간 근무시간을 같은 폭 4칸 한 줄로 */}
      <ClockInOutPanel
      clockedIn={!!todayRecord?.clock_in_at}
      clockedOut={!!todayRecord?.clock_out_at}
      clockInTime={fmtTime(todayRecord?.clock_in_at ?? null)}
      clockOutTime={fmtTime(todayRecord?.clock_out_at ?? null)}
      clockInLocation={todayRecord?.clock_in_at ? describeLocation(todayRecord.clock_in_lat, todayRecord.clock_in_lng) : null}
      clockOutLocation={todayRecord?.clock_out_at ? describeLocation(todayRecord.clock_out_lat, todayRecord.clock_out_lng) : null}
      clockInAction={clockIn}
      clockOutAction={clockOut}
      >
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">{year}년 연차</div>
          <div className="erp-kpi-trio">
            <div>
              <span>총</span>
              <b>{formatNumber(totalDays)}일</b>
            </div>
            <div>
              <span>사용</span>
              <b>{formatNumber(usedThisYear)}일</b>
            </div>
            <div>
              <span>잔여</span>
              <b className={remaining < 0 ? "erp-u-danger" : "is-ok"}>{formatNumber(remaining)}일</b>
            </div>
          </div>
          <div className="erp-kpi-foot">
            진행 중 신청 {formatNumber((myLeaves ?? []).filter((l) => l.status === "pending").length)}건 · <Link href="/approvals">전자결재 기안함 ›</Link>
          </div>
        </div>
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">
            이번주 근무시간 ({week.start.slice(5)}~{week.end.slice(5)})
          </div>
          <div className={myWeekTone === "danger" ? "erp-kpi-value erp-u-danger" : "erp-kpi-value"}>
            {formatNumber(myWeekHours)}시간
            {myWeekTone !== "ok" && (
              <GridBadge tone={myWeekTone === "danger" ? "danger" : "warn"} className="erp-u-ml-6">
                {myWeekTone === "danger" ? "52시간 초과" : "초과 주의"}
              </GridBadge>
            )}
          </div>
          <div className="erp-kpi-foot">주 {WEEKLY_HOURS_WARNING}시간 이상이면 주의, 52시간 초과는 위반</div>
        </div>
      </ClockInOutPanel>


      {isAdmin && teamWarnings.length > 0 && (
        <div className="erp-detail erp-u-mb-14">
          <div className="erp-detail-tabs">
            <span className="erp-detail-tab active">
              이번주 근무시간 {WEEKLY_HOURS_WARNING}시간 이상 ({teamWarnings.length}명)
            </span>
          </div>
          <div className="erp-detail-body">
            <PageGuide className="mb-2">
              근로기준법상 주 52시간을 넘기면 이미 위반입니다 — 52시간을
              넘긴 사람은 즉시, 48시간 이상인 사람은 이번 주가 끝나기 전에
              확인해주세요.
            </PageGuide>
            <div className="erp-grid-wrap has-card-view">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <RowNoHead />
                    <th>구성원</th>
                    <th className="num erp-col-l">
                      이번주 근무시간
                    </th>
                    <th className="erp-col-m">상태</th>
                  </tr>
                </thead>
                <tbody>
                  {teamWarnings.map(({ userId, hours }, i) => {
                    const tone = weeklyHoursTone(hours);
                    return (
                      <tr key={userId}>
                        <RowNoCell n={i + 1} />
                        <td>{profileNameById[userId] ?? "구성원"}</td>
                        <td className="num">{formatNumber(hours)}시간</td>
                        <td>
                          <GridBadge tone={tone === "danger" ? "danger" : "warn"}>
                            {tone === "danger" ? "52시간 초과" : "초과 주의"}
                          </GridBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="erp-row-card-list">
              {teamWarnings.map(({ userId, hours }) => {
                const tone = weeklyHoursTone(hours);
                return (
                  <div className="erp-row-card" key={userId}>
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">{profileNameById[userId] ?? "구성원"}</span>
                      <GridBadge tone={tone === "danger" ? "danger" : "warn"}>
                        {tone === "danger" ? "52시간 초과" : "초과 주의"}
                      </GridBadge>
                    </div>
                    <div className="erp-row-card-foot">
                      <span className="erp-u-muted">이번주 근무시간</span>
                      <span className="erp-row-card-amount">{formatNumber(hours)}시간</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {isAdmin && (pendingLeaves ?? []).length > 0 && (
        <FormSection tabLabel="결재 대기 휴가 신청 (레거시 · 결재선 없음)">
            <div className="erp-grid-wrap has-card-view">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <RowNoHead />
                    <th className="erp-col-m">신청자</th>
                    <th className="erp-col-w">기간</th>
                    <th className="erp-col-m">구분</th>
                    <th className="num erp-col-s">
                      일수
                    </th>
                    <th>사유</th>
                    <th className="erp-col-xl"  />
                  </tr>
                </thead>
                <tbody>
                  {(pendingLeaves ?? []).map((l, i) => (
                    <tr key={l.id}>
                      <RowNoCell n={i + 1} />
                      <td>{l.profiles?.full_name ?? "-"}</td>
                      <td>
                        {l.start_date.replaceAll("-", ".")} ~ {l.end_date.replaceAll("-", ".")}
                      </td>
                      <td>{LEAVE_UNIT_LABEL[l.leave_unit as LeaveUnit] ?? l.leave_unit}</td>
                      <td className="num">{formatNumber(Number(l.days))}</td>
                      <td className="erp-u-muted">{l.reason ?? "-"}</td>
                      <td>
                        <div className="flex gap-1">
                          <LeaveDecisionButton id={l.id} decision="approved" action={decideLeaveRequest} />
                          <LeaveDecisionButton id={l.id} decision="rejected" action={decideLeaveRequest} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="erp-row-card-list">
              {(pendingLeaves ?? []).map((l) => (
                <div className="erp-row-card" key={l.id}>
                  <div className="erp-row-card-head">
                    <span className="erp-row-card-partner">{l.profiles?.full_name ?? "-"}</span>
                    <span className="erp-row-card-date">{LEAVE_UNIT_LABEL[l.leave_unit as LeaveUnit] ?? l.leave_unit}</span>
                  </div>
                  <dl className="erp-order-item-fields">
                    <div>
                      <dt>기간</dt>
                      <dd>
                        {l.start_date.replaceAll("-", ".")} ~ {l.end_date.replaceAll("-", ".")}
                      </dd>
                    </div>
                    <div>
                      <dt>일수</dt>
                      <dd>{formatNumber(Number(l.days))}</dd>
                    </div>
                    {l.reason && (
                      <div className="erp-u-col-all">
                        <dt>사유</dt>
                        <dd>{l.reason}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="flex gap-1 erp-u-mt-4">
                    <LeaveDecisionButton id={l.id} decision="approved" action={decideLeaveRequest} />
                    <LeaveDecisionButton id={l.id} decision="rejected" action={decideLeaveRequest} />
                  </div>
                </div>
              ))}
            </div>
                  </FormSection>
      )}

      <div className="erp-two-col">
      <FormSection tabLabel="내 출퇴근 기록">
        <MonthNav basePath="/hr/attendance" month={month} currentMonth={currentMonth} />
        <div className="erp-grid-wrap erp-sheet">
          <table className="erp-grid">
            <thead>
              <tr>
                <RowNoHead />
                <th>날짜</th>
                <th>출근</th>
                <th>퇴근</th>
                <th className="num">근무시간</th>
              </tr>
            </thead>
            <tbody>
              {monthRecords.map((r, i) => (
                <tr key={r.id}>
                  <RowNoCell n={i + 1} />
                  <td>
                    {r.work_date.slice(5).replace("-", "/")} ({WEEKDAY[new Date(`${r.work_date}T00:00:00Z`).getUTCDay()]})
                  </td>
                  <td>{fmtTime(r.clock_in_at) ?? "-"}</td>
                  <td>{fmtTime(r.clock_out_at) ?? (r.clock_in_at ? <GridBadge tone="warn">퇴근 기록 없음</GridBadge> : "-")}</td>
                  <td className="num">{r.clock_in_at && r.clock_out_at ? `${formatNumber(sumWorkedHours([r]))}시간` : "-"}</td>
                </tr>
              ))}
              {monthRecords.length === 0 && (
                <tr>
                  <td colSpan={5} className="erp-grid-empty">
                    {month} 출퇴근 기록이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="erp-u-muted erp-u-mt-8">
          {month} 합계 {formatNumber(monthHours)}시간 · {formatNumber(monthRecords.length)}일. 기록이 틀렸다면 위의 [근태 정정 신청]을 쓰세요.
        </p>
      </FormSection>
      <FormSection tabLabel="내 휴가 신청 이력">
          {(myLeaves ?? []).length === 0 ? (
            <p className="text-sm erp-u-muted">
              신청 내역이 없습니다.
            </p>
          ) : (
            <>
            <div className="erp-grid-wrap has-card-view">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <RowNoHead />
                    <th className="erp-col-w">기간</th>
                    <th className="erp-col-m">구분</th>
                    <th className="num erp-col-s">
                      일수
                    </th>
                    <th>사유</th>
                    <th className="erp-col-m">상태</th>
                    <th className="erp-col-xl"  />
                  </tr>
                </thead>
                <tbody>
                  {(myLeaves ?? []).map((l, i) => {
                    const status = resolveStatusLabel(STATUS_LABEL, l.status);
                    return (
                      <tr key={l.id}>
                        <RowNoCell n={i + 1} />
                        <td>
                          {l.start_date.replaceAll("-", ".")} ~ {l.end_date.replaceAll("-", ".")}
                        </td>
                        <td>{LEAVE_UNIT_LABEL[l.leave_unit as LeaveUnit] ?? l.leave_unit}</td>
                        <td className="num">{formatNumber(Number(l.days))}</td>
                        <td className="erp-u-muted">{l.reason ?? "-"}</td>
                        <td>
                          <GridBadge tone={status.tone}>{status.label}</GridBadge>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            {l.approval_document_id && (
                              <Link
                                href={`/approvals/${l.approval_document_id}`}
                                className="erp-btn erp-btn-xs"
                              >
                                결재 문서
                              </Link>
                            )}
                            {l.status === "pending" && (
                              <InlineConfirmDelete
                                action={cancelLeaveRequest}
                                hiddenFields={{ id: l.id }}
                                warningText="이 휴가 신청을 취소하시겠습니까? 결재선이 연결된 신청이면 기안 문서도 함께 회수됩니다."
                                triggerLabel="취소"
                                triggerClassName="erp-btn erp-btn-xs"
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="erp-row-card-list">
              {(myLeaves ?? []).map((l) => {
                const status = resolveStatusLabel(STATUS_LABEL, l.status);
                return (
                  <div className="erp-row-card" key={l.id}>
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">
                        {l.start_date.replaceAll("-", ".")} ~ {l.end_date.replaceAll("-", ".")}
                      </span>
                      <GridBadge tone={status.tone}>{status.label}</GridBadge>
                    </div>
                    <dl className="erp-order-item-fields">
                      <div>
                        <dt>구분</dt>
                        <dd>{LEAVE_UNIT_LABEL[l.leave_unit as LeaveUnit] ?? l.leave_unit}</dd>
                      </div>
                      <div>
                        <dt>일수</dt>
                        <dd>{formatNumber(Number(l.days))}</dd>
                      </div>
                      {l.reason && (
                        <div className="erp-u-col-all">
                          <dt>사유</dt>
                          <dd>{l.reason}</dd>
                        </div>
                      )}
                    </dl>
                    {(l.approval_document_id || l.status === "pending") && (
                      <div className="flex items-center gap-1 erp-u-mt-4">
                        {l.approval_document_id && (
                          <Link
                            href={`/approvals/${l.approval_document_id}`}
                            className="erp-btn erp-btn-xs"
                          >
                            결재 문서
                          </Link>
                        )}
                        {l.status === "pending" && (
                          <InlineConfirmDelete
                            action={cancelLeaveRequest}
                            hiddenFields={{ id: l.id }}
                            warningText="이 휴가 신청을 취소하시겠습니까? 결재선이 연결된 신청이면 기안 문서도 함께 회수됩니다."
                            triggerLabel="취소"
                            triggerClassName="erp-btn erp-btn-xs"
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            </>
          )}
              </FormSection>

      <FormSection tabLabel="내 근태 정정 신청 이력">
          {(myCorrections ?? []).length === 0 ? (
            <p className="text-sm erp-u-muted">
              신청 내역이 없습니다.
            </p>
          ) : (
            <>
            <div className="erp-grid-wrap has-card-view">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <RowNoHead />
                    <th className="erp-col-m">날짜</th>
                    <th className="erp-col-l">정정 출근</th>
                    <th className="erp-col-l">정정 퇴근</th>
                    <th>사유</th>
                    <th className="erp-col-m">상태</th>
                    <th className="erp-col-xl"  />
                  </tr>
                </thead>
                <tbody>
                  {(myCorrections ?? []).map((c, i) => {
                    const status = resolveStatusLabel(STATUS_LABEL, c.status);
                    return (
                      <tr key={c.id}>
                        <RowNoCell n={i + 1} />
                        <td>{c.work_date.replaceAll("-", ".")}</td>
                        <td>{fmtTime(c.requested_clock_in_at) ?? "-"}</td>
                        <td>{fmtTime(c.requested_clock_out_at) ?? "-"}</td>
                        <td className="erp-u-muted">{c.reason}</td>
                        <td>
                          <GridBadge tone={status.tone}>{status.label}</GridBadge>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            {c.approval_document_id && (
                              <Link
                                href={`/approvals/${c.approval_document_id}`}
                                className="erp-btn erp-btn-xs"
                              >
                                결재 문서
                              </Link>
                            )}
                            {c.status === "pending" && (
                              <InlineConfirmDelete
                                action={cancelAttendanceCorrection}
                                hiddenFields={{ id: c.id }}
                                warningText="이 근태 정정 신청을 취소하시겠습니까? 연결된 기안 문서도 함께 회수됩니다."
                                triggerLabel="취소"
                                triggerClassName="erp-btn erp-btn-xs"
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="erp-row-card-list">
              {(myCorrections ?? []).map((c) => {
                const status = resolveStatusLabel(STATUS_LABEL, c.status);
                return (
                  <div className="erp-row-card" key={c.id}>
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">{c.work_date.replaceAll("-", ".")}</span>
                      <GridBadge tone={status.tone}>{status.label}</GridBadge>
                    </div>
                    <dl className="erp-order-item-fields">
                      <div>
                        <dt>정정 출근</dt>
                        <dd>{fmtTime(c.requested_clock_in_at) ?? "-"}</dd>
                      </div>
                      <div>
                        <dt>정정 퇴근</dt>
                        <dd>{fmtTime(c.requested_clock_out_at) ?? "-"}</dd>
                      </div>
                      <div className="erp-u-col-all">
                        <dt>사유</dt>
                        <dd>{c.reason}</dd>
                      </div>
                    </dl>
                    {(c.approval_document_id || c.status === "pending") && (
                      <div className="flex items-center gap-1 erp-u-mt-4">
                        {c.approval_document_id && (
                          <Link
                            href={`/approvals/${c.approval_document_id}`}
                            className="erp-btn erp-btn-xs"
                          >
                            결재 문서
                          </Link>
                        )}
                        {c.status === "pending" && (
                          <InlineConfirmDelete
                            action={cancelAttendanceCorrection}
                            hiddenFields={{ id: c.id }}
                            warningText="이 근태 정정 신청을 취소하시겠습니까? 연결된 기안 문서도 함께 회수됩니다."
                            triggerLabel="취소"
                            triggerClassName="erp-btn erp-btn-xs"
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            </>
          )}
              </FormSection>
      </div>
    </div>
  );
}
