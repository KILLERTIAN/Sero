"use client"

import * as React from "react"
import {
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneDisconnectIcon,
  PhoneIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  ChatTeardropTextIcon,
  PhoneCallIcon,
} from "@phosphor-icons/react"

import { cn } from "@workspace/ui/lib/utils"

import { StateRail } from "@/components/live/state-rail"
import { STATE_LABELS } from "@/lib/types"
import type { NegotiationState } from "@/lib/types"

import type { LiveStatus } from "@/hooks/use-live-negotiation"
import type { MicPermission } from "@/hooks/use-speech"

function micLabel(supported: boolean, permission: MicPermission, muted: boolean) {
  if (!supported) return "Speech recognition is not available in this browser"
  if (permission === "denied")
    return "Microphone blocked, allow it in your browser settings"
  return muted ? "Unmute" : "Mute"
}

export function CallPhone({
  status,
  state,
  elapsed,
  stateReason,
  listening,
  speaking,
  misheard,
  voiceReplies,
  micSupported,
  micPermission,
  muted,
  onStart,
  onEnd,
  onToggleMute,
  onToggleVoice,
  transcriptContent,
}: {
  status: LiveStatus
  state: NegotiationState
  elapsed: number
  stateReason?: string
  listening: boolean
  speaking: boolean
  /** Last utterance was dropped as too unclear to send. */
  misheard: boolean
  voiceReplies: boolean
  micSupported: boolean
  micPermission: MicPermission
  muted: boolean
  onStart: () => void
  onEnd: () => void
  onToggleMute: () => void
  onToggleVoice: () => void
  transcriptContent: React.ReactNode
}) {
  const live = status === "live"
  const [activeTab, setActiveTab] = React.useState<"call" | "transcript">("call")

  return (
    <div className="flex flex-col items-center gap-6 w-full h-full lg:h-auto">
      {/* Hardware. Responsive: full screen on mobile (no bezel), realistic iPhone on lg+ */}
      <div className={cn(
        "relative flex flex-col overflow-hidden bg-card transition-all duration-300 mx-auto",
        // The app header above this (the "Live" bar) is 4rem and does not
        // scroll away on mobile, so 100dvh here would always overflow the
        // viewport by exactly that much and push the tab bar off screen.
        "w-full h-[calc(100dvh-4rem)] rounded-none border-0", // Mobile
        // min-w-72 first: the frame's width is otherwise entirely a function
        // of its height via the aspect ratio, and a short viewport (a
        // collapsed sidebar freeing up width but not height) was producing a
        // phone too narrow for its own status bar and control row.
        "lg:w-full lg:h-auto lg:aspect-[9/19.5] lg:rounded-[2.75rem] lg:border-[8px] lg:border-black lg:shadow-2xl lg:ring-1 lg:ring-foreground/20 lg:bg-black" // Desktop iPhone frame
      )}>
        {/* Inner screen area */}
        <div className="relative flex flex-col h-full w-full overflow-hidden bg-background lg:rounded-[2.25rem]">

          {/* Dynamic island. Positioned against the screen itself, not the
              status bar row: centering inside a flex row only lines up with
              that row's own box, which drifts off the screen's true center
              the moment its two sides (clock vs signal/battery) render at
              different widths. left-1/2 + translate, not inset-x-0 + mx-auto:
              the latter needs both insets AND a width to agree, and a fixed
              w-16 next to inset-x-0 collapses back to full width instead of
              centering. */}
          <div
            aria-hidden
            className="absolute top-2 left-1/2 z-30 h-7 w-28 -translate-x-1/2 rounded-full bg-black lg:top-3 shadow-[0_0_1px_rgba(255,255,255,0.1)_inset]"
          />

          {/* Status bar. min-w-16 on each side keeps the clock and the
              signal/battery icons clear of the island regardless of how
              narrow the frame gets, rather than trusting flex to leave room
              on its own. */}
          <div className="z-20 flex shrink-0 items-center justify-between px-5 pt-4 pb-2 text-foreground">
            <span className="min-w-16 font-mono text-2xs tabular-nums font-medium">
              {live ? formatElapsed(elapsed) : "9:41"}
            </span>

            <span className="flex min-w-16 items-center justify-end gap-1.5" aria-hidden>
              <SignalBars />
              <span className="ml-0.5 h-2.5 w-4 rounded-[4px] border border-current opacity-80 flex p-[1px]">
                <span className="block h-full w-3/4 rounded-[2px] bg-current" />
              </span>
            </span>
          </div>

          {/* Main Content Area */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col relative z-10 scrollbar-hide">
            {/* Call Tab (Always visible on desktop, conditionally visible on mobile) */}
            <div className={cn(
              "flex flex-1 flex-col h-full w-full",
              activeTab === "transcript" ? "hidden lg:flex" : "flex",
              "animate-in fade-in zoom-in-95 duration-200"
            )}>
              <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 text-center">
                <Avatar speaking={speaking} live={live} />
                <div>
                  <p className="font-heading text-2xl font-medium tracking-tight">
                    Sero
                  </p>
                  <p className="mt-2 font-mono text-xs tracking-widest text-muted-foreground uppercase">
                    {live ? STATE_LABELS[state] : STATUS_COPY[status]}
                  </p>

                  {/* Who has the floor. Without this the pause while Sero
                      thinks is indistinguishable from a dead mic. */}
                  {live ? (
                    <p
                      aria-live="polite"
                      className={cn(
                        "mt-3 font-mono text-2xs tracking-widest uppercase transition-colors",
                        listening ? "text-primary" : "text-muted-foreground/70"
                      )}
                    >
                      {micPermission === "denied"
                        ? "Mic blocked · type instead"
                        : muted
                          ? "Muted"
                          : speaking
                            ? "Sero speaking · go ahead and cut in"
                            : misheard
                              ? "Didn't catch that · say it again"
                              : listening
                                ? "Listening"
                                : "Connecting mic…"}
                    </p>
                  ) : null}
                </div>
                {live ? (
                  <p className="font-mono text-3xl tabular-nums font-light text-foreground/80 mt-2">
                    {formatElapsed(elapsed)}
                  </p>
                ) : null}

                {/* Desktop shows this same rail in the panel below the frame;
                    the phone has no such panel on mobile, so it renders here
                    instead of leaving the space under the avatar empty. */}
                <div className="w-full max-w-64 lg:hidden">
                  <StateRail current={state} />
                </div>
              </div>
              
              {/* Call Controls inside the call view */}
              <div className="shrink-0 px-6 pb-6 pt-4 z-20">
                <div className="flex items-center justify-center gap-4 xl:gap-6">
                  {/* Mute, not push to talk. The mic is open for the whole
                      call, so this is the only mic gesture a call needs. */}
                  <ControlButton
                    label={micLabel(micSupported, micPermission, muted)}
                    active={!muted && listening}
                    disabled={!live || !micSupported || micPermission === "denied"}
                    onClick={onToggleMute}
                  >
                    {muted || micPermission === "denied" ? (
                      <MicrophoneSlashIcon className="size-4 xl:size-5" />
                    ) : (
                      <MicrophoneIcon className="size-4 xl:size-5" weight="fill" />
                    )}
                  </ControlButton>

                  {live ? (
                    <CallButton
                      label="End the call"
                      onClick={onEnd}
                      className="bg-destructive text-white hover:bg-destructive/90 scale-110 shadow-lg shadow-destructive/20"
                    >
                      <PhoneDisconnectIcon className="size-6 xl:size-7" weight="fill" />
                    </CallButton>
                  ) : (
                    <CallButton
                      label="Start the call"
                      onClick={onStart}
                      disabled={status === "connecting"}
                      className="bg-primary text-primary-foreground hover:bg-primary/90 scale-110 shadow-lg shadow-primary/20"
                    >
                      <PhoneIcon className="size-6 xl:size-7" weight="fill" />
                    </CallButton>
                  )}

                  <ControlButton
                    label={voiceReplies ? "Mute the agent" : "Hear the agent"}
                    active={voiceReplies}
                    disabled={false}
                    onClick={onToggleVoice}
                  >
                    {voiceReplies ? (
                      <SpeakerHighIcon className="size-5 xl:size-6" />
                    ) : (
                      <SpeakerSlashIcon className="size-5 xl:size-6" />
                    )}
                  </ControlButton>
                </div>

              </div>
            </div>

            {/* Transcript Tab (Only visible on mobile when activeTab is transcript) */}
            <div className={cn(
              "flex flex-1 flex-col h-full w-full lg:hidden",
              activeTab === "transcript" ? "flex animate-in fade-in slide-in-from-bottom-4 duration-200" : "hidden"
            )}>
              {transcriptContent}
            </div>
          </div>

          {/* Tab Navigation (Hidden on desktop) */}
          <div className="shrink-0 flex lg:hidden items-center justify-center gap-12 px-6 pt-3 pb-8 bg-background/80 backdrop-blur-md border-t border-border/50 z-20">
            <button
              onClick={() => setActiveTab("call")}
              className={cn(
                "flex flex-col items-center gap-1 transition-colors",
                activeTab === "call" ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <PhoneCallIcon className="size-6" weight={activeTab === "call" ? "fill" : "regular"} />
              <span className="text-[10px] font-medium">Call</span>
            </button>
            <button
              onClick={() => setActiveTab("transcript")}
              className={cn(
                "flex flex-col items-center gap-1 transition-colors",
                activeTab === "transcript" ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ChatTeardropTextIcon className="size-6" weight={activeTab === "transcript" ? "fill" : "regular"} />
              <span className="text-[10px] font-medium">Transcript</span>
            </button>
          </div>

          {/* Home indicator (only visible on mobile or within the desktop frame) */}
          <span
            aria-hidden
            className="absolute bottom-2 left-1/2 -translate-x-1/2 block h-1 w-24 rounded-full bg-foreground/25 z-30"
          />
        </div>
      </div>
    </div>
  )
}

const STATUS_COPY: Record<LiveStatus, string> = {
  idle: "Ready to dial",
  connecting: "Connecting",
  live: "On the call",
  closed: "Call ended",
  error: "Could not connect",
}

function Avatar({ speaking, live }: { speaking: boolean; live: boolean }) {
  return (
    <span className="relative flex size-20 xl:size-24 items-center justify-center">
      {speaking ? (
        <>
          <span className="absolute inset-0 animate-ping rounded-full bg-primary/30 duration-1000" />
          <span className="absolute -inset-4 rounded-full bg-primary/10 animate-pulse" />
        </>
      ) : null}
      <span
        className={cn(
          "relative flex size-20 xl:size-24 items-center justify-center rounded-full font-heading text-3xl xl:text-4xl font-medium transition-all shadow-xl",
          live
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-muted-foreground"
        )}
      >
        S
      </span>
    </span>
  )
}

function CallButton({
  children,
  label,
  onClick,
  disabled,
  className,
}: {
  children: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "flex size-12 xl:size-14 shrink-0 items-center justify-center rounded-full transition-all outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:opacity-50",
        className
      )}
    >
      {children}
    </button>
  )
}

function ControlButton({
  children,
  label,
  active,
  disabled,
  onClick,
}: {
  children: React.ReactNode
  label: string
  active: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-10 xl:size-12 shrink-0 items-center justify-center rounded-full transition-all outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-40",
        active
          ? "bg-primary/15 text-primary"
          : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
      )}
    >
      {children}
    </button>
  )
}

function SignalBars() {
  return (
    <span className="flex items-end gap-[2px] opacity-80">
      {[4, 6, 8, 10].map((height) => (
        <span
          key={height}
          className="w-1 rounded-sm bg-current"
          style={{ height: `${height}px` }}
        />
      ))}
    </span>
  )
}

function formatElapsed(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, "0")}`
}
