"use client"

import Link from "next/link"
import { Button } from "@workspace/ui/components/button"
import { useTheme } from "next-themes"

import { ThemeToggle } from "@/components/layout/theme-toggle"
import { WordmarkIcon } from "@/components/layout/wordmark"
import { useHotkeys } from "@/hooks/use-hotkeys"

/** In-page anchors and the two app surfaces worth reaching from the landing
 * page. Kept to four: the pill is a floating element over the hero, and past
 * roughly this width it stops reading as a control and starts reading as a bar
 * that happens to have rounded ends. */
const SECTIONS = [
  { href: "#fees", label: "Hidden fees" },
  { href: "#vendors", label: "Vendors" },
  { href: "/live", label: "Live call" },
  { href: "/calls/transcripts", label: "Transcripts" },
] as const

/**
 * Floating pill nav. Sits over the hero rather than in a bar, so the gradient
 * runs edge to edge behind it. Its own translucent surface keeps the controls
 * legible without a full-width scrim.
 */
export function MarketingHeader() {
  const { resolvedTheme, setTheme } = useTheme()

  // The marketing page has no AppShell, so it registers its own binding.
  useHotkeys([
    {
      combo: "d",
      label: "Toggle dark mode",
      group: "View",
      onTrigger: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
    },
  ])

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-30 flex justify-center px-4 sm:top-4">
      {/* Every child is pinned to the same 36px height. Left to their own
          intrinsic sizes the wordmark ran 38px against 24px buttons, which read
          as a cramped bar with items floating inside it rather than a row. */}
      <nav className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-foreground/10 bg-background/70 p-2 shadow-lg shadow-foreground/5 ring-1 ring-background/40 ring-inset backdrop-blur-xl sm:gap-1.5 sm:p-2.5">
        <Link
          href="/"
          className="flex h-9 shrink-0 items-center gap-2 rounded-full pr-2 pl-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <WordmarkIcon className="size-4 shrink-0" />
          <span className="font-heading text-sm font-medium tracking-tight">
            Sero
          </span>
        </Link>

        <span
          aria-hidden="true"
          className="mx-0.5 hidden h-5 w-px shrink-0 bg-border min-[380px]:block"
        />

        {/* The section links are the first thing to go as the pill narrows:
            each one scrolls to something the page already shows on the way
            down, so losing them on a phone costs nothing but reach. */}
        <div className="hidden items-center gap-0.5 lg:flex">
          {SECTIONS.map((section) => (
            <Button
              key={section.href}
              variant="ghost"
              nativeButton={false}
              className="h-9 shrink-0 rounded-full px-3 text-sm font-normal text-muted-foreground hover:text-foreground"
              render={<Link href={section.href} />}
            >
              {section.label}
            </Button>
          ))}
        </div>

        <span
          aria-hidden="true"
          className="mx-0.5 hidden h-5 w-px shrink-0 bg-border lg:block"
        />

        <ThemeToggle className="size-9 shrink-0 rounded-full" />

        {/* Below ~380px the pill cannot hold both links; the primary CTA wins
            and "Open app" is still reachable from the hero buttons. */}
        <Button
          variant="ghost"
          nativeButton={false}
          className="hidden h-9 shrink-0 rounded-full px-3.5 text-sm min-[380px]:inline-flex"
          render={<Link href="/calls" />}
        >
          Open app
        </Button>

        <Button
          nativeButton={false}
          className="h-9 shrink-0 rounded-full px-4 text-sm"
          render={<Link href="/new" />}
        >
          Get quotes
        </Button>
      </nav>
    </header>
  )
}
