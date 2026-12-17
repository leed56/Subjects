import { createBrowserClient } from "@/lib/supabase/client";
import type { Product } from "@/lib/types";

export async function updatePosCatalogueDetails(
  organizationId: string, product: Product, name: string, price: number,
): Promise<string | null> {
  const client = createBrowserClient();
  if (!client) return "Supabase not configured";
  const { error } = await client.rpc("update_pos_catalogue_details", {
    p_organization_id: organizationId,
    p_product_id: product.id,
    p_expected_name: product.name,
    p_expected_price: product.sellPrice,
    p_name: name,
    p_price: price,
  });
  return error?.message ?? null;
}
