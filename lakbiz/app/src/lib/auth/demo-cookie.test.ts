import { describe, expect, it } from "vitest";
import {
  hasExplicitDemoCookie,
  hasSupabaseAuthCookie,
  isDefinitiveAuthRejection,
} from "./demo-cookie";

describe("demo-cookie guards", () => {
  it("only enables demo mode when lakbiz-demo-mode=1 cookie is explicitly set and no Supabase auth cookie exists", () => {
    expect(hasExplicitDemoCookie("")).toBe(false);
    expect(hasExplicitDemoCookie("sb-xyz-auth-token=abc")).toBe(false);
    expect(hasExplicitDemoCookie("lakbiz-demo-mode=0")).toBe(false);
    expect(hasExplicitDemoCookie("foo=1; lakbiz-demo-mode=1; bar=2")).toBe(true);
    expect(hasExplicitDemoCookie("lakbiz-demo-mode=1; sb-xyz-auth-token.0=abc")).toBe(false);
    expect(hasSupabaseAuthCookie("sb-xyz-auth-token.0=abc")).toBe(true);
    expect(hasSupabaseAuthCookie("lakbiz-demo-mode=1")).toBe(false);
  });

  it("treats transient fetch errors as non-definitive so offline users stay signed in", () => {
    expect(isDefinitiveAuthRejection({ name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 })).toBe(false);
    expect(isDefinitiveAuthRejection(new Error("NetworkError when attempting to fetch resource"))).toBe(false);
  });

  it("treats 401/403 and invalid/revoked JWTs as definitive rejections", () => {
    expect(isDefinitiveAuthRejection({ status: 401, message: "Invalid JWT" })).toBe(true);
    expect(isDefinitiveAuthRejection({ status: 403, message: "Session not found" })).toBe(true);
    expect(isDefinitiveAuthRejection({ message: "Invalid Refresh Token: Refresh Token Not Found" })).toBe(true);
  });
});
