"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { formatCombo, type Hotkey } from "@/hooks/use-hotkeys"

type ShortcutsSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hotkeys: Hotkey[]
}

/** Groups the live binding registry, so this list can never drift from what the
 * app actually responds to. */
export function ShortcutsSheet({
  open,
  onOpenChange,
  hotkeys,
}: ShortcutsSheetProps) {
  const groups = React.useMemo(() => {
    const map = new Map<string, Hotkey[]>()

    for (const hotkey of hotkeys) {
      const existing = map.get(hotkey.group) ?? []
      map.set(hotkey.group, [...existing, hotkey])
    }

    return [...map.entries()]
  }, [hotkeys])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Press <Kbd>?</Kbd> anywhere to open this list. While typing in a
            field, press <Kbd>Esc</Kbd> first to free the keyboard.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          {groups.map(([group, items]) => (
            <div key={group}>
              <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
                {group}
              </span>
              <ul className="flex flex-col gap-1.5">
                {items.map((hotkey) => (
                  <li
                    key={hotkey.combo}
                    className="flex items-center justify-between gap-4"
                  >
                    <span className="text-xs/relaxed">{hotkey.label}</span>
                    <Kbd>{formatCombo(hotkey.combo)}</Kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-[0.625rem] text-muted-foreground">
      {children}
    </kbd>
  )
}
