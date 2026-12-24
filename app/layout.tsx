import type { Metadata } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { SITE_URL } from "@/lib/seo/platform";
import EklavyaLauncher from "@/components/eklavya/EklavyaLauncher";
import "./globals.css";

const inter = localFont({ src: "./fonts/Inter.woff2", variable: "--font-inter", display: "swap", weight: "100 900" });
const poppins = localFont({
  variable: "--font-poppins", display: "swap",
  src: [
    { path: "./fonts/Poppins-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Poppins-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Poppins-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Poppins-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/Poppins-800.woff2", weight: "800", style: "normal" },
  ],
});
const manrope = localFont({ src: "./fonts/Manrope.woff2", variable: "--font-manrope", display: "swap", weight: "200 800" });
const cormorant = localFont({
  variable: "--font-cormorant", display: "swap",
  src: [
    { path: "./fonts/Cormorant-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Cormorant-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Cormorant-500-italic.woff2", weight: "500", style: "italic" },
    { path: "./fonts/Cormorant-600-italic.woff2", weight: "600", style: "italic" },
  ],
});
const devanagari = localFont({
  variable: "--font-devanagari", display: "swap",
  src: [{ path: "./fonts/NotoSerifDevanagari-500.woff2", weight: "500", style: "normal" }, { path: "./fonts/NotoSerifDevanagari-600.woff2", weight: "600", style: "normal" }],
});
/** Sans Devanagari for cards, forms and staff screens: Hindi text falls back to it when Inter has no glyph. */
const devanagariSans = localFont({
  variable: "--font-devanagari-sans", display: "swap",
  src: [
    { path: "./fonts/NotoSansDevanagari-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/NotoSansDevanagari-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/NotoSansDevanagari-700.woff2", weight: "700", style: "normal" },
  ],
});
const fraunces = localFont({ src: "./fonts/Fraunces.woff2", variable: "--font-fraunces", display: "swap", weight: "100 900" });
// School-website layouts (lib/site/design.ts). Not preloaded: a browser downloads one only on a site whose layout uses it.
const outfit = localFont({
  variable: "--font-outfit", display: "swap", preload: false,
  src: [
    { path: "../public/site-look/fonts/outfit-400.woff2", weight: "400", style: "normal" },
    { path: "../public/site-look/fonts/outfit-700.woff2", weight: "700", style: "normal" },
  ],
});
const jakarta = localFont({
  variable: "--font-jakarta", display: "swap", preload: false,
  src: [
    { path: "../public/site-look/fonts/plus-jakarta-sans-400.woff2", weight: "400", style: "normal" },
    { path: "../public/site-look/fonts/plus-jakarta-sans-700.woff2", weight: "700", style: "normal" },
  ],
});
const space = localFont({
  variable: "--font-space", display: "swap", preload: false,
  src: [
    { path: "../public/site-look/fonts/space-grotesk-400.woff2", weight: "400", style: "normal" },
    { path: "../public/site-look/fonts/space-grotesk-700.woff2", weight: "700", style: "normal" },
  ],
});
const dmserif = localFont({
  src: "../public/site-look/fonts/dm-serif-display-400.woff2",
  variable: "--font-dmserif", display: "swap", weight: "400", style: "normal", preload: false,
});
const montserrat = localFont({
  variable: "--font-montserrat", display: "swap", preload: false,
  src: [
    { path: "../public/site-look/fonts/montserrat-400.woff2", weight: "400", style: "normal" },
    { path: "../public/site-look/fonts/montserrat-700.woff2", weight: "700", style: "normal" },
  ],
});
const baloo = localFont({
  variable: "--font-baloo", display: "swap", preload: false,
  src: [
    { path: "../public/site-look/fonts/baloo-2-400.woff2", weight: "400", style: "normal" },
    { path: "../public/site-look/fonts/baloo-2-700.woff2", weight: "700", style: "normal" },
  ],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "DronaIQ — School Operating System for Indian K-12 Schools", template: "%s | DronaIQ" },
  description: "Operating system, role portals, fee management, and CBSE public disclosure website platform for Indian K-12 schools.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers() opts into dynamic rendering so the per-request CSP nonce is applied.
  const h = await headers();
  // Eklavya is DronaIQ's own assistant: never shown on a school's website (tenant hosts carry x-dq-tenant-slug from the proxy)
  const onSchoolSite = Boolean(h.get("x-dq-tenant-slug"));
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} ${poppins.variable} ${manrope.variable} ${cormorant.variable} ${devanagari.variable} ${devanagariSans.variable} ${outfit.variable} ${jakarta.variable} ${space.variable} ${dmserif.variable} ${baloo.variable} ${montserrat.variable}`}>
      <body>{children}{onSchoolSite ? null : <EklavyaLauncher />}</body>
    </html>
  );
}
