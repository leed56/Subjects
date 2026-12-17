import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  createTeamMember,
  removeTeamMember,
  resetTeamMemberPassword,
  TEAM_MEMBER_ROLES,
  updateTeamMemberRole,
} from "@/lib/org-role/create-team-member";
import { requireOrgOwner, requireOrgWriteAccess } from "@/lib/org-role/require-org-role";
import { parseOrgRole } from "@/lib/org-role/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { OrgRole } from "@/lib/subscription/types";
import { sectorAllowsTeamRole } from "@/lib/sector-features";

export async function GET() {
  const owner = await requireOrgOwner();
  if ("error" in owner) {
    return NextResponse.json({ ok: false, error: owner.error }, { status: owner.status });
  }

  const supabase = await createServerSupabaseClient();
  const { data: members, error } = await supabase
    .from("org_members")
    .select("user_id, role, created_at")
    .eq("organization_id", owner.organizationId)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const admin = createAdminSupabaseClient();
  const rows = await Promise.all(
    (members ?? []).map(async (m) => {
      let email: string | null = null;
      if (admin) {
        const { data } = await admin.auth.admin.getUserById(m.user_id);
        email = data.user?.email ?? null;
      }
      return {
        userId: m.user_id,
        role: parseOrgRole(m.role as string),
        email,
        createdAt: m.created_at,
      };
    }),
  );

  return NextResponse.json({ ok: true, members: rows });
}

const INVITE_ROLES = TEAM_MEMBER_ROLES;

export async function POST(request: Request) {
  const owner = await requireOrgOwner();
  if ("error" in owner) {
    return NextResponse.json({ ok: false, error: owner.error }, { status: owner.status });
  }
  const access = await requireOrgWriteAccess(owner.organizationId);
  if ("error" in access) {
    return NextResponse.json({ ok: false, error: access.error }, { status: access.status });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not configured" },
      { status: 503 },
    );
  }

  let body: {
    action?: "create" | "reset_password" | "update_role" | "remove_member";
    email?: string;
    password?: string;
    role?: OrgRole;
    userId?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const action = body.action ?? "create";

  if ((action === "create" || action === "update_role") && body.role === "technician") {
    const { data: org } = await admin.from("organizations").select("sector").eq("id", owner.organizationId).maybeSingle();
    const { data: enabled, error } = await admin.rpc("org_has_module", { org_id: owner.organizationId, module_key: "ac_jobs" });
    if (!org || !sectorAllowsTeamRole(org.sector, body.role) || error || enabled !== true) {
      return NextResponse.json({ ok: false, error: "Technician access is available only for an enabled HVAC workspace." }, { status: 403 });
    }
  }

  if (action === "update_role" || action === "remove_member") {
    const targetUserId = body.userId?.trim() ?? "";
    if (!targetUserId) {
      return NextResponse.json({ ok: false, error: "userId required" }, { status: 400 });
    }

    if (action === "update_role") {
      const role = parseOrgRole(body.role ?? "data_entry");
      const result = await updateTeamMemberRole({
        admin,
        organizationId: owner.organizationId,
        requestingUserId: owner.userId,
        targetUserId,
        role,
      });
      if ("error" in result) {
        return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
      }
      return NextResponse.json({ ok: true, member: result });
    }

    const result = await removeTeamMember({
      admin,
      organizationId: owner.organizationId,
      requestingUserId: owner.userId,
      targetUserId,
    });
    if ("error" in result) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, member: result });
  }

  const email = body.email?.trim().toLowerCase() ?? "";
  const password = body.password?.trim() ?? "";
  const role = parseOrgRole(body.role ?? "data_entry");

  if (!email || !email.includes("@")) {
    return NextResponse.json({ ok: false, error: "Valid email required" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json(
      { ok: false, error: "Password must be at least 8 characters" },
      { status: 400 },
    );
  }

  if (action === "reset_password") {
    const reset = await resetTeamMemberPassword({
      admin,
      organizationId: owner.organizationId,
      email,
      password,
    });
    if ("error" in reset) {
      return NextResponse.json({ ok: false, error: reset.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, member: reset, reset: true });
  }

  if (!INVITE_ROLES.includes(role)) {
    return NextResponse.json({ ok: false, error: "Invalid role" }, { status: 400 });
  }

  const result = await createTeamMember({
    admin,
    organizationId: owner.organizationId,
    ownerUserId: owner.userId,
    email,
    password,
    role,
  });

  if ("error" in result) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    member: result,
  });
}
