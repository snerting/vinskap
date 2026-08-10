import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#6e1738",
};

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : undefined;
  return {
    title: "Vinskapet – mindre vinsvinn, bedre oversikt",
    description: "Et privat, delt vinskap som hjelper husstanden å registrere flasker og drikke dem til riktig tid.",
    applicationName: "Vinskapet",
    appleWebApp: { capable: true, statusBarStyle: "default", title: "Vinskapet" },
    formatDetection: { telephone: false },
    icons: {
      icon: [
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    },
    openGraph: origin ? {
      title: "Vinskapet",
      description: "Riktig flaske, til riktig tid.",
      type: "website",
      locale: "nb_NO",
      url: origin,
      images: [{ url: `${origin}/og.png`, width: 1536, height: 1024, alt: "Vinskapet – din private vinsamling" }],
    } : undefined,
    twitter: origin ? { card: "summary_large_image", title: "Vinskapet", description: "Riktig flaske, til riktig tid.", images: [`${origin}/og.png`] } : undefined,
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="nb">
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
      </head>
      <body>{children}</body>
    </html>
  );
}
