import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { extractSavedPriorityRules } from "@/lib/calendar-preferences";
import { decodeGoogleCalendarCookie, GOOGLE_CALENDAR_COOKIE } from "@/lib/google-calendar";
import { listRecentRunsForAllMissions } from "@/lib/mission-runs";
import { MISSION_IDS, type MissionId } from "@/lib/missions";
import { getProfile } from "@/lib/profile";
import { getAuthenticatedSupabaseContext } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import MissionsClient from "./missions-client";

type MissionsSearchParams = Promise<{
  mission?: string | string[];
  gcal?: string | string[];
  gcalError?: string | string[];
}>;

function translateCalendarError(code: string | undefined): string | null {
  if (!code) return null;
  const normalized = code.trim().toLowerCase();
  if (normalized === "cancelled") {
    return "Połączenie z Kalendarzem Google zostało anulowane.";
  }
  if (normalized === "no_token") {
    return "Google nie przekazał tokenu dostępu do kalendarza. Spróbuj ponownie i zaznacz zgodę na wyświetlanie Kalendarza Google.";
  }
  if (normalized === "oauth_failed") {
    return "Nie udało się połączyć z Kalendarzem Google. Spróbuj ponownie.";
  }
  return null;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function MissionsPage({ searchParams }: { searchParams: MissionsSearchParams }) {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie misji…</p>}>
        <MissionsGate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function MissionsGate({ searchParams }: { searchParams: MissionsSearchParams }) {
  await connection();
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
    redirect("/login?next=%2Fmisje");
  }
  const { supabase, user } = auth;

  const resolvedParams = await searchParams;
  const rawMission = firstParam(resolvedParams.mission);
  const initialMission: MissionId =
    rawMission && (MISSION_IDS as ReadonlyArray<string>).includes(rawMission)
      ? (rawMission as MissionId)
      : "raport";

  const cookieStore = await cookies();
  const initialCalendarConnected =
    decodeGoogleCalendarCookie(cookieStore.get(GOOGLE_CALENDAR_COOKIE)?.value, user.id) !== null;

  const gcalFlag = firstParam(resolvedParams.gcal);
  const autoFetchCalendar = gcalFlag === "1" && initialCalendarConnected;
  const initialCalendarError = translateCalendarError(firstParam(resolvedParams.gcalError));
  const [initialRunsByMission, profile] = await Promise.all([
    listRecentRunsForAllMissions(supabase),
    getProfile(supabase).catch(() => ({ id: null, name: null, preferences: {} })),
  ]);
  const initialPriorityRules = extractSavedPriorityRules(profile.preferences);

  return (
    <MissionsClient
      userDisplay={extractUserDisplayInfo(user)}
      initialMission={initialMission}
      initialCalendarConnected={initialCalendarConnected}
      autoFetchCalendar={autoFetchCalendar}
      initialCalendarError={initialCalendarError}
      initialRunsByMission={initialRunsByMission}
      initialPriorityRules={initialPriorityRules}
    />
  );
}
