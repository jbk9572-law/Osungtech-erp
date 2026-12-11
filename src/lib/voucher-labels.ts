// 전표 머리 칸 이름 — 같은 칸은 어느 화면에서도 같은 말로 쓴다(전례: 매출 전표는 "거래일자·배송방법", 매입 전표 안의 동시등록 출고 칸은 "출고일자·납품방법"으로 갈라져 있었다).
// 매입 전표(purchase) / 매출 전표(sale, 매입 전표 안 "매출도 같이 등록" 칸 포함). scripts/check-voucher-form.mjs 가 폼이 이 사전을 쓰는지 검사한다.
// 같은 전표 폼 묶음의 "필수/✓ 표시"도 한 곳에서 가져다 쓴다(폼마다 import 줄을 늘리지 않게).
export { fieldStateClass } from "@/lib/field-state";

/** 동시등록에서 두 전표에 똑같이 저장되는 값(결제·과세·증빙·적요)을 묶는 작은 제목 */
export const VOUCHER_COMMON_CAPTION = "공통";
export const VOUCHER_COMMON_HINT = "아래 값은 매입·매출 두 전표에 똑같이 저장됩니다";

/** 매입+매출 동시등록 문구 — 업종 용어("당일출고"·"직납" 등)를 화면 곳곳에 박지 않고 여기서만 정한다. 입고 후 며칠 뒤 출고도 같은 기능이다(매출 거래일자 칸). */
export const PAIR_LABELS = {
  toggle: "매출도 같이 등록",
  matchSale: "← 매입한 품목을 그대로 출고",
};

export const VOUCHER_LABELS = {
  purchase: { party: "공급처", date: "매입일자", method: "입고방법", warehouse: "입고창고", caption: "매입 (입고)" },
  sale: { party: "출고처", date: "거래일자", method: "배송방법", warehouse: "출고창고", caption: "매출 (출고)" },
} as const;
