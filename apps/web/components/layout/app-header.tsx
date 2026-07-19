"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { KeyboardIcon } from "@phosphor-icons/react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@workspace/ui/components/breadcrumb"
import { Button } from "@workspace/ui/components/button"
import { SidebarTrigger } from "@workspace/ui/components/sidebar"

import { NAV_SECTIONS } from "@/lib/nav"

/**
 * Console bar. The breadcrumb is the wayfinding — page titles live in the page
 * body, so the header stays one line at every width.
 */
export function AppHeader({
  onShowShortcuts,
  /** Trailing crumb for a record's own page (a vendor, a call) — something that
   * isn't a nav route and so can't be inferred from lib/nav.ts. */
  leaf,
}: {
  onShowShortcuts?: () => void
  leaf?: string
}) {
  const pathname = usePathname()
  const trail = useTrail(pathname, leaf)

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-md">
      <SidebarTrigger className="shrink-0" />

      {/* min-w-0 lets the trail truncate instead of shoving the controls off
          the bar at narrow widths. */}
      <Breadcrumb className="min-w-0">
        <BreadcrumbList>
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1

            return (
              <React.Fragment key={`${crumb.href ?? crumb.title}-${index}`}>
                {index > 0 ? <BreadcrumbSeparator /> : null}
                <BreadcrumbItem className="min-w-0">
                  {last || !crumb.href ? (
                    <BreadcrumbPage className="truncate">
                      {crumb.title}
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink
                      render={<Link href={crumb.href} />}
                      className="truncate"
                    >
                      {crumb.title}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </React.Fragment>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onShowShortcuts}
          aria-label="Keyboard shortcuts"
        >
          <KeyboardIcon />
        </Button>
      </div>
    </header>
  )
}

type Crumb = { title: string; href?: string }

/**
 * Derives the trail from the nav config, so a route named once in lib/nav.ts
 * gets its breadcrumb for free.
 *
 * A sub-item sharing the section's own href (Board is /calls, same as Calls)
 * would produce "Calls › Board" pointing at one page twice, so the section
 * crumb is dropped when the leaf route is the section route.
 */
function useTrail(pathname: string, leaf?: string): Crumb[] {
  return React.useMemo(() => {
    const section = NAV_SECTIONS.find((candidate) =>
      pathname.startsWith(candidate.href)
    )

    if (!section) {
      return [{ title: "Sero" }]
    }

    const crumbs: Crumb[] = [{ title: section.title, href: section.href }]
    const item = section.items.find((candidate) => candidate.href === pathname)

    if (item && item.href !== section.href) {
      crumbs.push({ title: item.title, href: item.href })
    }

    if (leaf) {
      crumbs.push({ title: leaf })
    }

    return crumbs
  }, [pathname, leaf])
}
