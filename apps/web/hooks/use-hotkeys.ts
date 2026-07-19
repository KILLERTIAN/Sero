"use client"

import * as React from "react"

export type Hotkey = {
  /** Lowercase key, or a "mod+k" style combo. "mod" is ⌘ on Mac, Ctrl elsewhere. */
  combo: string
  label: string
  /** Groups the binding in the shortcuts sheet. */
  group: string
  onTrigger: () => void
  /** Set for bindings that must fire while an input has focus, like mod+enter. */
  allowInInput?: boolean
  /**
   * The key is bound by another component and only listed here so it appears in
   * the shortcuts sheet. Binding it in both places fires the action twice —
   * which, for a toggle, means nothing happens at all.
   */
  handledElsewhere?: boolean
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  )
}

function matches(event: KeyboardEvent, combo: string) {
  const parts = combo.toLowerCase().split("+")
  const key = parts[parts.length - 1] ?? ""
  const needsMod = parts.includes("mod")
  const needsShift = parts.includes("shift")
  const hasMod = event.metaKey || event.ctrlKey

  if (needsMod !== hasMod) {
    return false
  }

  if (needsShift !== event.shiftKey) {
    return false
  }

  return event.key.toLowerCase() === key
}

/**
 * Registers keyboard shortcuts for as long as the component is mounted.
 * Bindings are held in a ref so callers can pass inline handlers without
 * re-binding the listener on every render.
 */
export function useHotkeys(hotkeys: Hotkey[]) {
  const ref = React.useRef(hotkeys)

  React.useEffect(() => {
    ref.current = hotkeys
  })

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) {
        return
      }

      const typing = isTypingTarget(event.target)

      // Single-key bindings are unreachable while a field holds focus, so
      // Escape releases it and hands the keyboard back to the app.
      if (typing && event.key === "Escape") {
        ;(event.target as HTMLElement).blur()
        return
      }

      for (const hotkey of ref.current) {
        if (hotkey.handledElsewhere) {
          continue
        }

        if (typing && !hotkey.allowInInput) {
          continue
        }

        if (matches(event, hotkey.combo)) {
          event.preventDefault()
          hotkey.onTrigger()
          return
        }
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}

/** Renders "mod" as the platform's actual modifier symbol. */
export function formatCombo(combo: string) {
  const isMac =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

  return combo
    .split("+")
    .map((part) => {
      if (part === "mod") return isMac ? "⌘" : "Ctrl"
      if (part === "shift") return "⇧"
      if (part === "enter") return "↵"
      return part.toUpperCase()
    })
    .join(isMac ? "" : "+")
}
