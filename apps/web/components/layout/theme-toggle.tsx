"use client"

import * as React from "react"
import { MoonIcon, SunIcon } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { useTheme } from "next-themes"

const emptySubscribe = () => () => {}

/** True only after hydration. The resolved theme is unknown while rendering on
 * the server, so the icon cannot be chosen until the client takes over. */
function useIsHydrated() {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  const isHydrated = useIsHydrated()

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={className}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label="Toggle dark mode"
    >
      {/* The placeholder holds the button's size so the header does not shift. */}
      {isHydrated ? (
        resolvedTheme === "dark" ? (
          <SunIcon />
        ) : (
          <MoonIcon />
        )
      ) : (
        <span className="size-3.5" />
      )}
    </Button>
  )
}
