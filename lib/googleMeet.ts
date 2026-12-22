import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getPrisma } from "@/lib/prisma";
import { decryptGoogleRefreshToken } from "@/lib/googleMeetCrypto";
import { automaticMeetAllowed } from "@/lib/googleMeetAvailability";
import { createMeetSpaceWithToken, endMeetConferenceWithToken, GoogleMeetError, type MeetSpace } from "@/lib/googleMeetProvider";
export { GoogleMeetError } from "@/lib/googleMeetProvider";

export const GOOGLE_MEET_SCOPE = "https://www.googleapis.com/auth/meetings.space.created";
export const GOOGLE_OAUTH_SCOPES = ["openid", "email", GOOGLE_MEET_SCOPE] as const;

type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

type GoogleTokens = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
};

export function googleOAuthConfigured() {
  // Automatic Meet creation stays off on Production until the OAuth app is approved.
  if (!automaticMeetAllowed({ VERCEL_ENV: process.env.VERCEL_ENV, GOOGLE_MEET_AUTOMATIC_ENABLED: process.env.GOOGLE_MEET_AUTOMATIC_ENABLED })) return false;
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_OAUTH_REDIRECT_URI);
}

export function googleTokenEncryptionConfigured() {
  return Boolean(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY);
}

function getOAuthConfig(): GoogleOAuthConfig {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_OAUTH_REDIRECT_URI) {
    throw new GoogleMeetError("GOOGLE_NOT_CONFIGURED", "Google Meet connection is not configured for this environment.");
  }
  let uri: URL;
  try { uri = new URL(GOOGLE_OAUTH_REDIRECT_URI); } catch { throw new GoogleMeetError("GOOGLE_REDIRECT_INVALID", "Google OAuth redirect URI is invalid."); }
  if (uri.protocol !== "https:" && process.env.NODE_ENV !== "development") throw new GoogleMeetError("GOOGLE_REDIRECT_INVALID", "Google OAuth redirect URI must use HTTPS.");
  if (uri.pathname !== "/api/integrations/google/callback" || uri.search || uri.hash) throw new GoogleMeetError("GOOGLE_REDIRECT_INVALID", "Google OAuth redirect URI must use the exact SBA callback path without query parameters.");
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: uri.toString() };
}

export { decryptGoogleRefreshToken, encryptGoogleRefreshToken } from "@/lib/googleMeetCrypto";

export function createOAuthVerifier() {
  return randomBytes(48).toString("base64url");
}

export function createOAuthChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function createOAuthState() {
  return randomBytes(32).toString("base64url");
}

export function safeStateEqual(left: string, right: string) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && leftBytes.length > 0 && timingSafeEqual(leftBytes, rightBytes);
}

export async function exchangeGoogleCode(code: string, verifier: string) {
  const config = getOAuthConfig();
  const form = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
    code_verifier: verifier,
  });
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form, signal: AbortSignal.timeout(12000) });
  const tokens = await response.json().catch(() => ({})) as GoogleTokens;
  if (!response.ok || !tokens.access_token) throw new GoogleMeetError("GOOGLE_OAUTH_EXCHANGE_FAILED", "Google could not complete account authorization.", false, response.status);
  return tokens;
}

export async function fetchGoogleAccountEmail(accessToken: string) {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10000) });
  const result = await response.json().catch(() => ({})) as { email?: string; email_verified?: boolean };
  if (!response.ok || !result.email || result.email_verified !== true) throw new GoogleMeetError("GOOGLE_ACCOUNT_EMAIL_UNVERIFIED", "Google did not return a verified account email.", false, response.status);
  return result.email;
}

export async function getGoogleConnectionStatus(userId: string) {
  const connection = await getPrisma().googleMeetConnection.findUnique({ where: { userId }, select: { googleEmail: true, status: true, connectedAt: true } });
  const configured = googleOAuthConfigured() && googleTokenEncryptionConfigured();
  return { configured, connected: configured && connection?.status === "CONNECTED", status: connection?.status ?? null, googleEmail: connection?.googleEmail ?? null, connectedAt: connection?.connectedAt.toISOString() ?? null };
}

type CachedAccessToken = { token: string; expiresAt: number; connectionUpdatedAt: number };
const accessTokens = new Map<string, CachedAccessToken>();

