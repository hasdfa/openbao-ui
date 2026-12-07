import type { Metadata } from "next";
import { DM_Mono, DM_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { headers } from "next/headers";
import { hardenedTransport, integrationOrigin } from "@/lib/transport";

// Inline script (run before paint) that applies the saved theme — treats a
// missing or "system" preference as the OS preference — to avoid a flash.
const themeInitScript = `(function(){try{var t=localStorage.getItem('theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.dataset.mode=d?'dark':'light';}catch(e){}})();`;

// OpenBao brand typography: DM Sans for text, DM Mono for code/paths.
const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dm-mono",
});

export const metadata: Metadata = {
  title: "OpenBao UI",
  description: "A modern, simple UI for OpenBao",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const hardened = hardenedTransport();
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${dmSans.variable} ${dmMono.variable}`}
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh antialiased">
        <Providers transport={{ hardened, apiOrigin: hardened ? integrationOrigin() : null }}>{children}</Providers>
      </body>
    </html>
  );
}
