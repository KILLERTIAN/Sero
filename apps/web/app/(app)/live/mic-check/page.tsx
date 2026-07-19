"use client"

import * as React from "react"

/**
 * Standalone microphone diagnostic.
 *
 * Deliberately does not use useSpeech: when the mic is not working, the point
 * is to find out which stage fails, and sharing code with the thing under test
 * would hide exactly that. Every step reports its own result.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

type Line = { at: string; text: string; tone: "ok" | "bad" | "info" }

export default function MicCheckPage() {
  const [lines, setLines] = React.useState<Line[]>([])
  const [level, setLevel] = React.useState(0)
  const [running, setRunning] = React.useState(false)

  const cleanupRef = React.useRef<(() => void) | null>(null)

  const log = React.useCallback((text: string, tone: Line["tone"] = "info") => {
    setLines((prev) => [
      ...prev,
      { at: new Date().toLocaleTimeString(), text, tone },
    ])
  }, [])

  React.useEffect(() => () => cleanupRef.current?.(), [])

  async function run() {
    setLines([])
    setRunning(true)

    // 1. Secure context. getUserMedia is unavailable off localhost without https.
    log(`origin: ${window.location.origin}`)
    log(
      window.isSecureContext
        ? "secure context: yes"
        : "secure context: NO — mic is blocked outside https or localhost",
      window.isSecureContext ? "ok" : "bad"
    )

    // 2. API presence.
    const SR =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    log(
      SR ? "SpeechRecognition: available" : "SpeechRecognition: MISSING — use Chrome or Edge",
      SR ? "ok" : "bad"
    )
    // mediaDevices is undefined entirely on an insecure origin, so this is a
    // real runtime check despite the types insisting otherwise.
    const hasGetUserMedia = Boolean(
      (navigator as any).mediaDevices?.getUserMedia
    )
    log(
      hasGetUserMedia ? "getUserMedia: available" : "getUserMedia: MISSING",
      hasGetUserMedia ? "ok" : "bad"
    )
    if (!hasGetUserMedia) {
      setRunning(false)
      return
    }

    // 3. Permission state, when the browser exposes it.
    try {
      const status = await (navigator as any).permissions?.query({
        name: "microphone",
      })
      if (status) {
        log(
          `permission: ${status.state}`,
          status.state === "granted" ? "ok" : status.state === "denied" ? "bad" : "info"
        )
      }
    } catch {
      log("permission query unsupported, continuing")
    }

    // 4. Actually open the mic.
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      log("getUserMedia: granted", "ok")
    } catch (error: any) {
      log(`getUserMedia FAILED: ${error?.name} ${error?.message}`, "bad")
      if (error?.name === "NotAllowedError") {
        log("Click the mic icon in the address bar and allow, then retry.", "bad")
      }
      if (error?.name === "NotFoundError") {
        log("No input device found. Check System Settings, Sound, Input.", "bad")
      }
      setRunning(false)
      return
    }

    const track = stream.getAudioTracks()[0]
    log(`device: ${track?.label || "unnamed"}`, track ? "ok" : "bad")
    log(`track enabled: ${track?.enabled} · muted: ${track?.muted}`,
      track?.muted ? "bad" : "ok")

    // 5. Live input level. This is the decisive test: if the meter stays flat
    // while you talk, the browser has the wrong input device and no amount of
    // recognition tuning will help.
    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(analyser)

    const data = new Uint8Array(analyser.frequencyBinCount)
    let raf = 0
    let peak = 0

    const tick = () => {
      analyser.getByteTimeDomainData(data)
      let max = 0
      for (const value of data) max = Math.max(max, Math.abs(value - 128))
      const normalised = Math.min(1, max / 64)
      setLevel(normalised)
      peak = Math.max(peak, normalised)
      raf = requestAnimationFrame(tick)
    }
    tick()
    log("speak now — the meter below should move", "info")

    // 6. Recognition on the same input.
    let heard = false
    let recognition: any = null

    if (SR) {
      recognition = new SR()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = "en-US"

      recognition.onresult = (event: any) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const text = event.results[i][0].transcript.trim()
          if (!text) continue
          heard = true
          log(
            `${event.results[i].isFinal ? "final" : "interim"}: "${text}"`,
            "ok"
          )
        }
      }
      recognition.onerror = (event: any) =>
        log(`recognition error: ${event?.error}`, "bad")
      recognition.onend = () => log("recognition session ended")

      try {
        recognition.start()
        log("recognition: started", "ok")
      } catch (error: any) {
        log(`recognition start failed: ${error?.message}`, "bad")
      }
    }

    cleanupRef.current = () => {
      cancelAnimationFrame(raf)
      recognition?.abort()
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      setLevel(0)
    }

    // 7. Verdict after ten seconds.
    window.setTimeout(() => {
      log("—— verdict ——")
      log(
        peak > 0.05
          ? `input detected, peak ${(peak * 100).toFixed(0)}%`
          : "NO input detected — wrong device, or the mic is muted in the OS",
        peak > 0.05 ? "ok" : "bad"
      )
      log(
        heard
          ? "recognition produced text"
          : peak > 0.05
            ? "audio reached the browser but recognition produced nothing — check the OS input language and that Chrome has mic access"
            : "recognition produced nothing, unsurprising with no input",
        heard ? "ok" : "bad"
      )
      cleanupRef.current?.()
      setRunning(false)
    }, 10000)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-6">
      <div>
        <h1 className="text-lg font-semibold">Microphone check</h1>
        <p className="text-sm text-muted-foreground">
          Runs for ten seconds. Talk normally once it starts.
        </p>
      </div>

      <button
        type="button"
        onClick={() => void run()}
        disabled={running}
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
      >
        {running ? "Listening…" : "Run check"}
      </button>

      <div>
        <div className="mb-1 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Input level
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-foreground/10">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-75"
            style={{ width: `${Math.round(level * 100)}%` }}
          />
        </div>
      </div>

      <div className="space-y-1 rounded-lg border bg-card p-4 font-mono text-xs">
        {lines.length === 0 ? (
          <p className="text-muted-foreground">No results yet.</p>
        ) : (
          lines.map((line, index) => (
            <div
              key={index}
              className={
                line.tone === "ok"
                  ? "text-emerald-600 dark:text-emerald-500"
                  : line.tone === "bad"
                    ? "text-destructive"
                    : "text-muted-foreground"
              }
            >
              <span className="opacity-50">{line.at}</span> {line.text}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
