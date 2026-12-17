import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTeamMember, resetTeamMemberPassword } from "./create-team-member";

function mockAdmin(membership: { organization_id: string; role: string } | null, lookupError: string | null = null, newUser = false) {
  const updateUserById = vi.fn().mockResolvedValue({ error: null });
  const deleteUser = vi.fn().mockResolvedValue({ error: null });
  const insert = vi.fn().mockResolvedValue({ error: null });
  const admin = {
    auth: { admin: {
      createUser: vi.fn().mockResolvedValue(newUser
        ? { data: { user: { id: "staff" } }, error: null }
        : { data: null, error: { message: "User already registered" } }),
      listUsers: vi.fn().mockResolvedValue({ data: { users: [{ id: "staff", email: "staff@example.com" }] }, error: null }),
      getUserById: vi.fn().mockResolvedValue({ data: { user: { id: "staff", email_confirmed_at: "2026-01-01" } }, error: null }),
      updateUserById,
      deleteUser,
    } },
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: membership, error: lookupError ? { message: lookupError } : null }) }) }),
      insert,
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    })),
  } as unknown as SupabaseClient;
  return { admin, updateUserById, deleteUser, insert };
}

const input = { organizationId: "shop-a", ownerUserId: "owner", email: "staff@example.com", password: "test-password", role: "cashier" as const };

describe("staff account isolation", () => {
  it.each([
    [{ organization_id: "shop-b", role: "cashier" }, null],
    [null, null],
    [{ organization_id: "shop-a", role: "owner" }, null],
    [null, "lookup failed"],
  ])("never changes credentials before verifying membership", async (membership, error) => {
    const mock = mockAdmin(membership, error);
    expect(await createTeamMember({ ...input, admin: mock.admin })).toHaveProperty("error");
    expect(mock.updateUserById).not.toHaveBeenCalled();
    expect(mock.deleteUser).not.toHaveBeenCalled();
  });

  it("allows the owner to reset an existing non-owner in the same shop", async () => {
    const mock = mockAdmin({ organization_id: "shop-a", role: "cashier" });
    expect(await createTeamMember({ ...input, admin: mock.admin })).toEqual({ userId: "staff", email: input.email, role: "cashier" });
    expect(mock.updateUserById).toHaveBeenCalledOnce();
  });

  it("creates a membership for a newly created auth user", async () => {
    const mock = mockAdmin(null, null, true);
    expect(await createTeamMember({ ...input, admin: mock.admin })).toHaveProperty("userId", "staff");
    expect(mock.insert).toHaveBeenCalledWith({ organization_id: "shop-a", user_id: "staff", role: "cashier" });
  });

  it("refuses to reset the owner through the staff endpoint", async () => {
    const mock = mockAdmin({ organization_id: "shop-a", role: "owner" });
    expect(await resetTeamMemberPassword({ ...input, admin: mock.admin })).toHaveProperty("error");
    expect(mock.updateUserById).not.toHaveBeenCalled();
  });
});
