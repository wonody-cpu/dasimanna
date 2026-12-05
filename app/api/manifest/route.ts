import type { MetadataRoute } from "next";

export function GET() {
  const manifest: MetadataRoute.Manifest = {
    id: "/", name: "다시만나", short_name: "다시만나",
    description: "가족과 함께하는 반려동물 수색",
    start_url: "/", scope: "/", display: "standalone",
    background_color: "#fbf8f2", theme_color: "#eaf0e3",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
