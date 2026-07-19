"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"

import {
  SidebarInset,
  SidebarProvider,
} from "@workspace/ui/components/sidebar"

import { useHotkeys, type Hotkey } from "@/hooks/use-hotkeys"
import { NAV_SECTIONS } from "@/lib/nav"

import { AppHeader } from "./app-header"
import { AppSidebar } from "./app-sidebar"
import { ShortcutsSheet } from "./shortcuts-sheet"

/**
 * App chrome. A collapsible rail on desktop, a sheet on mobile, with the
 * console bar carrying the breadcrumb trail.
 */
export function AppShell({
  children,
  /** The rail's persisted state, read from the cookie on the server so the
   * first paint matches what the user left behind. */
  defaultOpen = true,
}: {
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <ShellChrome>{children}</ShellChrome>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** The header, hotkey registry and shortcuts sheet. Kept inside the provider so
 * the header's trigger can reach the sidebar context. */
function ShellChrome({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false)

  const hotkeys = React.useMemo<Hotkey[]>(
    () => [
      // Navigation bindings come from the nav config, so a section declares its
      // key once and the rail, the sheet and the binding all agree.
      ...NAV_SECTIONS.filter((section) => section.shortcut).map((section) => ({
        combo: section.shortcut as string,
        label: `Go to ${section.title}`,
        group: "Navigation",
        onTrigger: () => router.push(section.href),
      })),
      {
        combo: "n",
        label: "Start a new quote request",
        group: "Actions",
        onTrigger: () => router.push("/new"),
      },
      // SidebarProvider binds mod+b itself and calls preventDefault, so this
      // entry documents the key without claiming it — binding it in both places
      // fires the toggle twice, which for a toggle means nothing happens.
      {
        combo: "mod+b",
        label: "Toggle the sidebar",
        group: "View",
        handledElsewhere: true,
        onTrigger: () => undefined,
      },
      {
        combo: "d",
        label: "Toggle dark mode",
        group: "View",
        onTrigger: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
      {
        combo: "?",
        label: "Show keyboard shortcuts",
        group: "View",
        onTrigger: () => setShortcutsOpen((open) => !open),
      },
    ],
    [router, resolvedTheme, setTheme]
  )

  useHotkeys(hotkeys)

  return (
    <>
      <AppHeader onShowShortcuts={() => setShortcutsOpen(true)} />

      <main className="min-w-0 flex-1">{children}</main>

      <ShortcutsSheet
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        hotkeys={hotkeys}
      />
    </>
  )
}
