import {
  BroadcastIcon,
  ClockCounterClockwiseIcon,
  ListChecksIcon,
  MicrophoneIcon,
  PhoneCallIcon,
  ReceiptIcon,
  ScalesIcon,
  SquaresFourIcon,
  TableIcon,
  TrophyIcon,
} from "@phosphor-icons/react/dist/ssr"
import type { Icon } from "@phosphor-icons/react"

export type NavSubItem = {
  title: string
  href: string
  icon?: Icon
  /** One-line blurb for the section overview. Single source of truth for what
   * the sub-route is for. */
  description?: string
}

export type AccentKey = "emerald" | "cyan" | "amber" | "violet"

export type NavSection = {
  title: string
  icon: Icon
  accent: AccentKey
  /** The section's landing route, and what the collapsed rail links to. */
  href: string
  /** Single-key shortcut, mirrored into the shortcuts sheet. */
  shortcut?: string
  description?: string
  /** Sub-routes, rendered as a hover-expanding tree. Empty means a flat link. */
  items: NavSubItem[]
}

export type NavGroup = {
  /** Omitted for the ungrouped items that bookend the rail. */
  label?: string
  sections: NavSection[]
}

/**
 * The app's information architecture, mirroring how a job actually moves: Sero
 * calls the vendors, the calls become quotes, the quotes become one decision.
 * Live sits apart — it is a harness for tuning the negotiator, not a step in
 * the job.
 *
 * Sub-items exist only where a section genuinely has more than one view. A
 * one-item tree is chrome pretending to be navigation.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "This job",
    sections: [
      {
        title: "Calls",
        icon: PhoneCallIcon,
        accent: "emerald",
        href: "/calls",
        shortcut: "1",
        description: "Every vendor Sero is working, and where each call stands.",
        items: [
          {
            title: "Board",
            href: "/calls",
            icon: SquaresFourIcon,
            description: "All six calls at once, live.",
          },
          {
            title: "Transcripts",
            href: "/calls/transcripts",
            icon: ClockCounterClockwiseIcon,
            description: "Read back any call, turn by turn.",
          },
        ],
      },
      {
        title: "Quotes",
        icon: TableIcon,
        accent: "cyan",
        href: "/quotes",
        shortcut: "2",
        description: "What each mover actually costs once the fees are named.",
        items: [
          {
            title: "Comparison",
            href: "/quotes",
            icon: ScalesIcon,
            description: "Side by side, on settled prices.",
          },
          {
            title: "Hidden fees",
            href: "/quotes/fees",
            icon: ReceiptIcon,
            description: "Every charge disclosed only on probe.",
          },
        ],
      },
      {
        title: "Decision",
        icon: TrophyIcon,
        accent: "amber",
        href: "/decision",
        shortcut: "3",
        description: "The ranked recommendation, with the reasoning shown.",
        items: [
          {
            title: "Recommendation",
            href: "/decision",
            icon: TrophyIcon,
            description: "Who to book, and why.",
          },
          {
            title: "Evidence",
            href: "/decision/evidence",
            icon: ListChecksIcon,
            description: "The transcript lines behind each claim.",
          },
        ],
      },
    ],
  },

  {
    sections: [
      {
        title: "Live",
        icon: MicrophoneIcon,
        accent: "violet",
        href: "/live",
        shortcut: "4",
        description: "Play the mover and let the negotiator work you down.",
        items: [],
      },
    ],
  },
]

/** Flat list of every section, for shortcuts and lookups. */
export const NAV_SECTIONS: NavSection[] = NAV_GROUPS.flatMap((g) => g.sections)

/** Flat list of every routable destination, section and sub-item alike. */
export const NAV_ROUTES = NAV_SECTIONS.flatMap((section) => [
  { title: section.title, href: section.href },
  ...section.items.map((item) => ({ title: item.title, href: item.href })),
])

export { BroadcastIcon }
