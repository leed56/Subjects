import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  // These files are generic public PWA / offline assets and contain no tenant data.
  if (
    /^(?:\/lakbiz)?\/(?:sw\.js|manifest\.webmanifest|icon(?:-192)?|apple-icon|pos-(?:offline\.(?:html|css|js)|offline-db\.js|connectivity\.txt))$/.test(
      request.nextUrl.pathname,
    )
  ) {
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
