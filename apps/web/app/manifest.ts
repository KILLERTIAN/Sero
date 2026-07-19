import type { MetadataRoute } from "next"

/** Installed, Sero opens straight to the call board rather than the marketing
 * page — someone who installed it has already been sold. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sero — negotiated moving quotes",
    short_name: "Sero",
    description:
      "Sero calls moving companies, negotiates on your behalf, and returns ranked quotes with the hidden fees exposed.",
    start_url: "/calls",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    // Static manifest JSON cannot reference CSS tokens; mirrors dark --background.
    background_color: "#27251f",
    theme_color: "#27251f",
    categories: ["productivity", "utilities"],
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon-maskable.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "New quote request",
        short_name: "New job",
        url: "/new",
      },
      {
        name: "Compare quotes",
        short_name: "Quotes",
        url: "/quotes",
      },
    ],
  }
}
