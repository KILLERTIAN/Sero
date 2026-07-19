import type { Metadata, Viewport } from "next"
import { Geist_Mono, IBM_Plex_Sans, Space_Grotesk } from "next/font/google"

import "@workspace/ui/globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@workspace/ui/lib/utils"

const spaceGroteskHeading = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-heading",
})

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
})

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = {
  title: {
    default: "Sero — negotiated moving quotes",
    template: "%s · Sero",
  },
  description:
    "Sero calls moving companies, negotiates on your behalf, and returns ranked quotes with the hidden fees exposed.",
  applicationName: "Sero",
  appleWebApp: {
    capable: true,
    title: "Sero",
    // Lets the transcript scroll under the status bar in standalone mode.
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
}

export const viewport: Viewport = {
  // Browser chrome is painted before any stylesheet loads, so these cannot read
  // the CSS tokens. They mirror --background in each scheme; keep them in sync.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfaf9" },
    { media: "(prefers-color-scheme: dark)", color: "#27251f" },
  ],
  // Installed PWAs should not zoom the chrome out from under the tab bar.
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        // Matches the provider's default so the server-rendered markup is
        // already dark. Without it the first paint is light and next-themes
        // corrects it after hydration, which reads as a flash.
        "dark",
        "antialiased",
        fontMono.variable,
        "font-sans",
        ibmPlexSans.variable,
        spaceGroteskHeading.variable
      )}
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
