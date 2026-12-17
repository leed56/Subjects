import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { OrgRole } from "@/lib/subscription/types";
import { parseOrgRole } from "./permissions";
import { resolveSubscriptionStatus } from "@/lib/subscription/can";

export type OrgMemberContext = {
  userId: string;
  organizationId: string;
  role: OrgRole;
  email: string;
};

export async function getOrgMemberContext(): Promise<
  OrgMemberContext | { error: string; status: number }
> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Sign in required", status: 401 };
  }

  const { data: member, error } = await supabase
    .from("org_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !member?.organization_id) {
    return { error: "No shop found", status: 404 };
  }

  return {
    userId: user.id,
    organizationId: member.organization_id,
    role: parseOrgRole(member.role as string),
    email: user.email ?? "",
  };
}

export async function requireOrgOwner(): Promise<
  OrgMemberContext | { error: string; status: number }
> {
  const ctx = await getOrgMemberContext();
  if ("error" in ctx) return ctx;
  if (ctx.role !== "owner") {
    return { error: "Shop owner only", status: 403 };
  }
  return ctx;
}

/** Recheck the subscription on the server before privileged writes. */
export async function requireOrgWriteAccess(organizationId: string): Promise<
  { ok: true } | { error: string; status: number }
> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("subscriptions")
    .select("status, trial_ends_at, current_period_end")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) return { error: "Unable to verify subscription access", status: 503 };
  if (!data || (data.status !== "active" && data.status !== "trialing")) {
    return { error: "This shop is in view-only mode", status: 403 };
  }
  const status = resolveSubscriptionStatus({
    status: data.status,
    trialEndsAt: data.trial_ends_at,
    currentPeriodEnd: data.current_period_end,
  });
  return status === "active" || status === "trialing"
    ? { ok: true }
    : { error: "This shop is in view-only mode", status: 403 };
}
