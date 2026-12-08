import type { Database } from "@/types/database.types";

// 백업/복원에 포함하는 테이블과 순서. 복원 시 부모 테이블을 먼저 넣어야
// 외래키 제약을 지킬 수 있어서(예: sales_order_items보다 sales_orders가
// 먼저), 이 순서 그대로 하나씩 복원한다. profiles(로그인 계정)와
// announcement_reads(단순 읽음 표시, 없어도 "안읽음"으로 자연스럽게
// 복구됨)는 계정 관리 화면(설정 > 권한관리)의 책임 영역이라 여기서는
// 다루지 않는다 — `as const satisfies` 덕분에 오타가 있으면 여기서 바로
// 타입 에러로 잡힌다.
export const BACKUP_TABLES = [
  "categories",
  "suppliers",
  "warehouses",
  "item_kinds",
  "customers",
  "company_profile",
  "products",
  "product_package_qty_history",
  "inventory",
  "customer_product_prices",
  "price_change_schedules",
  "supplier_product_prices",
  "purchase_price_change_schedules",
  "sales_orders",
  "purchase_orders",
  "sales_order_items",
  "purchase_order_items",
  "inventory_transactions",
  "customer_payments",
  "supplier_payments",
  "todos",
  "paper_calculations",
  "paper_stock_overrides",
  "payment_requests",
  "payment_request_line_items",
  "payment_request_receipts",
  "announcements",
  "calendar_notes",
  "messenger_messages",
] as const satisfies readonly (keyof Database["public"]["Tables"])[];

export type BackupTable = (typeof BACKUP_TABLES)[number];

// inventory는 백업(내보내기)엔 참고용으로 포함하지만, 복원할 때는 절대
// 그대로 다시 넣으면 안 된다 — inventory.quantity는 inventory_transactions
// 행이 insert될 때마다 DB 트리거(apply_inventory_transaction)가 그
// 델타만큼 더해서 만드는 값이다. inventory 행을 최종 수량 그대로
// 복원한 "뒤에" inventory_transactions까지 복원하면, 트리거가 그
// 트랜잭션들의 델타를 이미 정확한 수량 위에 또 한 번 더해버려서
// 재고가 실제보다 부풀려진다. inventory_transactions만 복원해도
// 트리거가 있어서 inventory 행은 (없으면 생성까지) 자동으로
// 정확하게 재구성된다.
export const RESTORE_SKIP_TABLES: readonly BackupTable[] = ["inventory"];

/** 앱 안의 백업에 들어가는 것을 사람이 읽는 말로 — 백업 화면 안내용(BACKUP_TABLES 와 함께 바꾼다). */
export const BACKUP_INCLUDED_LABELS: readonly string[] = [
  "거래처·공급처·품목·분류·창고·회사 정보",
  "고객별·공급처별 단가표와 단가 변경 예약",
  "매출·매입 전표와 품목",
  "입출고 기록(재고는 이 기록으로 다시 계산됨)",
  "수금·지급",
  "할일·공지·달력 메모·메신저 메시지",
  "모조지 계산·결재요청서(지급결의서)",
];

