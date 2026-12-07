# Landing artwork

All `water-lilies-*.webp` files derive solely from the user-supplied `Acadira_Landing_Agent_Pack/references/02-water-lily-hero.webp` (2048×1152, 543650 bytes). Public usage rights confirmed by the user, 2026-12-07. Artist/title were not provided; no attribution is invented. No generative artwork was used.

ImageMagick `convert`: width variants 960, 1440, 2048, WebP quality84; mobile center crop1050×1152 resized640px, quality84. Original texture and colors preserved. Each file has an adjacent `.webp.json` origin/provenance sidecar (`impeccable embed-prompt` uses this fallback for WebP; ImageMagick did not retain the attempted comment). Original supplied file remains in the user's pack.

Delivered image bytes: mobile42278;960px60312;1440px123066;2048px218802. No runtime image service. `<picture>` chooses the mobile crop at narrow widths and `srcset` selects desktop variants. A previously loaded larger candidate may remain selected after viewport resizing, as browsers normally retain cached higher-resolution resources.

## Fonts

`public/fonts/instrument-serif-latin.woff2` and `instrument-serif-italic-latin.woff2`: Instrument Serif regular/italic, Google Fonts v5, downloaded2026-12-07:

- https://fonts.gstatic.com/s/instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjg.woff2
- https://fonts.gstatic.com/s/instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zAjjH7M.woff2

License: `public/fonts/InstrumentSerif-OFL.txt`, sourced from https://github.com/google/fonts/tree/main/ofl/instrumentserif. Self-hosted; no runtime font requests to Google.
