"use client"

import * as React from "react"

/**
 * Whether the viewer has asked for reduced motion. Subscribes to the media
 * query so a mid-session preference change takes effect immediately.
 *
 * `useSyncExternalStore` rather than an effect: the server has no media query,
 * and returning `true` there means markup is generated in the still, final
 * state — so a reduced-motion viewer never sees a frame of animation before
 * hydration catches up.
 */
export function useReducedMotion() {
  return React.useSyncExternalStore(subscribe, getSnapshot, () => true)
}

const QUERY = "(prefers-reduced-motion: reduce)"

function subscribe(onChange: () => void) {
  const query = window.matchMedia(QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

function getSnapshot() {
  return window.matchMedia(QUERY).matches
}
