"use client"

import * as React from "react"

// Real SVG paths for common tech
const LOGOS = [
  { 
    name: "OpenAI", 
    svg: <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2057 5.9847 5.9847 0 0 0 3.989-2.9 6.051 6.051 0 0 0-.7388-7.0732zM13.2599 22.0163a3.992 3.992 0 0 1-2.981-1.3408l.0673-.0384 5.2891-3.0537a.8953.8953 0 0 0 .4476-.777V6.4429l1.4984.865a3.9872 3.9872 0 0 1 1.7651 3.5186A3.994 3.994 0 0 1 15.932 21.05a3.9664 3.9664 0 0 1-2.6721.9663zm-9.0833-2.0729a3.9872 3.9872 0 0 1-1.229-3.7144 3.9664 3.9664 0 0 1 2.213-3.1558l.0673.0384 5.2891 3.0537a.8953.8953 0 0 0 .8952 0l8.9954-5.1932v1.73a3.994 3.994 0 0 1-3.4146 3.9213A3.9872 3.9872 0 0 1 4.1766 19.9434zm-1.0772-9.6738a3.994 3.994 0 0 1 2.1856-3.3276 3.9872 3.9872 0 0 1 3.9142.127l.0673.0384-5.2891 3.0537a.8953.8953 0 0 0-.4476.777v10.3864l-1.4984-.865a3.9872 3.9872 0 0 1-1.7651-3.5186 3.9664 3.9664 0 0 1 2.8331-6.6713zm9.0833-8.1965a3.992 3.992 0 0 1 2.981 1.3408l-.0673.0384-5.2891 3.0537a.8953.8953 0 0 0-.4476.777v10.364l-1.4984-.865A3.9872 3.9872 0 0 1 2.068 13.21a3.994 3.994 0 0 1 3.4146-3.9213 3.9664 3.9664 0 0 1 6.7001-7.2155zm9.0833 2.0729a3.9872 3.9872 0 0 1 1.229 3.7144 3.9664 3.9664 0 0 1-2.213 3.1558l-.0673-.0384-5.2891-3.0537a.8953.8953 0 0 0-.8952 0l-8.9954 5.1932v-1.73a3.994 3.994 0 0 1 3.4146-3.9213 3.9872 3.9872 0 0 1 12.8164-3.27zm1.0772 9.6738a3.994 3.994 0 0 1-2.1856 3.3276 3.9872 3.9872 0 0 1-3.9142-.127l-.0673-.0384 5.2891-3.0537a.8953.8953 0 0 0 .4476-.777V2.5849l1.4984.865a3.9872 3.9872 0 0 1 1.7651 3.5186 3.9664 3.9664 0 0 1-2.8331 6.6713zm-10.1605 1.5471l-3.988-2.3025v-4.605l3.988-2.3025 3.988 2.3025v4.605l-3.988 2.3025z" /> 
  },
  { 
    name: "ElevenLabs", 
    svg: <path d="M7 3h2.5v18H7V3zm7.5 0H17v18h-2.5V3z" />
  },
  { 
    name: "Next.js", 
    svg: <path fillRule="evenodd" clipRule="evenodd" d="M12 0C5.372 0 0 5.373 0 12s5.372 12 12 12 12-5.373 12-12S18.628 0 12 0zm5.83 17.653L9.67 6.13H7.5v11.74h1.92V9.01l7.052 10.22c.49-.443.93-1.026 1.358-1.577zM15.4 6.13h1.93v11.74h-1.93V6.13z" /> 
  },
  { 
    name: "Vercel", 
    svg: <path d="M12 1.5L24 22.5H0L12 1.5z" /> 
  },
  { 
    name: "React", 
    svg: <>
      <circle cx="12" cy="12" r="2.05"/>
      <g stroke="currentColor" strokeWidth="1" fill="none">
        <ellipse cx="12" cy="12" rx="11" ry="4.2"/>
        <ellipse cx="12" cy="12" rx="11" ry="4.2" transform="rotate(60 12 12)"/>
        <ellipse cx="12" cy="12" rx="11" ry="4.2" transform="rotate(120 12 12)"/>
      </g>
    </>
  },
  { 
    name: "Tailwind CSS", 
    svg: <path d="M12.001,4.8c-3.2,0-5.2,1.6-6,4.8c1.2-1.6,2.6-2.2,4.2-1.8c0.913,0.228,1.565,0.89,2.288,1.624 C13.666,10.618,15.027,12,18.001,12c3.2,0,5.2-1.6,6-4.8c-1.2,1.6-2.6,2.2-4.2,1.8c-0.913-0.228-1.565-0.89-2.288-1.624 C16.337,6.182,14.976,4.8,12.001,4.8z M6.001,12c-3.2,0-5.2,1.6-6,4.8c1.2-1.6,2.6-2.2,4.2-1.8c0.913,0.228,1.565,0.89,2.288,1.624 c1.177,1.194,2.538,2.576,5.512,2.576c3.2,0,5.2-1.6,6-4.8c-1.2,1.6-2.6,2.2-4.2,1.8c-0.913-0.228-1.565-0.89-2.288-1.624 C10.337,13.382,8.976,12,6.001,12z"/> 
  }
]

export function CompanyMarquee() {
  return (
    <section className="relative w-full overflow-hidden border-y border-border/50 bg-background/50 py-12 backdrop-blur-sm mt-12">
      <div className="absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-background to-transparent z-10 pointer-events-none" />
      <div className="absolute inset-y-0 right-0 w-1/4 bg-gradient-to-l from-background to-transparent z-10 pointer-events-none" />
      
      <div className="flex w-fit animate-marquee items-center gap-16 pr-16 opacity-70 grayscale hover:grayscale-0 transition-all duration-500">
        {[...LOGOS, ...LOGOS, ...LOGOS].map((logo, idx) => (
          <div
            key={`${logo.name}-${idx}`}
            className="flex shrink-0 items-center justify-center gap-3 font-heading text-xl font-bold tracking-tight text-foreground/80"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="size-6 text-foreground">
              {logo.svg}
            </svg>
            {logo.name}
          </div>
        ))}
      </div>

      <style jsx>{`
        @keyframes marquee {
          0% {
            transform: translateX(0);
          }
          100% {
            transform: translateX(-33.333333%);
          }
        }
        .animate-marquee {
          animation: marquee 30s linear infinite;
        }
        .animate-marquee:hover {
          animation-play-state: paused;
        }
      `}</style>
    </section>
  )
}
