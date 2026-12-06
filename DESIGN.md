---
name: Acadira AI — Glacier Day and Glacier Night
description: One precise study space, two intentional palettes, restrained glass framing and opaque reading surfaces.
colors:
  canvas: "#F7FAFE"
  sidebar: "#EFF3F9"
  surface: "#FFFFFF"
  ink: "#182438"
  secondary-ink: "#52647C"
  action: "#3159B9"
  selected: "#E7EFFF"
  border: "#DCE4EF"
  night-canvas: "#0D1119"
  night-sidebar: "#121824"
  night-surface: "#171F2D"
  night-elevated: "#1E293A"
  night-ink: "#E8EFFA"
  night-secondary-ink: "#A7B5C9"
  night-action: "#8CAEFF"
  night-selected: "#20314D"
  night-border: "#2A374B"
typography:
  display:
    fontFamily: "Montserrat, Inter, system-ui, sans-serif"
    fontSize: "clamp(2.4rem, 5.5vw, 4.8rem)"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Montserrat, Inter, system-ui, sans-serif"
    fontSize: "clamp(1.8rem, 3.2vw, 2.75rem)"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  code:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
rounded:
  control: "10px"
  panel: "16px"
  preview: "24px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  section: "104px"
---

# Design System: Acadira AI

## Direction

**Glacier Day / Glacier Night.** A quiet, precise desk for learning from your own material. Day uses ice-white surfaces and a clear blue accent. Night uses near-black, blue-tinted charcoal with a desaturated glacier-blue accent. It is not an inversion or a navy wash.

The palette changes; layout, typography, spacing, component geometry, information hierarchy and interaction affordances do not. Existing Montserrat, Inter and JetBrains Mono faces remain self-hosted. Do not introduce theme-specific font sizes, borders of different widths or different content.

## One semantic color architecture

`src/styles/theme.css` is the color source of truth. `:root` defines Day; `html.dark` replaces Night tokens. `ThemeProvider` preserves the stored `light` / `dark` preference and otherwise follows the system's initial preference.

| Role | CSS token | Glacier Day | Glacier Night |
| --- | --- | --- | --- |
| Canvas | `--color-bg-primary` | `#F7FAFE` | `#0D1119` |
| Sidebar | `--color-bg-secondary` | `#EFF3F9` | `#121824` |
| Surface | `--color-bg-tertiary` | `#FFFFFF` | `#171F2D` |
| Elevated surface | `--color-bg-elevated` | `#FFFFFF` | `#1E293A` |
| Primary text | `--color-text-primary` | `#182438` | `#E8EFFA` |
| Secondary text | `--color-text-secondary` | `#52647C` | `#A7B5C9` |
| Accent / action | `--color-action` | `#3159B9` | `#8CAEFF` |
| Selected surface | `--color-accent-primary-soft` | `#E7EFFF` | `#20314D` |
| Decorative border | `--color-border-light` | `#DCE4EF` | `#2A374B` |
| Meaningful control boundary | `--color-border-medium` | `#75859B` | `#71839D` |
| Focus | `--color-focus` | `#3159B9` | `#8CAEFF` |
| On action | `--color-on-action` | `#FFFFFF` | `#0D1119` |

Pinned decorative borders are intentionally subtle; they do not identify a field or selection on their own. Fields, checkboxes, switches and other necessary boundaries use the stronger control token or a high-contrast icon/label. Selected source outlines use the accent at full strength. Focus uses a two-pixel outline with a three-pixel offset, not a low-contrast glow.

Semantic success, warning, error and information pairs are defined next to the palette. They identify actual states, not arbitrary categories. Syntax tokens for comments, keywords, strings, numbers and functions live here too.

Consumers use semantic utilities declared in `src/styles/global.css` (`bg-surface`, `bg-sidebar`, `bg-selected`, `text-primary`, `text-secondary`, `text-accent`, `border-control`, etc.) or the tokens directly. Hover utilities reference the same roles. Do not add color-named Tailwind classes, component hex colors, `dark:` color companions or a second override layer. Old utility override farms have been removed.

## Reading and source context

**The Readable Surface Rule:** documents, answers, forms, code and study tools are opaque. Glass frames the work; it never sits behind long-form content.

- Code uses one syntax style and shared mono geometry; only semantic color values change.
- KaTeX inherits shared text color. Fractions, delimiters and font metrics are identical in both themes.
- PDF originals stay white with original dark text in both themes. The toolbar, gutters and surrounding reader follow the theme; never invert document pixels. A locally bundled PDF worker avoids an external worker dependency.
- Stored annotation colors are content, not UI colors. Their shared paper swatches live in `src/styles/annotationColors.ts`; highlights in the interface use opaque themed surfaces with labeled swatches. Citation-region paper colors are centralized separately from interface accents.
- Citation badges identify supplied material, not verified claims. Keep the document/page label and open-source action explicit. Do not conflate source selection with claim verification.

## Restrained liquid glass

`.liquid-glass` is the shared progressive enhancement for landing navigation, preview framing, secondary landing actions and the pointer-inert conversation marker. It starts opaque. Supported browsers add an 88%-opaque theme-aware backing, an 18px blur, mild saturation, a reflective inset edge and a soft offset shadow.

No-support browsers keep the opaque base. Reduced transparency, reduced motion and forced colors disable the translucent backing and filter. No shader, SVG refraction, idle rendering loop or gradient is required. The previously installed glass package remains a dependency but is no longer used by these surfaces.

The workspace and landing no longer carry cyan/periwinkle background gradients or an excessive navy atmosphere. Existing page composition, section content and callbacks are preserved.

## Geometry and motion

Landing containers cap at 1160px; navigation at 1120px; the illustrative workspace at 1200px. Section spacing remains 104px on desktop and 64px on phones. Below 1100px navigation is a disclosure and the preview loses its auxiliary reader. Below 768px the preview is a readable single conversation.

Workspace headers remain 76px (68px on phones). The source library uses 288px at 1280px and above, otherwise a drawer. The reading sheet keeps its 20px outer margin (8px on phones) and 24px frame. Phone readers use the active view rather than shrinking a split layout.

Login remains a two-column matte story/form layout above 900px; onboarding remains centered. Study tools and settings keep their existing sizes and responsive structure.

The existing one-time landing entrance and short control transitions are retained. Prompt spotlight follows a pointer only when motion preferences allow it. Reduced motion suppresses entrances and tracking. Do not add theme-specific animation.

## State and accessibility rules

- Buttons must remain recognizable in default, hover, selected, focus and disabled states in both palettes.
- Disabled controls use the same geometry and a muted treatment; inactive-control contrast exceptions are not proof of general text compliance.
- Errors use an explicit message and recovery wording, not color alone. Loading has a status label; PDF failure is never a silently blank page.
- Preserve source selection, authentication and per-user access. Verification fixtures must live outside production authentication.
- Keep native scrollbars, caret, text selection, mathematical notation and syntax colors in the same token system.

## Verification and references

See [Glacier theme verification](docs/GLACIER_THEME_VERIFICATION.md) for measured results, matched synthetic screenshots, focused checks and limits. Contrast-token tests are regression guards, not a claim of full WCAG compliance.

The prompt spotlight remains a small [React Bits Spotlight Card](https://reactbits.dev/components/spotlight-card) adaptation; its source notice and full MIT + Commons Clause condition remain in `src/components/reactbits.LICENSE.txt`. Existing cloud artwork/provenance is retained as an unused asset, not loaded behind the new theme.
