import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "다시만나 | 반려동물 수색 지원",
  description: "실종 반려동물의 단서를 모으고 다음 확인 장소와 행동을 찾으세요.",
  manifest: "/api/manifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "다시만나" },
  icons: { apple: "/icon-180.png", icon: "/icon-192.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#eaf0e3" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