export async function getGoogleAccessToken(userId: string) {
  const prisma = getPrisma();
  const connection = await prisma.googleMeetConnection.findUnique({ where: { userId } });
  if (!connection || connection.status !== "CONNECTED") throw new GoogleMeetError("GOOGLE_RECONNECT_REQUIRED", "Connect or reconnect a Google account before creating a meeting.");
  const cached = accessTokens.get(userId);
  if (cached && cached.expiresAt > Date.now() + 60000 && cached.connectionUpdatedAt === connection.updatedAt.getTime()) return cached.token;

  const config = getOAuthConfig();
  const refreshToken = decryptGoogleRefreshToken(connection.encryptedRefreshToken);
  const form = new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new GoogleMeetError("GOOGLE_AUTH_UNAVAILABLE", "Google authorization is temporarily unavailable. Try again shortly.", true);
  }
  const tokens = await response.json().catch(() => ({})) as GoogleTokens;
  if (!response.ok || !tokens.access_token) {
    if (tokens.error === "invalid_grant") {
      accessTokens.delete(userId);
      await prisma.googleMeetConnection.update({ where: { userId }, data: { status: "REAUTH_REQUIRED" } });
      throw new GoogleMeetError("GOOGLE_RECONNECT_REQUIRED", "Google authorization expired. Reconnect the account to continue.");
    }
    throw new GoogleMeetError("GOOGLE_AUTH_UNAVAILABLE", "Google authorization is temporarily unavailable. Try again shortly.", false, response.status);
  }
  const token = tokens.access_token;
  accessTokens.set(userId, { token, expiresAt: Date.now() + Math.max(60, tokens.expires_in ?? 3600) * 1000, connectionUpdatedAt: connection.updatedAt.getTime() });
  return token;
}

function logProviderTiming(event: string, started: number, status: number | string) {
  if (process.env.VERCEL_ENV === "preview" || process.env.ACADEMY_PERF_LOG === "1") {
    console.info(JSON.stringify({ event, provider: "google-meet", elapsedMs: Math.round(performance.now() - started), status }));
  }
}

export async function createGoogleMeetSpace(teacherId: string): Promise<MeetSpace> {
  const started = performance.now();
  const accessToken = await getGoogleAccessToken(teacherId);
  try {
    const space = await createMeetSpaceWithToken(accessToken);
    logProviderTiming("googleMeet.createSpace", started, "success");
    return space;
  } catch (error) {
    logProviderTiming("googleMeet.createSpace", started, error instanceof GoogleMeetError ? error.httpStatus ?? error.code : "unknown");
    throw error;
  }
}

export async function endGoogleMeetConference(teacherId: string, spaceName: string) {
  const accessToken = await getGoogleAccessToken(teacherId);
  await endMeetConferenceWithToken(accessToken, spaceName);
}

export async function revokeGoogleConnection(userId: string) {
  const prisma = getPrisma();
  const connection = await prisma.googleMeetConnection.findUnique({ where: { userId } });
  if (!connection) return { providerRevoked: true };
  let providerRevoked = false;
  try {
    const refreshToken = decryptGoogleRefreshToken(connection.encryptedRefreshToken);
    const response = await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(7000) });
    providerRevoked = response.ok || response.status === 400;
  } catch {
    // Removing the local token remains possible if Google is unavailable or the configured key rotated.
  }
  accessTokens.delete(userId);
  await prisma.googleMeetConnection.deleteMany({ where: { userId } });
  return { providerRevoked };
}

export function hashMeetOperationInput(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function prepareGoogleMeetOperation(input: { classId: string; requestKey: string; teacherId: string; inputHash: string }) {
  const prisma = getPrisma();
  let operation = await prisma.googleMeetOperation.findUnique({ where: { classId: input.classId } });
  if (!operation) {
    try {
      operation = await prisma.googleMeetOperation.create({ data: { ...input, status: "CREATING" } });
      return { operation, ownsAttempt: true };
    } catch (error) {
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "P2002") throw error;
      operation = await prisma.googleMeetOperation.findUnique({ where: { classId: input.classId } });
      if (!operation) throw error;
    }
  }
  if (operation.teacherId !== input.teacherId || operation.inputHash !== input.inputHash) {
    throw new GoogleMeetError("MEET_OPERATION_CONFLICT", "A different Google Meet start request already exists for this class.");
  }
  if (operation.status === "FAILED") {
    const claimed = await prisma.googleMeetOperation.updateMany({ where: { classId: input.classId, status: "FAILED" }, data: { status: "CREATING", requestKey: input.requestKey, errorCode: null } });
    operation = await prisma.googleMeetOperation.findUnique({ where: { classId: input.classId } });
    return { operation: operation!, ownsAttempt: claimed.count === 1 };
  }
  if (operation.status === "CREATING" && Date.now() - operation.updatedAt.getTime() > 120000) {
    await prisma.googleMeetOperation.updateMany({ where: { classId: input.classId, status: "CREATING", updatedAt: operation.updatedAt }, data: { status: "UNKNOWN", errorCode: "GOOGLE_CREATE_OUTCOME_UNKNOWN" } });
    operation = await prisma.googleMeetOperation.findUnique({ where: { classId: input.classId } });
  }
  return { operation: operation!, ownsAttempt: false };
}
