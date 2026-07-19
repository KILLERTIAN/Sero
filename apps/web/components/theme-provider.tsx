"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"

/**
 * The dark mode hotkey lives in the app's shortcut registry (useHotkeys) rather
 * than here, so every binding is declared in one place and shows up in the
 * shortcuts sheet. Binding it here too would fire the toggle twice.
 */
function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    // Dark by default, and enableSystem is off rather than merely unset: with
    // system detection on, a light-mode OS overrides the default on first
    // paint, so the app would still open light for most visitors. A stored
    // choice from the toggle still wins over both.
    <NextThemesProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
      {...props}
    >
      {children}
    </NextThemesProvider>
  )
}

export { ThemeProvider }
