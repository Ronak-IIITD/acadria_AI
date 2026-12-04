---
name: Acadira AI — Glacier Sky
description: An ocean-blue introduction and glass-framed study desk with opaque reading surfaces.
colors:
  action: "#2A3A76"
  action-hover: "#223064"
  accent: "#3856B6"
  sky: "#5EC6FF"
  ice-blue: "#A6DBFF"
  periwinkle: "#8299E3"
  pale-periwinkle: "#D9E1FB"
  canvas: "#F7FBFF"
  surface: "#FCFDFF"
  secondary-surface: "#ECF3FD"
  ink: "#152341"
  secondary-ink: "#3B4F71"
  border: "#CDD9EF"
  night-canvas: "#111A2D"
  night-surface: "#202F4B"
  night-ink: "#F0F5FF"
  night-action: "#B0C2FF"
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
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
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
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "#FFFFFF"
    rounded: "{rounded.control}"
    padding: "12px 20px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-landing:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.action}"
    rounded: "{rounded.pill}"
    padding: "12px 26px"
  field:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 14px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
  source-chip:
    backgroundColor: "{colors.secondary-surface}"
    textColor: "{colors.secondary-ink}"
    rounded: "{rounded.pill}"
    padding: "7px 11px"
---

# Design System: Acadira AI

## Overview

**Creative North Star: "Glacier Sky"**

An expansive cyan-and-blue atmosphere introduces a precise study space. The landing uses photographic clouds, clear glass framing, and generous centered typography. The workspace becomes a Glacier desk: an ocean-tinted shell, a compact source library, and an inset opaque reading sheet. Authentication remains matte.

The system pairs a brighter daytime scene with deep, blue-tinted evening surfaces. The product is for reading and working with material, so expression belongs around the work rather than behind long-form text.

**Key Characteristics:**
- Cyan, ice-blue, periwinkle, and deep ocean-blue belong to one family.
- Liquid-glass framing surrounds opaque, readable product surfaces.
- Montserrat establishes hierarchy; Inter carries reading and controls.
- Selection, source context, and the next action remain explicit.

## Colors

Action and accent provide the deep-blue anchors. Sky, ice-blue, and periwinkle supply the atmospheric range; canvas and secondary-surface keep everyday UI cool rather than neutral gray.

### Primary

Action is the opaque primary-control color in light mode. Accent identifies selected source relationships and supporting actions. Night-action reverses that relationship on dark surfaces, with dark text on the lighter control.

### Secondary

Sky and ice-blue belong to large landing regions and reflected glass edges, not to low-contrast body text. Pale-periwinkle supports selection and small brand marks.

### Neutral

Canvas, surface, secondary-surface, ink, secondary-ink, and border are implemented by the shared CSS properties in `src/styles/theme.css`. The `html.dark` values define the complete evening theme; use those properties rather than hard-coded light values in product UI. Semantic success, warning, and error colors remain available for their actual states.

**The Readable Surface Rule.** Keep source documents, answers, forms, and study tools opaque. A translucent frame is not a reading surface.

## Typography

The three faces are self-hosted under `public/fonts/`. The display size reduces to `clamp(2rem, 8.4vw, 3.5rem)` on phones. Workspace welcome headings use `clamp(1.6rem, 3vw, 2.25rem)` with a compact two-line measure.

Body text is normally sixteen pixels with generous leading; long answers and source content retain their reading measure. Small metadata uses Inter, not mono. JetBrains Mono belongs to code and technical snippets.

## Layout

Landing content is centered in a container capped at 1160px. Section spacing is generous on desktop and reduces to 64px on phones. The header caps at 1120px; the illustrative workspace caps at 1200px. Below 1100px, landing navigation becomes a disclosure and the preview drops its auxiliary source-reading pane. Below 768px, the preview shows a single readable conversation instead of shrinking desktop columns.

The workspace header is 76px high (68px on phones). At 1280px and above, the source library uses 288px of the left edge and begins below that header. Below that breakpoint it is a drawer. The inset reading sheet has 20px outer breathing room (8px on phones) and a 24px frame radius. Readers and chat use the remaining space; phone readers occupy the active view rather than showing a miniature split layout.

