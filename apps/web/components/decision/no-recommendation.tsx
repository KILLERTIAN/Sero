import Link from "next/link"
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@workspace/ui/components/button"

/**
 * Shown when a job has no ranking yet.
 *
 * An ordinary state rather than an error: the ranking is written when a run
 * finishes, so a job that is mid-call or was never run simply does not have
 * one. Says which of those it is, because "run the calls" and "wait" are
 * different instructions.
 */
export function NoRecommendation({ callsRun }: { callsRun: boolean }) {
  return (
    <div className="px-5 py-16 text-center sm:px-8">
      <p className="mx-auto max-w-sm text-sm/relaxed text-muted-foreground text-pretty">
        {callsRun
          ? "The calls are still going. The ranking is written once every vendor has been spoken to."
          : "No vendor has been called on this move yet, so there is nothing to rank."}
      </p>

      <Button
        variant="outline"
        className="mt-6"
        nativeButton={false}
        render={<Link href="/calls" />}
      >
        {callsRun ? "Watch the calls" : "Start the calls"}
        <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </div>
  )
}
