import type { User } from "@supabase/supabase-js";
import { isAdminEmail } from "@/lib/admin";

export interface UserDisplayInfo {
  displayName: string;
  firstName: string | null;
  email: string | null;
  avatarUrl: string | null;
  initial: string;
  isAdmin?: boolean;
}

function readStringField(record: Record<string, unknown> | undefined, keys: string[]): string | null {
  if (!record) return null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

function sanitizeAvatarUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function extractFirstName(
  givenName: string | null,
  fullName: string | null,
): string | null {
  if (givenName) {
    const first = givenName.split(/\s+/)[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  if (fullName) {
    const first = fullName.split(/\s+/)[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  return null;
}

// Odczytuje imię, e-mail i zdjęcie profilowe z rzeczywistych pól metadanych Supabase / Google.
export function extractUserDisplayInfo(user: User): UserDisplayInfo {
  const userMeta =
    typeof user.user_metadata === "object" && user.user_metadata !== null
      ? (user.user_metadata as Record<string, unknown>)
      : undefined;
  const identityMeta =
    typeof user.identities?.[0]?.identity_data === "object" &&
    user.identities?.[0]?.identity_data !== null
      ? (user.identities[0].identity_data as Record<string, unknown>)
      : undefined;

  const fullName =
    readStringField(userMeta, ["full_name", "name", "preferred_username"]) ??
    readStringField(identityMeta, ["full_name", "name", "preferred_username"]);
  const givenName =
    readStringField(userMeta, ["given_name"]) ??
    readStringField(identityMeta, ["given_name"]);
  const email =
    (typeof user.email === "string" && user.email.trim()) ||
    readStringField(userMeta, ["email"]) ||
    readStringField(identityMeta, ["email"]) ||
    null;

  const rawAvatar =
    readStringField(userMeta, ["avatar_url", "picture"]) ??
    readStringField(identityMeta, ["avatar_url", "picture"]);
  const avatarUrl = sanitizeAvatarUrl(rawAvatar);

  const firstName = extractFirstName(givenName, fullName);
  const displayName = fullName ?? givenName ?? email ?? "Użytkownik";
  const initialSource = firstName ?? displayName;
  const initial = (Array.from(initialSource.trim())[0] ?? "U").toUpperCase();

  return {
    displayName,
    firstName,
    email,
    avatarUrl,
    initial,
    isAdmin: isAdminEmail(email),
  };
}

export function fallbackUserDisplayFromEmail(email: string | null | undefined): UserDisplayInfo | null {
  const clean = email?.trim();
  if (!clean) return null;
  const initial = (Array.from(clean)[0] ?? "U").toUpperCase();
  return {
    displayName: clean,
    firstName: null,
    email: clean,
    avatarUrl: null,
    initial,
  };
}
