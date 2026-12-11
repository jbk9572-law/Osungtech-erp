import { chromium, type FullConfig } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { creds } from "./env";

// 모든 테스트가 같은 로그인 세션을 쓰도록 한 번만 로그인해서 저장한다(로그인 시도
// 횟수 제한에도 덜 걸린다).
export default async function globalSetup(config: FullConfig) {
  const { email, password, company } = creds();
  const baseURL = config.projects[0].use.baseURL!;
  mkdirSync("e2e/.auth", { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(`${baseURL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator("#companyCode").fill(company);
  await page.getByLabel("아이디", { exact: true }).fill(email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  const consoleErrors: string[] = [];
  const netLog: string[] = [];
  const t0 = Date.now();
  page.on("response", (r) => {
    if (netLog.length < 25) netLog.push(`${Math.round((Date.now() - t0) / 1000)}s ${r.request().method()} ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, "").slice(0, 60)}`);
  });
  page.on("requestfailed", (r) => {
    if (netLog.length < 25) netLog.push(`${Math.round((Date.now() - t0) / 1000)}s FAILED ${r.url().replace(/^https?:\/\/[^/]+/, "").slice(0, 60)} ${r.failure()?.errorText ?? ""}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200));
  });
  try {
    await page.waitForURL(/\/dashboard/, { timeout: 120_000 });
  } catch (e) {
    // 로그인 후 대시보드로 못 넘어가면 원인(화면에 뜬 안내 문구·현재 주소·브라우저 오류)을 로그에 남긴다 — 시간 초과만으로는 원인을 알 수 없다.
    const alertText = await page.getByRole("alert").allTextContents().catch(() => []);
    console.error("[e2e-login-debug] url:", page.url(), "| alert:", JSON.stringify(alertText), "| console errors:", JSON.stringify(consoleErrors.slice(0, 5)));
    console.error("[e2e-login-debug] network:", JSON.stringify(netLog));
    console.error("[e2e-login-debug] body:", JSON.stringify((await page.locator("body").innerText().catch(() => "")).slice(0, 300)));
    throw e;
  }
  await page.context().storageState({ path: "e2e/.auth/state.json" });
  await browser.close();
}
