import { expect, test } from "@playwright/test";

// 목록 화면의 "도구 줄(조회 박스) 아래에 머리글이 따라오는가" — 머리글이 도구 줄 뒤로 숨거나 겹치면 실패한다.
// 머릿글 따라오기는 공용 장치(StickyListHeads + erp-theme.css)가 하는데, 화면 구조가 바뀔 때마다 조용히 깨져서 사용자가 눈으로 보고서야 알았다.
// 이 시험이 모든 목록에서 같은 기준으로 재서, 깨지면 배포 전에 CI 에서 막는다.
const LIST_PAGES = ["/sales", "/purchases", "/inventory", "/customers", "/suppliers", "/products", "/receivables", "/payables"];

for (const width of [1400, 1100]) {
  test.describe(`머릿글 따라오기 (${width}px)`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const path of LIST_PAGES) {
      test(`${path}: 스크롤해도 머릿글이 도구 줄 아래에 보인다`, async ({ page }) => {
        await page.goto(path);
        const toolbar = page.locator(".erp-listtoolbar").first();
        if ((await toolbar.count()) === 0) test.skip(true, "이 화면은 모던 도구 줄이 없다");
        const scroller = page.locator(".erp-page").first();
        const scrollable = await scroller.evaluate((el) => el.scrollHeight > el.clientHeight + 200);
        if (!scrollable) test.skip(true, "행이 적어 스크롤되지 않는 화면");

        await scroller.evaluate((el) => {
          el.scrollTop = 300;
        });
        await page.waitForTimeout(400); // 머릿글 위치를 다시 맞추는 프레임을 기다린다

        const m = await page.evaluate(() => {
          const tb = document.querySelector<HTMLElement>(".erp-listtoolbar");
          const tbBottom = tb ? tb.getBoundingClientRect().bottom : 0;
          // 보이는 머릿글: 떠 있는 복사본(가로로 넓은 표)이 있으면 그것, 없으면 원래 표의 머리글 칸
          const float = document.querySelector<HTMLElement>(".erp-float-head");
          const floatShown = !!float && getComputedStyle(float).display !== "none";
          const th = document.querySelector<HTMLElement>(".erp-page .erp-grid-wrap[data-sticky-list] table > thead tr:not(.erp-grid-group-row) th");
          const head = floatShown ? float!.querySelector("th") : th;
          const r = head?.getBoundingClientRect();
          return { tbBottom, headTop: r ? r.top : null, headBottom: r ? r.bottom : null, floatShown };
        });
        expect(m.headTop, "머릿글을 찾지 못했다").not.toBeNull();
        // 머릿글 윗줄이 도구 줄 아랫줄보다 위에 있으면(= 도구 줄 뒤로 들어가면) 겹친 것
        expect(m.headTop!, `머릿글(${Math.round(m.headTop!)}px)이 도구 줄 아래(${Math.round(m.tbBottom)}px) 보다 위에 있다 — 겹침`).toBeGreaterThanOrEqual(m.tbBottom - 1);
        expect(m.headBottom!).toBeLessThanOrEqual(800);
      });
    }
  });
}

// 아래 상세 패널의 품목 표: 머릿글은 첫 줄 "위"에 있어야 한다(도구 줄 높이만큼 밀려 행 아래로 내려가던 사고).
test.describe("상세 패널 품목 표 머릿글", () => {
  test.use({ viewport: { width: 1400, height: 900 } });
  for (const path of ["/sales", "/purchases"]) {
    test(`${path}: 행을 눌러 연 상세 패널에서 머릿글이 첫 품목 줄 위에 있다`, async ({ page }) => {
      await page.goto(path);
      const firstRow = page.locator(".erp-grid tbody tr").first();
      if ((await firstRow.count()) === 0) test.skip(true, "전표가 없다");
      await firstRow.click();
      const panel = page.locator(".erp-detail-bottom");
      await expect(panel).toBeVisible();
      const m = await panel.evaluate((el) => {
        const th = el.querySelector("thead th");
        const td = el.querySelector("tbody td");
        return { thBottom: th ? th.getBoundingClientRect().bottom : null, tdTop: td ? td.getBoundingClientRect().top : null };
      });
      if (m.tdTop === null) test.skip(true, "품목 줄이 없다");
      expect(m.thBottom!, "머릿글이 첫 품목 줄보다 아래에 있다").toBeLessThanOrEqual(m.tdTop! + 1);
    });
  }
});
