export const APP_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/**
 * Prefixes an app-internal absolute path (e.g. "/api/admin/me", "/login", "/sw.js")
 * with Next.js `basePath` when deployed under a subpath such as `/lakbiz`.
 */
export function withBasePath(path: string): string {
  if (!APP_BASE_PATH) return path;
  if (!path.startsWith("/")) return path;
  if (path === APP_BASE_PATH || path.startsWith(`${APP_BASE_PATH}/`)) return path;
  return `${APP_BASE_PATH}${path}`;
}
