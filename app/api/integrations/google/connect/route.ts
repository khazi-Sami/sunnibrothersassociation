import { NextResponse } from "next/server";
import { canTeach, getCurrentDatabaseUser } from "@/lib/databaseAuth";
import { createOAuthChallenge, createOAuthState, createOAuthVerifier, GOOGLE_OAUTH_SCOPES, googleOAuthConfigured, googleTokenEncryptionConfigured } from "@/lib/googleMeet";

export const runtime = "nodejs";

const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/api/integrations/google/callback", maxAge: 600 };

export async function GET(req: Request) {
  const user = await getCurrentDatabaseUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (!canTeach(user)) return NextResponse.redirect(new URL("/education", req.url));
  const settingsUrl = new URL("/education/settings/google", req.url);
  if (!googleOAuthConfigured() || !googleTokenEncryptionConfigured()) {
    settingsUrl.searchParams.set("google", "not-configured");
    return NextResponse.redirect(settingsUrl);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI!;
  let redirectTarget: URL;
  try { redirectTarget = new URL(redirectUri); } catch {
    settingsUrl.searchParams.set("google", "not-configured");
    return NextResponse.redirect(settingsUrl);
  }
  if (redirectTarget.origin !== new URL(req.url).origin || redirectTarget.pathname !== "/api/integrations/google/callback" || redirectTarget.search || redirectTarget.hash) {
    settingsUrl.searchParams.set("google", "not-configured");
    return NextResponse.redirect(settingsUrl);
  }
  const state = createOAuthState();
  const verifier = createOAuthVerifier();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: createOAuthChallenge(verifier),
    code_challenge_method: "S256",
  }).toString();
  const response = NextResponse.redirect(url);
  response.cookies.set("sba-google-state", state, cookieOptions);
  response.cookies.set("sba-google-verifier", verifier, cookieOptions);
  response.cookies.set("sba-google-user", user.id, cookieOptions);
  return response;
}