// 앱 안의 "백업하기/복원하기"에 들어가지 않는 테이블(2026-12-02 기준 91개)을 이유별로 묶은 목록 — 백업 화면의 "포함되지 않는 것" 안내가 이걸 그대로 보여 준다.
// 새 테이블이 생기면 BACKUP_TABLES 또는 아래 묶음 중 한 곳에 반드시 넣어야 한다(scripts/check-backup-coverage.mjs 가 lint에서 막는다) — 조용히 빠지는 일이 없게.
// 여기 없는 것도 DB 전체 백업(매시간 GitHub Actions, docs/db-backup-restore.md)에는 들어 있다 — 이 목록은 "앱 화면에서 내려받고 되살릴 수 있는 범위"만 말한다.
export const BACKUP_EXCLUDED_GROUPS: readonly { key: string; label: string; tables: readonly (keyof Database["public"]["Tables"])[] }[] = [
  {
    key: "approvals-hr",
    label: "전자결재·인사(근태·휴가·급여)",
    tables: [
      "approval_delegations", "approval_documents", "approval_line_presets", "approval_matrix_rules", "approval_steps",
      "attendance_correction_requests", "attendance_records", "leave_balances", "leave_grants", "leave_promotion_notices", "leave_requests",
      "payslips", "employee_pay_settings", "payroll_rate_settings", "withholding_tax_brackets", "departments", "department_page_access",
    ],
  },
  {
    key: "quotes-requests",
    label: "견적서·구매요청·견적요청·영업활동",
    tables: [
      "quotes", "quote_items", "purchase_quote_prices", "purchase_quote_request_items", "purchase_quote_requests",
      "purchase_request_items", "purchase_requests", "purchase_received_invoices", "sales_activities",
    ],
  },
  {
    key: "tax-documents",
    label: "세금계산서·공문·문서 서식",
    tables: ["tax_invoice_items", "tax_invoices", "official_document_recipients", "official_documents", "document_instances", "document_templates"],
  },
  {
    key: "production-subcontract",
    label: "생산·공정·하청·BOM",
    tables: [
      "bom_items", "production_processes", "product_process_routes", "work_orders", "work_order_process_steps", "work_order_step_defects",
      "subcontractors", "subcontractor_inventory", "subcontractor_inventory_transactions", "subcontractor_payments",
    ],
  },
  {
    key: "stock-extra",
    label: "창고 이동·일시반출·재고 위치·선입선출 소진 기록",
    tables: [
      "stock_transfers", "stock_transfer_items", "stock_loans", "stock_loan_items", "locations", "inventory_locations",
      "location_stock_history", "order_item_location_stock", "fifo_consumptions", "fifo_reconcile_batches", "inventory_settlements", "input_formulas", "future_order_checks",
    ],
  },
  {
    key: "mail-messenger-portal",
    label: "메일·메신저·고객 포털·달력 일정",
    tables: [
      "mail_accounts", "mail_attachments", "mail_messages", "messenger_channel_members", "messenger_channel_reads", "messenger_channels",
      "customer_orders", "customer_order_items", "customer_portal_accounts", "point_transactions", "calendar_events",
    ],
  },
  {
    key: "personal-ui",
    label: "개인 화면 설정·알림 구독·읽음 표시",
    tables: [
      "ui_dashboard_layout", "ui_grid_column_visibility", "ui_grid_column_widths", "tenant_dashboard_layout",
      "push_subscriptions", "calendar_feed_tokens", "announcement_reads", "messenger_system_alert_state",
    ],
  },
  {
    key: "logs",
    label: "변경 이력·오류·점검 기록",
    tables: ["audit_logs", "failure_logs", "server_error_logs", "data_check_runs", "notification_events", "signup_attempts", "stock_timeline_events", "stock_timeline_overrides"],
  },
  {
    key: "accounts-platform",
    label: "로그인 계정·권한·회사 설정·요금·플랫폼 운영 값",
    tables: [
      "profiles", "tenants", "tenant_members", "tenant_usage", "tenant_monthly_usage", "tenant_addon_subscriptions", "add_on_products",
      "platform_admins", "platform_announcements", "platform_plans", "platform_r2_ops_usage", "platform_settings", "support_tickets",
    ],
  },
];

// 백업 파일 구조가 나중에 바뀔 경우(테이블 추가/제거 등) 예전 백업 파일을
// 복원하려 할 때 알아챌 수 있게 버전을 찍어둔다.
export const BACKUP_FORMAT_VERSION = 1;

export type BackupFile = {
  formatVersion: number;
  createdAt: string;
  tables: Partial<Record<BackupTable, Record<string, unknown>[]>>;
};

/**
 * 복원할 때 행을 넣는 순서. 입출고 기록(inventory_transactions)은 재고를 늘리는 기록을 먼저 넣는다 — 재고 날짜 규칙(차단 정책)은 500건씩 저장할 때마다
 * "그 시점까지 넣은 기록"으로 예상 재고를 검사하므로, 출고가 입고보다 먼저 들어가면 백업이 멀쩡해도 중간에 부족으로 거절될 수 있다.
 * 입고 먼저 → 출고 나중이면 어느 중간 지점에서도 최종 상태보다 재고가 많거나 같아서(최종 상태가 맞는 백업이라면) 거절되지 않는다. 같은 쪽끼리는 원래 순서를 지킨다.
 */
export function orderRowsForRestore(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  if (table !== "inventory_transactions") return rows;
  const delta = (r: Record<string, unknown>) => (r.type === "out" ? -Math.abs(Number(r.quantity) || 0) : Number(r.quantity) || 0);
  const grow = rows.filter((r) => delta(r) >= 0);
  const shrink = rows.filter((r) => delta(r) < 0);
  return [...grow, ...shrink];
}
