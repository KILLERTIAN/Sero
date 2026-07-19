"use client"

import * as React from "react"
import { PhoneCallIcon, TrendUpIcon, HandshakeIcon } from "@phosphor-icons/react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Button } from "@workspace/ui/components/button"

const STORAGE_KEY = "sero:live-intro-seen"

/**
 * One-time explainer for what /live actually is: not a demo of Sero calling a
 * vendor, but the reverse — the visitor plays the vendor, Sero plays the
 * mover trying to talk the price down, same as every other call it runs. A
 * dialog with no context otherwise, first-time visitors would just start
 * talking and have no idea what role they're supposed to play.
 *
 * Shown once per browser, not once per call: dismissing it should stick, so
 * it does not compete with the actual practice call it explains.
 */
export function IntroDialog() {
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "1") return
    setOpen(true)
  }, [])

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, "1")
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && dismiss()}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogHeader>
          <div className="mb-1 flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
            <PhoneCallIcon className="size-4.5" weight="fill" />
          </div>
          <DialogTitle>You&rsquo;re the moving company</DialogTitle>
          <DialogDescription>
            Pick up and Sero calls you the way it calls real vendors. It&rsquo;s
            negotiating on behalf of someone moving house, and it&rsquo;s trying
            to talk your price down.
          </DialogDescription>
        </DialogHeader>

        <ul className="flex flex-col gap-3 text-xs/relaxed text-muted-foreground">
          <li className="flex items-start gap-2.5">
            <TrendUpIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>
              Play a mover: quote high, itemise fees, hold your price. Push
              back, Sero will push back too.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <HandshakeIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>
              Talk or type. Say a real number when you land on one, and the
              call ends with a quote extracted from what was actually said.
            </span>
          </li>
        </ul>

        <DialogFooter>
          <Button onClick={dismiss} className="w-full">
            Start the call
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
