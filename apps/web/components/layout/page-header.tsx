import { cn } from "@workspace/ui/lib/utils"

type PageHeaderProps = {
  eyebrow?: string
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-4 border-b border-border px-5 py-5 sm:px-8",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow ? (
          <span className="mb-1.5 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
            {eyebrow}
          </span>
        ) : null}
        <h1 className="font-heading text-lg font-medium tracking-tight">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-prose text-xs/relaxed text-muted-foreground text-pretty">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
