"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { CaretRightIcon, PlusIcon } from "@phosphor-icons/react"

import { Button } from "@workspace/ui/components/button"
import {
  Collapsible,
  CollapsibleContent,
} from "@workspace/ui/components/collapsible"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@workspace/ui/components/sidebar"
import { cn } from "@workspace/ui/lib/utils"

import { NAV_GROUPS, type NavSection } from "@/lib/nav"

import { ThemeToggle } from "./theme-toggle"
import { WordmarkIcon } from "./wordmark"

// Each section gets its own hue so a glance at the rail says which area you're
// in. The icon sits in its own tile: neutral at rest, the section's accent as a
// soft tint on hover, that accent solid on the active route.
//
// Every class is written out in full. Tailwind scans source as plain text, so a
// class assembled from concatenated fragments is never generated — these must
// stay whole strings even where that means repetition.
const ACCENTS = {
  emerald: {
    active:
      "group-data-active/menu-button:bg-accent-emerald group-data-active/menu-button:group-hover/menu-button:bg-accent-emerald",
    hover:
      "group-hover/menu-button:bg-accent-emerald/15 group-hover/menu-button:text-accent-emerald",
  },
  cyan: {
    active:
      "group-data-active/menu-button:bg-accent-cyan group-data-active/menu-button:group-hover/menu-button:bg-accent-cyan",
    hover:
      "group-hover/menu-button:bg-accent-cyan/15 group-hover/menu-button:text-accent-cyan",
  },
  amber: {
    active:
      "group-data-active/menu-button:bg-accent-amber group-data-active/menu-button:group-hover/menu-button:bg-accent-amber",
    hover:
      "group-hover/menu-button:bg-accent-amber/15 group-hover/menu-button:text-accent-amber",
  },
  violet: {
    active:
      "group-data-active/menu-button:bg-accent-violet group-data-active/menu-button:group-hover/menu-button:bg-accent-violet",
    hover:
      "group-hover/menu-button:bg-accent-violet/15 group-hover/menu-button:text-accent-violet",
  },
} as const

// The active fill is dark enough in every accent that white is the readable
// glyph, and it must outrank the hover tint when both apply.
const ICON_TILE =
  "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-(--duration-tint) bg-sidebar-accent text-sidebar-foreground/70 group-data-active/menu-button:text-white group-data-active/menu-button:group-hover/menu-button:text-white"

// The button's padding collapses to 8px in the icon rail and would clip the
// 28px tile. pl-2 overrides the stock px-3: the row is rounded-xl, so a 12px
// left inset drops the tile where the corner is still curving and it reads as
// shoved off-centre. 8px sits it on the row's optical centre line.
const MENU_BUTTON =
  "h-11 pl-2 pr-3 transition-colors duration-(--duration-tint) group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:p-1! data-active:bg-sidebar-accent/60 hover:bg-sidebar-accent/60"

