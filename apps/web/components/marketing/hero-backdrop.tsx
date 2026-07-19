"use client"

import { useThemeColors } from "@/hooks/use-theme-colors"

import { Grainient } from "./grainient"

/**
 * Hero atmosphere. Colors come from the --grainient-* design tokens rather than
 * literals, so the field follows the theme and there is one place to restyle it.
 *
 * The gradient is masked down hard and veiled by a background scrim: it should
 * read as depth behind the content, never as a competing surface.
 */
export function HeroBackdrop() {
  const colors = useThemeColors([
    "--grainient-1",
    "--grainient-2",
    "--grainient-3",
  ])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      {colors ? (
        // Full-bleed field, faded out at the edges so the section still blends
        // into the page above and below.
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,black_60%,transparent)]">
          <Grainient
            color1={colors[0]}
            color2={colors[1]}
            color3={colors[2]}
            timeSpeed={0.25}
            colorBalance={0}
            warpStrength={1}
            warpFrequency={5}
            warpSpeed={2}
            warpAmplitude={50}
            blendAngle={0}
            blendSoftness={0.05}
            rotationAmount={500}
            noiseScale={2}
            grainAmount={0.1}
            grainScale={2}
            grainAnimated={false}
            contrast={1.5}
            gamma={1}
            saturation={1}
            centerX={0}
            centerY={0}
            zoom={0.9}
          />
        </div>
      ) : null}

      {/* Veil: muted-foreground is tuned for the neutral page background, so a
          saturated field underneath it destroys body-copy contrast. Light mode
          needs the heavier veil — its text is dark on an already-bright field. */}
      <div className="absolute inset-0 bg-background/70 dark:bg-background/55" />
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background to-transparent" />
    </div>
  )
}
