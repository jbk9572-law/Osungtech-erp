// 옵션(공급받는자만 등) 없이 그냥 바로 인쇄만 하면 되는 화면(지급결의양식
// 등)에서, 새 탭을 띄우고 그 탭에서 다시 인쇄 대화상자를 띄우는 2단계
// 대신 화면에 보이지 않는 iframe에 인쇄 페이지를 불러온다 — 그 인쇄
// 페이지 자체가 이미 로드되자마자 자동으로 인쇄 대화상자를 띄우므로
// (PrintButton의 autoPrint 기본 동작) 여기서 따로 print()를 호출할
// 필요는 없고, 인쇄가 끝난 뒤 iframe만 정리해주면 된다. 사용자 입장에선
// 새 창 없이 인쇄 대화상자만 뜨는 것처럼 보인다.
// 인쇄 틀이 살아 있는 동안(불러오는 중·인쇄창이 떠 있는 중)에는 같은 요청을 무시한다 — F9를 꾹 누르거나 버튼을 연타하면 틀이
// 겹겹이 만들어져 인쇄창이 연달아 뜨던 문제(시험실 P2: 3번 눌러 6번 인쇄)를 모든 호출부(버튼·F9·모조지)에서 한 번에 막는다.
let activeFrame: HTMLIFrameElement | null = null;

export function printInPlace(href: string) {
  if (activeFrame && document.contains(activeFrame)) return;
  const iframe = document.createElement("iframe");
  Object.assign(iframe.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "0",
    height: "0",
    border: "0",
  });
  activeFrame = iframe;
  iframe.src = href;
  iframe.onload = () => {
    const win = iframe.contentWindow;
    const cleanup = () => {
      iframe.remove();
      if (activeFrame === iframe) activeFrame = null;
    };
    win?.addEventListener("afterprint", cleanup);
    // afterprint를 못 받는 환경(일부 브라우저)을 대비한 안전장치.
    setTimeout(cleanup, 60000);
  };
  // 불러오기 자체가 실패해 load가 안 와도 틀이 영원히 남아 다음 인쇄를 막지 않게 한다.
  setTimeout(() => {
    iframe.remove();
    if (activeFrame === iframe) activeFrame = null;
  }, 60000);
  document.body.appendChild(iframe);
}
