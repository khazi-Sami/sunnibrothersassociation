// Legacy public uploads cannot provide course-level authorization. Block direct
// access until the files are migrated to protected storage.
export function proxy() {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/uploads/:path*"] };
