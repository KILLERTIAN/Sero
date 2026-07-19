"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CheckIcon, SpinnerIcon } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { formatCombo, useHotkeys } from "@/hooks/use-hotkeys"
import { Kbd } from "@/components/layout/shortcuts-sheet"
import { api } from "@/lib/api"
import type { Vendor } from "@/lib/types"

const EXAMPLE =
  "Moving a 2 bedroom from Austin to Denver on August 15th. Third floor walkup, about 40 boxes, a sofa and two beds. Trying to stay under $3,200."

type IntakeFormProps = {
  vendors: Vendor[]
}

export function IntakeForm({ vendors }: IntakeFormProps) {
  const router = useRouter()
  const [description, setDescription] = React.useState("")
  const [budget, setBudget] = React.useState("")
  const [selected, setSelected] = React.useState<string[]>(
    vendors.map((vendor) => vendor.id)
  )
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const canSubmit = description.trim().length > 0 && selected.length > 0

  const submit = React.useCallback(async () => {
    if (!canSubmit || isSubmitting) {
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      // The description is parsed server side into origin, destination, date
      // and the rest. Posting it as free text to POST /jobs was rejected with
      // a 422 on every field that route requires.
      const { job } = await api.intakeJob(
        description,
        budget.trim() ? Number(budget) : null
      )

      await api.createCallsStrict(job.id, selected)

      // Start the negotiations here rather than leaving them queued: the
      // button says "Call N vendors", so arriving at a board where nothing is
      // happening would be a broken promise. Failing to start is not fatal
      // though — the calls exist and the board offers to run them — so this
      // does not block the redirect.
      try {
        await api.runCalls(job.id)
      } catch {
        // Board shows a "Run queued" control for exactly this case.
      }

      router.push("/calls")
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Something went wrong starting the calls."
      )
      // Only reset here: on the success path the redirect is already running,
      // and clearing it would flash the idle button underneath the navigation.
      setIsSubmitting(false)
    }
  }, [canSubmit, isSubmitting, description, budget, selected, router])

  useHotkeys([
    {
      combo: "mod+enter",
      label: "Start the calls",
      group: "Form",
      onTrigger: submit,
      allowInInput: true,
    },
  ])

  function toggleVendor(id: string) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-6 sm:px-8"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="description">The move</Label>
        <Textarea
          id="description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={EXAMPLE}
          rows={5}
          className="min-h-28"
          autoFocus
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[0.625rem] text-muted-foreground">
            Origin, destination, date, and rough size are what matter most.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setDescription(EXAMPLE)}
          >
            Use example
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="budget">Target budget</Label>
        <Input
          id="budget"
          type="number"
          inputMode="numeric"
          value={budget}
          onChange={(event) => setBudget(event.target.value)}
          placeholder="3200"
          className="max-w-40"
        />
        <p className="text-[0.625rem] text-muted-foreground">
          Optional. Sero negotiates toward this number but won&apos;t reveal it.
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs/relaxed font-medium">
          Who to call
          <span className="ml-2 font-mono text-[0.625rem] font-normal text-muted-foreground">
            {selected.length} of {vendors.length}
          </span>
        </legend>

        <ul className="grid gap-2 sm:grid-cols-2">
          {vendors.map((vendor) => {
            const isSelected = selected.includes(vendor.id)

            return (
              <li key={vendor.id}>
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 rounded-lg p-3 ring-1 transition-colors",
                    isSelected
                      ? "bg-card ring-foreground/20"
                      : "bg-card/40 ring-foreground/10 hover:ring-foreground/20"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleVendor(vendor.id)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border"
                    )}
                  >
                    {isSelected ? <CheckIcon className="size-2.5" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs/relaxed font-medium">
                      {vendor.name}
                    </span>
                    <span className="block font-mono text-[0.5625rem] text-muted-foreground">
                      {vendor.phone}
                    </span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>

      {/* The parse can fail on something the user can fix — no origin, no
          destination — so the message is shown rather than logged. */}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs/relaxed text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
        <Button type="submit" size="lg" disabled={!canSubmit || isSubmitting}>
          {isSubmitting ? (
            <>
              <SpinnerIcon
                data-icon="inline-start"
                className="animate-spin motion-reduce:animate-none"
              />
              Starting calls
            </>
          ) : (
            `Call ${selected.length} ${selected.length === 1 ? "vendor" : "vendors"}`
          )}
        </Button>
        <span className="font-mono text-[0.625rem] text-muted-foreground">
          <Kbd>{formatCombo("mod+enter")}</Kbd> to start
        </span>
      </div>
    </form>
  )
}
