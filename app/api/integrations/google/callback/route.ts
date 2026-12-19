import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { canTeach, getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { decryptGoogleRefreshToken, encryptGoogleRefreshToken, exchangeGoogleCode, fetchGoogleAccountEmail, GOOGLE_MEET_SCOPE, googleOAuthConfigured, googleTokenEncryptionConfigured, safeStateEqual } from "@/lib/googleMeet";
import { getPrisma } from "@/lib/prisma";

export const runtime = "nodejs";

const names = ["sba-google-state", "sba-google-verifier", "sba-google-user"] as const;

function settingsRedirect(req: Request, result: string, error?: string) {
  const url = new URL("/education/settings/google", req.url);
  url.searchParams.set("google", result);
  if (error) url.searchParams.set("reason", error);
  const response = NextResponse.redirect(url);
  for (const name of names) response.cookies.set(name, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/integrations/google/callback", maxAge: 0 });
  return response;
}

export async function GET(req: Request) {
  const user = await getCurrentDatabaseUser();
  if (!user) return settingsRedirect(req, "sign-in-required");
  if (!canTeach(user)) return settingsRedirect(req, "not-authorized");

  const query = new URL(req.url).searchParams;
  const cookieStore = await cookies();
  const expectedState = cookieStore.get("sba-google-state")?.value;
  const verifier = cookieStore.get("sba-google-verifier")?.value;
  const initialUserId = cookieStore.get("sba-google-user")?.value;
  const returnedState = query.get("state") ?? "";
  if (!expectedState || !verifier || !initialUserId || initialUserId !== user.id || !safeStateEqual(expectedState, returnedState)) {
    return settingsRedirect(req, "failed", "state");
  }
  if (query.get("error")) return settingsRedirect(req, "cancelled");
  const code = query.get("code");
  if (!code || !googleOAuthConfigured() || !googleTokenEncryptionConfigured()) return settingsRedirect(req, "failed", "configuration");

  try {
    const tokens = await exchangeGoogleCode(code, verifier);
    if (tokens.scope && !tokens.scope.split(/\s+/).includes(GOOGLE_MEET_SCOPE)) return settingsRedirect(req, "failed", "scope");
    const googleEmail = await fetchGoogleAccountEmail(tokens.access_token!);
    const prisma = getPrisma();
    const previous = await prisma.googleMeetConnection.findUnique({ where: { userId: user.id }, select: { encryptedRefreshToken: true } });
    const refreshToken = tokens.refresh_token;
    if (!refreshToken && previous) decryptGoogleRefreshToken(previous.encryptedRefreshToken);
    const encryptedRefreshToken = refreshToken ? encryptGoogleRefreshToken(refreshToken) : previous?.encryptedRefreshToken;
    if (!encryptedRefreshToken) return settingsRedirect(req, "failed", "refresh-token");
    await prisma.googleMeetConnection.upsert({
      where: { userId: user.id },
      create: { userId: user.id, googleEmail, encryptedRefreshToken, status: "CONNECTED" },
      update: { googleEmail, encryptedRefreshToken, status: "CONNECTED", connectedAt: new Date() },
    });
    return settingsRedirect(req, "connected");
  } catch (error) {
    console.warn(JSON.stringify({ event: "googleMeet.oauthCallback", error: error instanceof Error ? error.name : "UnknownError" }));
    return settingsRedirect(req, "failed", error instanceof Error && "code" in error ? String(error.code) : "exchange");
  }
}
