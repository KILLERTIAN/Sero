import { formatMoveDate, formatPrice } from "@/lib/format"
import type { Job } from "@/lib/types"

/** What Sero is telling every vendor on the call. Sits under the roster so the
 * board's spare space carries the job's terms rather than nothing. */
export function JobBrief({ job }: { job: Job }) {
  const activeFlags = Object.entries(job.flags)
    .filter(([, value]) => value)
    .map(([key]) => key.replace(/_/g, " "))

  return (
    <section className="rounded-lg bg-card p-4 ring-1 ring-foreground/10">
      <h2 className="mb-3 font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
        What Sero is quoting
      </h2>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Field label="Route" value={`${job.origin} → ${job.destination}`} />
        <Field label="Date" value={formatMoveDate(job.move_date)} />
        <Field label="Home size" value={job.home_size.toUpperCase()} />
        <Field
          label="Target"
          value={job.budget_target ? formatPrice(job.budget_target) : "None set"}
        />
      </dl>

      {job.inventory.length ? (
        <div className="mt-4 border-t border-border pt-3">
          <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
            Inventory
          </span>
          <ul className="flex flex-wrap gap-1.5">
            {job.inventory.map((item) => (
              <li
                key={item.label}
                className="rounded-full bg-muted px-2 py-0.5 text-[0.625rem]"
              >
                {item.label}
                {item.count > 1 ? (
                  <span className="ml-1 font-mono text-muted-foreground tabular-nums">
                    ×{item.count}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {activeFlags.length || job.constraints.length ? (
        <div className="mt-3 border-t border-border pt-3">
          <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
            Conditions Sero discloses upfront
          </span>
          <ul className="flex flex-col gap-1">
            {[...activeFlags, ...job.constraints].map((entry) => (
              <li
                key={entry}
                className="flex items-start gap-2 text-[0.625rem] text-muted-foreground"
              >
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/40" />
                <span className="first-letter:uppercase">{entry}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xs/relaxed text-pretty">{value}</dd>
    </div>
  )
}
