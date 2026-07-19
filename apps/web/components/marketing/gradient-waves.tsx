"use client"

import * as React from "react"
import { cn } from "@workspace/ui/lib/utils"

export function GradientWaves({ children, className }: { children?: React.ReactNode, className?: string }) {
  return (
    <div className={cn("relative overflow-hidden w-full", className)}>
      <div className="absolute inset-0 z-0">
        <svg
          className="absolute w-full h-[120%] -top-[10%] opacity-20 dark:opacity-30 mix-blend-screen"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          viewBox="0 0 1000 1000"
        >
          <defs>
            <linearGradient id="wave-gradient-1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--grainient-1)" />
              <stop offset="50%" stopColor="var(--grainient-2)" />
              <stop offset="100%" stopColor="var(--grainient-3)" />
            </linearGradient>
            <linearGradient id="wave-gradient-2" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--grainient-3)" />
              <stop offset="50%" stopColor="var(--grainient-1)" />
              <stop offset="100%" stopColor="var(--grainient-2)" />
            </linearGradient>
          </defs>
          <g className="animate-wave-slow">
            <path
              fill="url(#wave-gradient-1)"
              d="M0,500 C150,600 350,400 500,500 C650,600 850,400 1000,500 L1000,1000 L0,1000 Z"
            />
          </g>
          <g className="animate-wave-fast opacity-50">
            <path
              fill="url(#wave-gradient-2)"
              d="M0,600 C200,450 400,700 600,550 C800,400 900,600 1000,550 L1000,1000 L0,1000 Z"
            />
          </g>
        </svg>
      </div>

      {/* A subtle vignette to blend the edges into the background */}
      <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background z-0 pointer-events-none" />

      {/* Content wrapper */}
      <div className="relative z-10 w-full h-full">
        {children}
      </div>

      <style jsx>{`
        @keyframes wave-x-1 {
          0% { transform: translateX(0) scale(1.2); }
          50% { transform: translateX(-5%) scale(1.2); }
          100% { transform: translateX(0) scale(1.2); }
        }
        @keyframes wave-x-2 {
          0% { transform: translateX(-5%) scale(1.2); }
          50% { transform: translateX(0) scale(1.2); }
          100% { transform: translateX(-5%) scale(1.2); }
        }
        .animate-wave-slow {
          animation: wave-x-1 15s ease-in-out infinite;
        }
        .animate-wave-fast {
          animation: wave-x-2 10s ease-in-out infinite alternate;
        }
      `}</style>
    </div>
  )
}
