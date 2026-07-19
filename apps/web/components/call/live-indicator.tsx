"use client"

import { cn } from "@workspace/ui/lib/utils"

import type { CallStatus } from "@/lib/types"

const STATUS_COPY: Record<CallStatus, string> = {
  pending: "Queued",
  in_progress: "Live",
  completed: "Done",
  failed: "Failed",
}

/**
 * Primary (lime) is reserved across the whole app for "a call is happening
 * right now". Nothing else uses it, so it reads as a signal rather than a brand
 * color splashed on buttons.
 */
export function LiveIndicator({
  status,
  className,
}: {
  status: CallStatus
  className?: string
}) {
  const isLive = status === "in_progress"

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-mono text-[0.625rem] tracking-wide uppercase",
        isLive && "text-primary",
        status === "completed" && "text-muted-foreground",
        status === "failed" && "text-destructive",
        status === "pending" && "text-muted-foreground/60",
        className
      )}
    >
      <span className="relative flex size-1.5">
        {isLive ? (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75 motion-reduce:hidden" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex size-1.5 rounded-full",
            isLive && "bg-primary",
            status === "completed" && "bg-muted-foreground/50",
            status === "failed" && "bg-destructive",
            status === "pending" && "bg-muted-foreground/30"
          )}
        />
      </span>
      {STATUS_COPY[status]}
    </span>
  )
}
