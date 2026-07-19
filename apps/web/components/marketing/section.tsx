import { cn } from "@workspace/ui/lib/utils"

/**
 * One rhythm for every marketing section: same max width, same gutters, same
 * vertical spacing. Sections differ only by whether they sit on the page or on
 * a raised surface — nothing else varies between them.
 */
export function Section({
  children,
  raised = false,
  className,
}: {
  children: React.ReactNode
  /** Alternating band, used to separate adjacent sections. */
  raised?: boolean
  className?: string
}) {
  return (
    <section
      className={cn(raised && "border-y border-border bg-card/40", className)}
    >
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
        {children}
      </div>
    </section>
  )
}

/** Small mono label above a section heading. */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="mb-4 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
      {children}
    </span>
  )
}

/** Section-level heading. One size across the page so no section shouts. */
export function SectionTitle({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <h2
      className={cn(
        "font-heading text-2xl leading-tight font-medium tracking-tight text-balance sm:text-3xl",
        className
      )}
    >
      {children}
    </h2>
  )
}
