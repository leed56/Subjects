import type { MetadataRoute } from "next";
import { APP_BASE_PATH, withBasePath } from "@/lib/base-path";

export default function manifest(): MetadataRoute.Manifest {
  const scope = APP_BASE_PATH ? `${APP_BASE_PATH}/` : "/";
  return {
    name: "LakBiz — Stock & Accounts",
    short_name: "LakBiz",
    description:
      "Stock, sales, banking and VAT for Sri Lankan shops — grocery, AC, vehicles and more.",
    start_url: withBasePath("/dashboard"),
    scope,
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#ffffff",
    theme_color: "#0d9488",
    lang: "si",
    dir: "ltr",
    categories: ["business", "finance", "productivity"],
    icons: [
      {
        src: withBasePath("/icon"),
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: withBasePath("/icon"),
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: withBasePath("/apple-icon"),
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
