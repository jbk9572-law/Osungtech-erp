// 품목 단위의 기본값·선택지를 한 곳에서 정한다 — 화면 곳곳에 "EA"를 박아 두면 다른 업종(kg·롤·박스 중심)에 맞출 때 흩어진 곳을 다 찾아야 한다.
// 회사별 설정으로 옮길 때는 이 파일만 바꾸면 된다(품목 등록의 단위 선택, 전표 줄의 단위 표시가 모두 여기서 온다).
export const DEFAULT_UNIT = "EA";
export const UNIT_PRESETS = [DEFAULT_UNIT, "KG", "G", "L", "ML", "BOX", "SET", "M", "ROLL"];
