"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { login } from "./actions";
import { useRotatingMessages } from "@/lib/use-rotating-messages";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

const REMEMBER_KEY = "nest-erp-remember-login";

// 느릴 때(특히 무료 DB가 막 깨어난 직후) 응답까지 몇 초~몇십 초 걸릴 수
// 있는데, 같은 "로그인 중..." 문구가 안 움직이면 멈춘 것처럼 보인다는
// 제보를 받아 번갈아 보여줄 안내 문구를 둔다.
const LOGIN_PENDING_MESSAGES = [
  "서버 무결성 검사중입니다",
  "보안검사중입니다",
  "파일체크중입니다",
  "안전하게 백업된 파일을 불러오는중입니다",
];

function LoginForm() {
  const searchParams = useSearchParams();
  // 로그아웃(out=1) 직후에는 보던 화면 주소(next)를 따르지 않고 메인으로 간다. 세션이 끊겨 튕긴 경우(링크로 바로 들어온 QR 등)만 next 로 되돌아간다.
  const next = searchParams.get("out") ? null : searchParams.get("next");
  const signupCompanyCode = searchParams.get("signupCompanyCode");
  const signupUsername = searchParams.get("signupUsername");
  const otherSessionNotice = searchParams.get("notice") === "other_session";
  const [state, formAction, pending] = useActionState(login, undefined);
  const pendingMessage = useRotatingMessages(LOGIN_PENDING_MESSAGES, pending);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(false);
  const [savedCompanyCode, setSavedCompanyCode] = useState(signupCompanyCode ?? "");
  const [savedUsername, setSavedUsername] = useState(signupUsername ?? "");

  useEffect(() => {
    // 방금 회원가입을 마치고 넘어온 경우엔 그 값이 우선이다 — 저장된 값을
    // 덮어쓰지 않는다.
    if (signupCompanyCode || signupUsername) return;
    try {
      const stored = window.localStorage.getItem(REMEMBER_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as { companyCode?: string; username?: string };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from localStorage on mount
        setSavedCompanyCode(parsed.companyCode ?? "");
        setSavedUsername(parsed.username ?? "");
        setRememberLogin(true);
      }
    } catch {
      // 손상된 값은 무시 — 그냥 빈 폼으로 시작한다.
    }
  }, [signupCompanyCode, signupUsername]);

  function handleSubmit(formData: FormData) {
    const companyCode = String(formData.get("companyCode") ?? "");
    const username = String(formData.get("username") ?? "");
    if (rememberLogin) {
      window.localStorage.setItem(REMEMBER_KEY, JSON.stringify({ companyCode, username }));
    } else {
      window.localStorage.removeItem(REMEMBER_KEY);
    }
    formAction(formData);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eef1f5] px-4 py-6">
      <div className="flex w-full max-w-[640px] flex-col overflow-hidden rounded-sm border border-[#e2e5eb] bg-white shadow-sm md:h-[460px] md:w-[640px] md:flex-row">
        <div className="flex flex-col justify-between bg-[#132944] p-7 text-white md:w-[260px]">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/branding/logo-mark.png"
              alt=""
              className="h-12 w-12 rounded bg-white object-contain p-1"
            />
            <h1 className="mt-4 text-lg font-bold tracking-tight">ELVONIX</h1>
            <p className="mt-2 text-xs leading-relaxed text-white/80">
              Integrated Business
              <br />
              Management Platform
            </p>
          </div>
          <div className="text-[10px] text-white/60">
            <p>Version 1.0</p>
            <p className="mt-1">&copy; {new Date().getFullYear()} ELVONIX</p>
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between p-7">
          <form action={handleSubmit} className="flex flex-1 flex-col justify-center gap-3">
            {next && <input type="hidden" name="next" value={next} />}
            {(signupCompanyCode || signupUsername) && (
              <p className="rounded-sm bg-[var(--erp-success-bg)] px-3 py-2 text-xs font-medium text-[var(--erp-success)]">
                가입이 완료되었습니다. 아래 정보로 로그인해주세요.
              </p>
            )}
            {otherSessionNotice && (
              <p className="rounded-sm bg-[var(--erp-info-bg)] px-3 py-2 text-xs font-medium text-[var(--erp-info-text)]">
                다른 곳에서 로그인되어 자동으로 로그아웃되었습니다. 본인이 아니라면 비밀번호를 변경해주세요.
              </p>
            )}
            <div>
              <label htmlFor="companyCode" className="mb-1 block text-xs font-medium text-[#6b7280]">
                회사코드
              </label>
              <input
                id="companyCode"
                name="companyCode"
                type="text"
                autoComplete="organization"
                required
                defaultValue={savedCompanyCode}
                placeholder="예: elvonix"
                className="h-[30px] w-full rounded-sm border border-[#e2e5eb] px-2.5 text-sm focus:border-[#132944] focus:shadow-[0_0_0_3px_rgba(19,41,68,0.16)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="username" className="mb-1 block text-xs font-medium text-[#6b7280]">
                아이디
              </label>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                required
                defaultValue={savedUsername}
                className="h-[30px] w-full rounded-sm border border-[#e2e5eb] px-2.5 text-sm focus:border-[#132944] focus:shadow-[0_0_0_3px_rgba(19,41,68,0.16)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-xs font-medium text-[#6b7280]">
                비밀번호
              </label>
              <div className="flex items-stretch gap-1">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  className="h-[30px] w-full rounded-sm border border-[#e2e5eb] px-2.5 text-sm focus:border-[#132944] focus:shadow-[0_0_0_3px_rgba(19,41,68,0.16)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="shrink-0 rounded-sm border border-[#e2e5eb] px-2 text-xs text-[#6b7280] hover:bg-[#eef2f7]"
                >
                  {showPassword ? "숨김" : "표시"}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-1.5 text-xs text-[#6b7280]">
              <input
                type="checkbox"
                checked={rememberLogin}
                onChange={(e) => setRememberLogin(e.target.checked)}
              />
              회사코드/아이디 저장
            </label>

            {state?.error && <p className="text-xs text-[#c9302c]">{state.error}</p>}

            <button
              type="submit"
              disabled={pending}
              className="h-10 w-full rounded-sm bg-[#132944] text-sm font-semibold text-white hover:bg-[#0d1d30] disabled:opacity-50"
            >
              {pending ? (
                <>
                  <span className="erp-spinner" aria-hidden /> {pendingMessage}
                </>
              ) : (
                "로그인"
              )}
            </button>
          </form>

          <p className="text-center text-xs text-[#6b7280]">
            아직 계정이 없으신가요?{" "}
            <Link href="/signup" className="font-medium text-[#132944] underline">
              회원가입
            </Link>
          </p>

          <div className="mt-2 flex justify-between border-t border-[#eef0f3] pt-2 text-[10px] text-[#6b7280]">
            <span>ELVONIX v1.0</span>
            <span className="flex gap-2">
              <Link href="/terms" className="underline">
                이용약관
              </Link>
              <Link href="/privacy" className="underline">
                개인정보처리방침
              </Link>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
