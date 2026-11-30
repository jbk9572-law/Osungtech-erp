"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logSlowSupabaseCall } from "@/lib/log-slow-supabase-call";
import {
  clientIpFromHeaders,
  recordLoginFailure,
  recordLoginSuccess,
  throttleRemainingSeconds,
} from "@/lib/login-throttle";

// 회사코드/아이디/비밀번호 중 무엇이 틀렸는지 알려주지 않는 단일 문구 —
// "아이디가 없음"과 "비밀번호 틀림"을 구분해 보여주면 공격자가 존재하는
// 아이디를 골라낼 수 있다.
const LOGIN_FAILED_MESSAGE = "로그인에 실패했습니다. 회사코드, 아이디, 비밀번호를 확인해주세요.";

export async function login(_prevState: { error: string } | undefined, formData: FormData) {
  const companyCode = String(formData.get("companyCode") ?? "").trim().toLowerCase();
  const loginId = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!loginId || !password) {
    return { error: "아이디와 비밀번호를 입력해주세요." };
  }

  const ip = clientIpFromHeaders(await headers());
  // 이메일로 로그인하면 회사코드는 인증에 쓰이지 않는다 — 그런데 회사코드를 키에 넣으면 공격자가 회사코드만 바꿔 가며 계정별 제한을 계속 초기화할 수 있다.
  // 그래서 이메일 로그인은 회사코드를 뺀 이메일로만 센다.
  const throttleId = loginId.includes("@") ? loginId.toLowerCase() : `${companyCode}/${loginId}`;
  const waitSeconds = throttleRemainingSeconds(ip, throttleId);
  if (waitSeconds > 0) {
    return {
      error: `로그인 시도가 너무 많습니다. ${Math.ceil(waitSeconds / 60)}분 뒤에 다시 시도해주세요.`,
    };
  }
  let blockReason: string | null = null;

  const supabase = await createClient();

  // "admin"처럼 이메일 형식이 아니면 아이디로 보고, DB에 등록된 이메일을
  // 찾아서 그 이메일로 로그인한다(Supabase Auth 자체는 이메일 기반이라
  // 아이디 로그인을 직접 지원하지 않는다). 직원 아이디는 회사(테넌트)별로만
  // 유니크해서(migration 134) 회사코드가 있어야 어느 회사 계정인지 알 수
  // 있지만, 거래처 포털 계정 아이디는 회사코드 없이 전역에서 유니크하다
  // (migration 162) — 그래서 둘 다 시도해보고 먼저 맞는 쪽을 쓴다.
  let email = loginId;
  if (!loginId.includes("@")) {
    // get_email_for_username/get_portal_email_for_username은 로그인 전
    // (비로그인/anon) 상태에서 호출돼야 하는데, anon에게 직접 실행 권한을
    // 주면 앱을 거치지 않고 공개된 anon key만으로 REST API를 직접 두드려
    // 아이디 존재 여부/이메일을 무제한 조회(계정 목록 수집)할 수 있다.
    // 그래서 이 함수들은 service_role에게만 실행 권한이 있고(migration
    // 75/162), 서버 액션 안에서 관리자 클라이언트로만 호출한다.
    let admin;
    try {
      admin = createAdminClient();
    } catch {
      return { error: "일시적인 오류로 로그인할 수 없습니다. 잠시 후 다시 시도해주세요." };
    }

    if (companyCode) {
      // 회사코드를 입력했으면 직원/거래처 포털 양쪽을 동시에 조회한다 —
      // 포털 계정은 회사코드를 안 쓰지만, 따로 기다리면 왕복이 늘어나니
      // 같이 보낸다(클라우드플레어 Workers에서 로그인마다 왕복 하나씩
      // 아낀다).
      const [
        { data: portalEmail, error: portalLookupError },
        { data: resolvedEmail, error: lookupError },
        { data: resolvedBlockReason, error: blockCheckError },
      ] = await logSlowSupabaseCall("login.lookup_email_batch", () =>
        Promise.all([
          admin.rpc("get_portal_email_for_username", { p_username: loginId }),
          admin.rpc("get_email_for_username", { p_slug: companyCode, p_username: loginId }),
          admin.rpc("get_login_block_reason", { p_slug: companyCode, p_username: loginId }),
        ])
      );

      if (portalLookupError || lookupError || blockCheckError) {
        return { error: "일시적인 오류로 로그인할 수 없습니다. 잠시 후 다시 시도해주세요." };
      }

      if (portalEmail) {
        email = portalEmail;
      } else if (resolvedEmail) {
        email = resolvedEmail;
        // 플랫폼 관리자가 회사(테넌트)를 비활성화했거나 이용기간이
        // 지났으면, 비밀번호가 맞아도 로그인 자체를 막아야 한다 — 아래
        // signInWithPassword는 그 상태를 모르므로 사유만 기억해 뒀다가, 비밀번호가
        // 맞는 것이 확인된 뒤에만 안내한다(비밀번호 없이 "이 회사/아이디가 존재하고
        // 비활성 상태"라는 정보를 알아낼 수 없게).
        blockReason = typeof resolvedBlockReason === "string" ? resolvedBlockReason : null;
      } else {
        recordLoginFailure(ip, throttleId);
        return { error: LOGIN_FAILED_MESSAGE };
      }
    } else {
      // 회사코드가 없으면 직원 로그인은 애초에 불가능하므로(테넌트를
      // 특정할 수 없음) 거래처 포털 계정 아이디로만 시도한다.
      const { data: portalEmail, error: portalLookupError } = await logSlowSupabaseCall(
        "login.lookup_portal_email",
        () => admin.rpc("get_portal_email_for_username", { p_username: loginId })
      );
      if (portalLookupError) {
        return { error: "일시적인 오류로 로그인할 수 없습니다. 잠시 후 다시 시도해주세요." };
      }
      if (!portalEmail) {
        return { error: "회사코드를 입력해주세요." };
      }
      email = portalEmail;
    }
  }

  const { data: signInData, error } = await logSlowSupabaseCall("login.signInWithPassword", () =>
    supabase.auth.signInWithPassword({ email, password })
  );

  if (error) {
    recordLoginFailure(ip, throttleId);
    return { error: LOGIN_FAILED_MESSAGE };
  }
  recordLoginSuccess(ip, throttleId);

  // 이메일 형식(아이디@...)으로 로그인하면 위 회사코드 경로의 차단 확인을 거치지 않으므로, 비밀번호가 맞은
  // 뒤 이 계정이 속한 회사의 상태를 직접 확인해 같은 기준(비활성/기간 만료)으로 막는다.
  if (!blockReason && signInData?.user) {
    try {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient.from("profiles").select("tenant_id").eq("id", signInData.user.id).maybeSingle();
      if (profile?.tenant_id) {
        const { data: tenant } = await adminClient
          .from("tenants")
          .select("disabled_at, plan_expires_at")
          .eq("id", profile.tenant_id)
          .maybeSingle();
        if (tenant?.disabled_at) blockReason = "disabled";
        else if (tenant?.plan_expires_at && new Date(tenant.plan_expires_at).getTime() < Date.now()) blockReason = "expired";
      }
    } catch {
      // 확인 자체가 실패하면 기존 동작(통과)을 유지한다 — 로그인 장애로 번지지 않게.
    }
  }

  // 비밀번호가 맞은 사용자에게만 비활성/만료 사유를 알려준다(위 주석 참고).
  if (blockReason === "disabled" || blockReason === "expired") {
    await supabase.auth.signOut();
    return {
      error:
        blockReason === "disabled"
          ? "이 회사 계정은 비활성화되었습니다. 관리자에게 문의해주세요."
          : "이용기간이 만료되었습니다. 관리자에게 문의해주세요.",
    };
  }

  // 중복 로그인 방지: 같은 계정으로 다른 곳에서 이미 로그인돼 있어도
  // Supabase Auth는 기본적으로 여러 세션을 동시에 허용한다 — scope:
  // "others"로 방금 만든 이 세션만 남기고 그 계정의 다른 모든 세션을
  // 강제 종료한다("최신 로그인만 유지" 정책, 사용자 확인). 실패해도 이
  // 로그인 자체를 막을 이유는 없어 에러는 무시한다.
  await logSlowSupabaseCall("login.signOutOtherSessions", () =>
    supabase.auth.signOut({ scope: "others" })
  );

  // 로그인 주소를 하나로 통일한다 — 직원이든 거래처/업체(하청) 포털
  // 계정이든 같은 /login에서 이메일(또는 회사코드+아이디)+비밀번호로
  // 로그인하고, 로그인에 성공한 뒤에야 "이 계정이 포털 계정인가, 어느
  // 종류인가"를 portal_identity()로 판단해 보내는 화면을 가른다(거래처는
  // /portal/orders, 업체는 /portal/assignments — 실제 분기는 포털
  // 레이아웃이 한다). 로그인 전에는 입력된 아이디만으로 직원/포털 종류를
  // 구분할 방법이 없다(이메일 형식이면 둘 다 가능한 입력이라).
  const { data: portalIdentity, error: portalIdentityError } = await logSlowSupabaseCall(
    "login.portal_identity",
    () => supabase.rpc("portal_identity")
  );
  if (portalIdentityError) {
    return { error: "일시적인 오류로 로그인할 수 없습니다. 잠시 후 다시 시도해주세요." };
  }
  if (portalIdentity && portalIdentity.length > 0) {
    redirect("/portal");
  }

  // 위치 QR처럼 로그인 안 된 상태에서 특정 화면으로 바로 들어왔을 때
  // 되돌아갈 경로. 다른 사이트로 튕기는 오픈 리다이렉트를 막기 위해
  // "/"로 시작하고 "//"(스킴 없는 절대 URL)로는 시작하지 않는 내부
  // 경로만 허용한다. "/\evil.com"도 막는다 — WHATWG URL 파서는 http(s)
  // 같은 "특수 스킴"에서 백슬래시를 슬래시와 동등하게 취급해서, 브라우저가
  // 이 경로를 https://evil.com/로 해석할 수 있다(헌법검사에서 발견 —
  // list-return.ts의 resolveBackHref와 같은 검사로 맞춤).
  const nextRaw = String(formData.get("next") ?? "");
  const next = /^\/[^/\\]/.test(nextRaw) ? nextRaw : "/dashboard";

  redirect(next);
}

export async function signOut() {
  const supabase = await createClient();
  await logSlowSupabaseCall("logout.signOut", () => supabase.auth.signOut());
  // out=1 — 로그아웃한 뒤의 로그인은 "보던 화면"이 아니라 메인으로(로그인 화면이 next 주소를 무시한다)
  redirect("/login?out=1");
}