The welcome centers the actual next actions rather than decorating an empty pane. Three prompt starters fill and focus the question field without submitting it. Document names open the reader; per-document study tools disclose below the filename. The composer groups its label, source context, question, model, optional modes, and Send action into one opaque field.

Desktop sign-in pairs a matte brand panel with a form. Below 900px, only the form remains. Onboarding retains its centered, wider panel.

## Elevation & Depth

Liquid-glass depth belongs to landing navigation, secondary hero controls, preview framing, and the workspace conversation marker. It uses translucent backing, offset soft shadows, inset highlights, and backdrop blur/saturation. The light landing header increases backing opacity as it scrolls over content. Opaque fallbacks remain usable without backdrop-filter support.

The product uses tonal separation and restrained borders. The workspace shell carries cyan/periwinkle light, but no imagery or motion sits behind reading content. The conversation marker uses `liquid-glass-react@1.1.1` only as an aria-hidden, pointer-inert backdrop. It has no shader mode or elasticity. Firefox/Safari retain the frosted version; reduced-motion and no-backdrop-filter modes use a plain backing. The landing preview unfolds once through a short translation and shadow transition.

Prompt starters use a small React Bits SpotlightCard adaptation: a pointer-positioned CSS highlight with no animation dependency, global pointer listener, or idle rendering loop. Keyboard focus has an equally visible outline; coarse pointers and reduced motion do not track the light.

## Shapes

Controls use gently rounded corners. Panels are broader but controlled. Pills identify compact navigation, hero actions, and status chips; the large preview has a more generous outer frame. Icons share a restrained line style and blue color role.

## Components

- **Primary actions:** Opaque, clearly labeled, with a darker hover state in light mode and a lighter hover state in dark mode. The landing's main action is ice-white against the sky.
- **Fields:** Opaque surfaces, visible labels, clear borders, and a two-pixel focus outline. The composer keeps “Your question” visible rather than relying on placeholder text.
- **Navigation:** Floating glass on the landing; a blue-tinted shell and restrained refractive marker in the product. Mobile landing navigation closes on Escape and restores focus to its trigger.
- **Source rail:** Upload, selection, search, sorting, and per-document actions stay together. Filenames open originals. Study actions disclose into a compact two-column grid. The mobile drawer contains focus, dismisses on Escape, and restores its trigger; the desktop rail is non-modal and releases containment at 1280px. Deletion uses a native modal dialog portaled to the document body, outside the transformed drawer, with Cancel initially focused and focus restored on dismissal.
- **Study tools and dialogs:** Use shared theme colors, opaque panels, consistent corner shapes, and readable content. Preserve loading, disabled, error, and selected states.
- **Theme control:** Remains directly available on landing, sign-in, onboarding, and workspace screens.

## Do's and Don'ts

### Do:
- **Do** use shared semantic color and font properties in product UI.
- **Do** preserve explicit source selection and the relationship between selected material and answers.
- **Do** label illustrative product previews clearly.
- **Do** keep both themes, keyboard focus, and reduced motion usable.

### Don't:
- **Don't** put liquid glass behind long-form reading or form content.
- **Don't** use decorative gradients, glows, or motion to compete with study material.
- **Don't** use mono type as a generic technical decoration.
- **Don't** copy reference-site branding or assets; cloud provenance is recorded in `public/images/glacier-sky.webp.json`.

## Reference components and licensing

- [React Bits Spotlight Card](https://reactbits.dev/components/spotlight-card): adapted from [upstream TypeScript source](https://github.com/DavidHDev/react-bits/blob/main/src/ts-default/Components/SpotlightCard/SpotlightCard.tsx). Source notice and the full MIT + Commons Clause condition are retained in `src/components/reactbits.LICENSE.txt`. Product use is allowed; standalone component resale/redistribution is restricted. This implementation is part of Acadira, not a component pack.
- [React Bits Glass Surface](https://reactbits.dev/components/glass-surface) and [Magnet](https://reactbits.dev/animations/magnet) were reviewed, not bundled: the former duplicates the requested glass library, while magnetic controls and continuous WebGL backgrounds compete with study tasks.
- [rdev/liquid-glass-react](https://github.com/rdev/liquid-glass-react): MIT, pinned to 1.1.1, React 19-compatible, no runtime dependencies. Its SVG refraction is progressive enhancement; browser support does not determine access to any action. The dependency's license ships with its package. No glass component owns click handlers.
