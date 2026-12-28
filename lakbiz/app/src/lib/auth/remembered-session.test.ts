import { describe, expect, it } from "vitest";
import { stringToBase64URL } from "@supabase/ssr";
import { rememberedSessionUser } from "./remembered-session";
import { isDefinitiveAuthRejection } from "./demo-cookie";
import { isStaticShopShell } from "./shop-shell-routes";

const url = "https://lakbiz-qa.supabase.co";
const key = "sb-lakbiz-qa-auth-token";
const session = { access_token: "expired-token", refresh_token: "refresh-token",
  expires_at: 1, user: { id: "owner-a", email: "qa@example.test", app_metadata: { role: "admin" } } };
const encoded = "base64-" + stringToBase64URL(JSON.stringify(session));
describe("persistent session identity", () => {
  it("remembers an owner across access token expiry and removes unverified metadata", () => {
    expect(rememberedSessionUser(key+"="+encoded, url)).toMatchObject({ id: "owner-a", app_metadata: {}, user_metadata: {} });
  });
  it("restores chunked Supabase cookies and legacy JSON", () => {
    expect(rememberedSessionUser(key+".0="+encoded.slice(0,40)+"; "+key+".1="+encoded.slice(40), url)?.id).toBe("owner-a");
    expect(rememberedSessionUser(key+"="+encodeURIComponent(JSON.stringify(session)), url)?.id).toBe("owner-a");
  });
  it("rejects another project, partial cookies, and invalid or missing session", () => {
    expect(rememberedSessionUser(key+"="+encoded, "https://other.supabase.co")).toBeNull();
    expect(rememberedSessionUser(key+".1="+encoded.slice(40), url)).toBeNull();
    expect(rememberedSessionUser(key+"=broken", url)).toBeNull();
    expect(rememberedSessionUser("", url)).toBeNull();
    expect(rememberedSessionUser(key+"="+encodeURIComponent(JSON.stringify({...session, refresh_token:""})), url)).toBeNull();
  });
  it("does not revoke a session for a transient rotation race or network error", () => {
    expect(isDefinitiveAuthRejection({code:"refresh_token_already_used",status:400})).toBe(false);
    expect(isDefinitiveAuthRejection({name:"AuthRetryableFetchError",status:503})).toBe(false);
    expect(isDefinitiveAuthRejection({code:"refresh_token_not_found",status:400})).toBe(true);
    expect(isDefinitiveAuthRejection({status:401})).toBe(true);
  });
  it("only permits explicitly listed client shells, not private APIs, admin or invoices", () => {
    for (const path of ["/lakbiz/dashboard","/sales","/lakbiz/stock/rolls/","/vehicles","/jobs"]) expect(isStaticShopShell(path)).toBe(true);
    for (const path of ["/api/sales","/lakbiz/admin","/bills/private-id","/sales/private-id","/login"]) expect(isStaticShopShell(path)).toBe(false);
  });
});
