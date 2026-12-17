import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: vi.fn(),
  client: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({ isSupabaseConfigured: mocks.configured }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: mocks.client }));
vi.mock("@/lib/messaging/textlk-server", () => ({ isTextLkConfigured: () => true }));
vi.mock("@/lib/messaging/wasender-server", () => ({ isWasenderConfigured: () => true }));

import { GET } from "./route";

describe("message status", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.client.mockResolvedValue({ auth: { getUser: mocks.getUser } });
  });

  it("fails closed without creating a client when Supabase is unavailable", async () => {
    mocks.configured.mockReturnValue(false);
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ configured: false, whatsappConfigured: false });
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("requires a signed in user before reporting channel availability", async () => {
    mocks.configured.mockReturnValue(true);
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await GET()).status).toBe(401);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "test-user" } } });
    expect(await (await GET()).json()).toEqual({ configured: true, whatsappConfigured: true });
  });
});