export function AppSidebar() {
  const pathname = usePathname()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const collapsed = state === "collapsed"

  // Which section's tree is open. One at a time, held here rather than per-row
  // so opening one closes the last — two expanded trees would compete for
  // attention in a rail this short.
  //
  // Seeded from the current route so the section you are in starts open.
  const [openHref, setOpenHref] = React.useState<string | null>(() => {
    const current = NAV_GROUPS.flatMap((group) => group.sections).find(
      (section) => section.items.length > 0 && pathname.startsWith(section.href)
    )
    return current?.href ?? null
  })

  // On mobile the rail is a Sheet over the page; tapping a link navigates but
  // leaves the Sheet sitting open over the destination. Close it so the new
  // page is visible at once. No-op on desktop.
  const closeOnNavigate = React.useCallback(() => {
    if (isMobile) setOpenMobile(false)
  }, [isMobile, setOpenMobile])

  // Sections match their subtree; sub-items match exactly, because a section's
  // landing route is often also its first sub-item (Board is /calls, same as
  // Calls itself) and prefix-matching would light up every sibling.
  const isActive = (href: string) => pathname.startsWith(href)
  const isSubActive = (href: string) => pathname === href

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center px-2 py-0 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <WordmarkIcon className="size-5 shrink-0" />
          {/* Collapsed rail keeps the mark and drops the wordmark. */}
          <span className="font-heading text-sm font-medium tracking-tight group-data-[collapsible=icon]:hidden">
            Sero
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="group-data-[collapsible=icon]:gap-0.5">
        <SidebarGroup className="group-data-[collapsible=icon]:py-0">
          <SidebarGroupContent>
            {/* Collapsed, this has to line up with the icon tiles below it:
                same 28px box on the same left edge. Those tiles sit at 12px —
                the SidebarGroup's own px-2 (8px) plus the menu row's pl-2
                (4px more, once the row collapses to p-1). Matching that means
                an ml-1 here, on top of the group padding this button already
                shares. Anything else lands the plus a few pixels off the
                column, which is exactly what reads as broken. */}
            <Button
              nativeButton={false}
              render={<Link href="/new" onClick={closeOnNavigate} />}
              className="w-full justify-start gap-2 group-data-[collapsible=icon]:ml-1! group-data-[collapsible=icon]:size-7! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-lg group-data-[collapsible=icon]:p-0!"
            >
              <PlusIcon data-icon="inline-start" />
              <span className="group-data-[collapsible=icon]:hidden">
                New request
              </span>
            </Button>
          </SidebarGroupContent>
        </SidebarGroup>

        {NAV_GROUPS.map((group, index) => (
          <SidebarGroup
            key={group.label ?? `group-${index}`}
            className="group-data-[collapsible=icon]:py-0"
          >
            {/* Group labels are dead weight in the icon rail — tooltips already
                name each item. */}
            {group.label ? (
              <SidebarGroupLabel className="group-data-[collapsible=icon]:hidden">
                {group.label}
              </SidebarGroupLabel>
            ) : null}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.sections.map((section) => (
                  <SectionItem
                    key={section.href}
                    section={section}
                    collapsed={collapsed}
                    isActive={isActive}
                    isSubActive={isSubActive}
                    onNavigate={closeOnNavigate}
                    openHref={openHref}
                    onOpenChange={setOpenHref}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="group-data-[collapsible=icon]:items-center">
        <ThemeToggle />
      </SidebarFooter>
    </Sidebar>
  )
}

function SectionItem({
  section,
  collapsed,
  isActive,
  isSubActive,
  onNavigate,
  openHref,
  onOpenChange,
}: {
  section: NavSection
  collapsed: boolean
  isActive: (href: string) => boolean
  isSubActive: (href: string) => boolean
  onNavigate: () => void
  /** Which section's tree is open, across the whole rail. */
  openHref: string | null
  onOpenChange: (href: string | null) => void
}) {
  const accent = ACCENTS[section.accent]
  const active = isActive(section.href)
  const hasItems = section.items.length > 0

  // There is no room to expand a sub-tree at icon width, so a collapsed rail
  // renders every section as a plain link to its landing route.
  const expandable = hasItems && !collapsed
  const open = openHref === section.href

  // The row navigates; the caret beside it opens the tree. Two targets rather
  // than one, so neither action can be triggered by accident.
  const toggle = () => onOpenChange(open ? null : section.href)

  const Icon = section.icon

  const tile = (
    <span className={cn(ICON_TILE, accent.hover, accent.active)}>
      <Icon className="size-4" weight={active ? "fill" : "regular"} />
    </span>
  )

  const label = <span className="truncate">{section.title}</span>

  // A key cap, not a bare digit: at the right edge of a nav row a lone number
  // reads as a count of something. The border is what says "press this".
  const shortcut = section.shortcut ? (
    <kbd className="flex size-4.5 items-center justify-center rounded border border-sidebar-border font-mono text-2xs text-sidebar-foreground/50 group-data-[collapsible=icon]:hidden">
      {section.shortcut}
    </kbd>
  ) : null

  // A tooltip only supplies the label the icon rail can't show; once expanded
  // the label is right there, so drop it rather than merely hide it.
  const tooltip = collapsed ? section.title : undefined

  if (!expandable) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={active}
          tooltip={tooltip}
          className={MENU_BUTTON}
          render={
            <Link href={section.href} onClick={onNavigate}>
              {tile}
              {label}
              {shortcut ? <span className="ml-auto">{shortcut}</span> : null}
            </Link>
          }
        />
      </SidebarMenuItem>
    )
  }

  return (
    // Fully controlled by hover — Base UI must not toggle it on its own, so
    // there is no trigger and the row stays a plain navigating link.
    <Collapsible open={open} onOpenChange={() => {}}>
      <SidebarMenuItem
        // Scopes the caret's group-data-[panel-open] to this row's own state.
        data-panel-open={open ? "" : undefined}
        className="group/collapsible"
      >
        <SidebarMenuButton
          isActive={active}
          tooltip={tooltip}
          // pr-1 makes room for the caret button, which carries its own inset.
          className={cn(MENU_BUTTON, "pr-1")}
          render={
            <Link href={section.href} onClick={onNavigate}>
              {tile}
              {label}
              <span className="ml-auto flex items-center gap-1">
                {shortcut}
                {/* A button, not a decoration: it is the control that opens the
                    tree, so it has to be reachable and announce its state.
                    Stops the click from also navigating the row it sits in. */}
                <button
                  type="button"
                  aria-label={`${open ? "Collapse" : "Expand"} ${section.title}`}
                  aria-expanded={open}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    toggle()
                  }}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/50 transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden"
                >
                  <CaretRightIcon
                    // Shares the panel's duration and curve, so the caret and
                    // the tree it points at settle on the same beat.
                    className="size-3 transition-transform duration-(--duration-panel) ease-(--ease-spatial) group-data-[panel-open]/collapsible:rotate-90"
                  />
                </button>
              </span>
            </Link>
          }
        />

        {/* `height: auto` is not animatable, which is why a naive transition
            does nothing here. Base UI measures the panel and exposes
            --collapsible-panel-height; data-starting-style and
            data-ending-style are the enter and exit frames to tween between.
            Height carries the unfold, a light fade rides along so rows arrive
            softly rather than snapping in at full contrast. */}
        <CollapsibleContent
          className={cn(
            "overflow-hidden",
            "h-[var(--collapsible-panel-height)] opacity-100",
            "transition-[height,opacity] duration-(--duration-panel) ease-(--ease-spatial)",
            "data-starting-style:h-0 data-starting-style:opacity-0",
            "data-ending-style:h-0 data-ending-style:opacity-0"
          )}
        >
          {/* The thread hangs under the parent's icon tile rather than at the
              stock mx-3.5, so it reads as descending *from* the section it
              belongs to. The tile is 28px inside an 8px inset, so its centre
              axis is 8 + 14 = 22px — that is where the connectors live.

              No border-l on the list: one border would run the full height and
              overshoot the last row. Each row draws its own segment instead, so
              the thread ends where the last child curves out of it. */}
          <SidebarMenuSub className="mx-0 gap-0.5 border-0 px-0 pt-1 pb-0 pl-[22px]">
            {section.items.map((item, index) => {
              const last = index === section.items.length - 1
              const SubIcon = item.icon

              return (
                // Row = [connector gutter][button]. The connector gets its own
                // column rather than being absolutely positioned over the row:
                // separate columns cannot collide with the active pill.
                <SidebarMenuSubItem
                  key={item.href}
                  className="flex items-stretch"
                >
                  <span aria-hidden className="relative w-3 shrink-0">
                    {/* Vertical run: spans the row plus the 2px gap below, so
                        consecutive segments butt together instead of leaving a
                        hairline break at every boundary. Omitted on the last
                        child — that is what terminates the thread. */}
                    {!last ? (
                      <span
                        className={cn(
                          "absolute -bottom-0.5 left-0 border-l border-sidebar-foreground/20",
                          // The first row reaches up through the list's pt-1 so
                          // the thread springs from the parent tile rather than
                          // starting 4px adrift of it.
                          index === 0 ? "-top-1" : "top-0"
                        )}
                      />
                    ) : null}
                    {/* The elbow: rounded corner ending at the row's midline so
                        it meets the label centre. The first row's is taller by
                        the pt-1 it has to climb through. */}
                    <span
                      className={cn(
                        "absolute left-0 w-3 rounded-bl-lg border-b border-l border-sidebar-foreground/20",
                        index === 0 ? "-top-1 h-5" : "top-0 h-4"
                      )}
                    />
                  </span>

                  <SidebarMenuSubButton
                    isActive={isSubActive(item.href)}
                    // ml-2 is clearance from the gutter, not from the line — the
                    // gutter already owns the connector's 12px, so the pill can
                    // never reach it.
                    className="ml-2 h-8 flex-1 gap-2 [&>svg]:text-sidebar-foreground/50 data-active:[&>svg]:text-sidebar-accent-foreground"
                    render={
                      <Link href={item.href} onClick={onNavigate}>
                        {SubIcon ? <SubIcon className="size-4" /> : null}
                        <span className="truncate">{item.title}</span>
                      </Link>
                    }
                  />
                </SidebarMenuSubItem>
              )
            })}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  )
}
