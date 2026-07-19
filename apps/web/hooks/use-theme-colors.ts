"use client"

import * as React from "react"
import { useTheme } from "next-themes"

/** Converts any CSS color the browser understands into `#rrggbb`, which is what
 * WebGL uniforms need. Uses the canvas to normalize oklch(), hsl(), etc. */
function toHex(cssColor: string): string {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 1
  const context = canvas.getContext("2d")

  if (!context) {
    return "#000000"
  }

  context.fillStyle = "#000000"
  context.fillStyle = cssColor
  context.fillRect(0, 0, 1, 1)

  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  const hex = (value = 0) => value.toString(16).padStart(2, "0")

  return `#${hex(r)}${hex(g)}${hex(b)}`
}

/**
 * Reads design tokens off the document and returns them as hex, re-resolving
 * when the theme changes. Lets WebGL and canvas code use the same CSS variables
 * as the rest of the app instead of duplicating brand color in JS.
 */
export function useThemeColors(variables: string[]): string[] | null {
  const { resolvedTheme } = useTheme()
  const [colors, setColors] = React.useState<string[] | null>(null)

  // The token list is usually an inline literal; join it so the effect compares
  // by value rather than by array identity.
  const key = variables.join(",")

  React.useEffect(() => {
    const styles = getComputedStyle(document.documentElement)

    // Resolving tokens means reading computed style off a mounted document and
    // painting to a canvas, neither of which exists during render — so this is
    // one of the cases where syncing external state in an effect is correct.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setColors(
      key.split(",").map((name) => toHex(styles.getPropertyValue(name).trim()))
    )
  }, [key, resolvedTheme])

  return colors
}
