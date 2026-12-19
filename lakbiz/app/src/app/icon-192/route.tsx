import { ImageResponse } from "next/og";
import { LakBizIconImage } from "@/lib/pwa/icon-image";

export function GET() {
  return new ImageResponse(
    <LakBizIconImage fontSize={84} radius={42} />,
    { width: 192, height: 192 },
  );
}
