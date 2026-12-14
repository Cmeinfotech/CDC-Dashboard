import type { Metadata } from "next";
import "./globals.css";
import "./missing-asins.css";
import "./typography.css";
import { GlobalDateRangeProvider } from "../components/GlobalDateRange";

export const metadata: Metadata = {
  title: "CDC Sales Analytics",
  description: "Continuous product intelligence for sales and ASIN performance.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  openGraph: {
    title: "CDC Sales Analytics",
    description: "Continuous product intelligence for sales and ASIN performance.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "CDC Sales Analytics dashboard" }],
  },
  twitter: { card: "summary_large_image", title: "CDC Sales Analytics", description: "Continuous product intelligence", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><GlobalDateRangeProvider>{children}</GlobalDateRangeProvider></body></html>;
}
