# Acadira Glacier Glass logo

Source: user-supplied `Acadira_Glacier_Glass_Logo_Kit.zip`.
The four original kit files here, including `acadira-glass-app-icon.png`, are byte-for-byte
copies from that kit. The preview PNG is not shipped.

`acadira-glass-logo.svg` contains the supplied symbol and serif lettering
converted to paths (no font required). Use it in public and account branding.
`acadira-glass-icon.svg` is the unframed symbol for constrained UI;
`acadira-glass-app-icon.svg` and its original PNG are the supplied app tile.
The original assets are preserved without filtering or redrawing.

`acadira-glass-logo-night.svg` is a legibility derivative: only the lettering
group's fill changes from the kit's `#4368AA` to Glacier Night's existing
action color, `#8CAEFF`. All paths, gradients, symbol colors and dimensions
remain identical. `BrandLogo` selects the derivative with the app's `.dark`
theme class, not the operating system preference.

`../favicon.svg`, `../favicon-light.svg`, and `../favicon-dark.svg` are identical
copies of the kit's simplified `acadira-glass-favicon.svg`. The latter two
preserve existing asset URLs; `index.html` uses `favicon.svg`.

SVGs were inspected before use: vector shapes, gradients and local clip paths
only; no scripts, event handlers, external references, or embedded images.
