import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { sanitizeNextPath, translateOAuthCallbackError } from "@/lib/auth-redirect";
import { getAuthenticatedUser, isPublicSupabaseConfigured } from "@/lib/supabase/server";
import styles from "../page.module.css";
import LoginClient from "./login-client";

type LoginSearchParams = Promise<{
  next?: string | string[];
  mode?: string | string[];
  authError?: string | string[];
  error?: string | string[];
}>;

export default function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie logowania…</p>}>
        <LoginGate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginGate({ searchParams }: { searchParams: LoginSearchParams }) {
  await connection();
  const resolvedParams = await searchParams;
  const rawNext = Array.isArray(resolvedParams.next)
    ? resolvedParams.next[0]
    : resolvedParams.next;
  const rawMode = Array.isArray(resolvedParams.mode)
    ? resolvedParams.mode[0]
    : resolvedParams.mode;
  const rawAuthError = Array.isArray(resolvedParams.authError)
    ? resolvedParams.authError[0]
    : resolvedParams.authError;
  const rawError = Array.isArray(resolvedParams.error)
    ? resolvedParams.error[0]
    : resolvedParams.error;
  const nextPath = sanitizeNextPath(rawNext);
  const initialMode = rawMode === "register" ? "register" : "login";
  const initialError = translateOAuthCallbackError(rawAuthError ?? rawError);

  const user = await getAuthenticatedUser();
  if (user) {
    redirect(nextPath);
  }

  return (
    <LoginClient
      nextPath={nextPath}
      initialMode={initialMode}
      configured={isPublicSupabaseConfigured()}
      initialError={initialError}
    />
  );
}
