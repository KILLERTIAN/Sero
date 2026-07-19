import { cookies } from "next/headers"

import { AppShell } from "@/components/layout/app-shell"

/** Set by SidebarProvider whenever the rail is toggled. */
const SIDEBAR_COOKIE = "sidebar_state"

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Read the rail's persisted state on the server so the first paint is already
  // correct. Resolving this on the client instead would render an expanded rail
  // and snap it shut after hydration — the collapse would be visible every load.
  const store = await cookies()
  const defaultOpen = store.get(SIDEBAR_COOKIE)?.value !== "false"

  return <AppShell defaultOpen={defaultOpen}>{children}</AppShell>
}
