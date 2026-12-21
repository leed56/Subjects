import { describe,expect,it,vi,beforeEach } from "vitest";
import { saveOrgShopSettings } from "./org-settings";
import { createBrowserClient } from "./client";
vi.mock("./client",()=>({createBrowserClient:vi.fn()}));
describe("shop cloud save",()=>{
  const sample={name:"QA Cooling",nameSi:"QA",email:"owner@example.test",vatRegistered:false,invoiceFooter:"QA only"};
  beforeEach(()=>vi.clearAllMocks());
  function mockUpdate(response:unknown){
    const maybeSingle=vi.fn().mockResolvedValue(response),select=vi.fn(()=>({maybeSingle})),eq=vi.fn(()=>({select})),update=vi.fn(()=>({eq})),from=vi.fn(()=>({update}));
    vi.mocked(createBrowserClient).mockReturnValue({from} as unknown as ReturnType<typeof createBrowserClient>);
    return {update,from,eq};
  }
  it("writes invoice identity atomically and confirms a matching row",async()=>{
    const m=mockUpdate({data:{id:"qa"},error:null});
    expect(await saveOrgShopSettings("qa",sample)).toBeNull();
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({name:sample.name,name_si:sample.nameSi,email:sample.email,invoice_footer:sample.invoiceFooter}));
    expect(m.eq).toHaveBeenCalledWith("id","qa");
  });
  it("surfaces write errors and refuses a zero-row update",async()=>{
    mockUpdate({data:null,error:{message:"write failed"}});
    expect(await saveOrgShopSettings("qa",sample)).toBe("write failed");
    mockUpdate({data:null,error:null});
    expect(await saveOrgShopSettings("qa",sample)).toContain("No permission");
  });
});
