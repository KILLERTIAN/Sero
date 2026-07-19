/** Formatting helpers. Prices are always whole dollars in this product —
 * movers quote round numbers and cents would add false precision. */

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
})

export function formatPrice(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return "—"
  }

  return currency.format(value)
}

/** Signed, for savings deltas where direction carries the meaning. */
export function formatDelta(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "−" : ""
  return `${sign}${currency.format(Math.abs(value))}`
}

export function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, "0")}`
}

export function formatMoveDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`)

  if (Number.isNaN(parsed.getTime())) {
    return value
  }

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function formatPercent(value: number) {
  return `${Math.round(value * 100)}%`
}
