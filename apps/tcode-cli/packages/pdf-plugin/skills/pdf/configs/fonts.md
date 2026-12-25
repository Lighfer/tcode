# Font System

## Font Stacks (by pipeline)

### Creative Pipeline (Playwright / HTML)

Creative rendering is offline: `design_engine.py` emits local font stacks without remote requests, and `html2pdf-next.js` / `html2poster.js` block non-local resources. HTML must not request Google Fonts or any other CDN. Use fonts already installed on the user's machine (or prepared offline by the administrator) through CSS `font-family` / local `@font-face`:

```css
font-family: "Inter", "Noto Sans SC", "Helvetica Neue", "Apple Color Emoji", "Segoe UI Emoji", sans-serif;
```

Do not add `<link>` tags or CSS `@import` rules pointing at online font services; the offline render policy aborts those requests and text falls back unpredictably.

#### Variable Font (for Tension Typesetting)

When `tension_score` is used on `Glass_Canvas` and a local **Inter Variable** font is installed, the engine can use `font-variation-settings: 'wght' <value>` for continuous weight interpolation (100–900). When no local variable font is available, keep the installed static weights; do not fetch fonts from the network.

This enables smooth, non-discrete weight transitions only with a locally available variable font.

| Variable | Stack | Usage |
|----------|-------|-------|
| `--font-sans` | Inter, Noto Sans SC, Helvetica Neue, Apple Color Emoji, Segoe UI Emoji, sans-serif | Body text, UI elements, stats |
| `--font-serif` | Playfair Display, Noto Serif SC, Cormorant Garamond, Apple Color Emoji, serif | Hero text, editorial headlines |
| `--font-mono` | SF Mono, Consolas, Apple Color Emoji, monospace | Floating meta, timestamps, codes |

### Report Pipeline (ReportLab)

ReportLab requires registered fonts. CJK support via `UniSong` / `UniHei` (built into reportlab.lib.fonts):

```python
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))  # Song-ti (serif-like)
# Use 'STSong-Light' for body, headings
```

> **⚠️ ReportLab CANNOT render emoji.** If content has emoji, route to Creative pipeline.

### Academic Pipeline (Tectonic / LaTeX)

CJK support via `ctex` package:
```latex
\usepackage{ctex}  % Auto-selects appropriate CJK fonts
```

For manual font selection:
```latex
\setCJKmainfont{Noto Serif CJK SC}
\setCJKsansfont{Noto Sans CJK SC}
```

> **⚠️ LaTeX silently drops emoji characters.** If content has emoji, route to Creative pipeline.

## Emoji Font Fallback

All Creative pipeline font stacks include emoji fallback:
- **macOS**: `Apple Color Emoji` (system default, full color emoji)
- **Windows**: `Segoe UI Emoji`
- **Linux**: `Noto Color Emoji` (must already be installed locally; if missing, report the missing emoji font and continue without installing it)

Chromium (used by Playwright) on macOS renders emoji natively — no extra configuration needed.

## CJK Font Weight Guide

| Weight Value | Inter Equivalent | Noto Sans SC Name | Usage |
|-------------|------------------|-------------------|-------|
| 300 | Light | Light | Subtitles, captions, meta text |
| 400 | Regular | Regular | Body text |
| 500 | Medium | Medium | Semi-emphasis |
| 700 | Bold | Bold | Headlines, emphasis |
| 900 | Black | Black | Hero text, stat numbers |

> **Tip**: Noto Sans SC weights 300–900 cover most use cases. Use locally installed Noto Sans SC 400 and 700 when available, with the fallback stack above when not.

## Font Size Scale

Recommended type scale (base: 16px body):

| Role | Size | Weight | Line-Height |
|------|------|--------|-------------|
| Page Ghost Number | 240px | 900 | 1.0 |
| Hero (large) | clamp(48px, 10vw, 110px) | 900 | 0.88 |
| Hero (serif thin) | clamp(48px, 10vw, 110px) | 100 | 0.88 |
| Stat Number | clamp(32px, 5vw, 56px) | 900 | 0.9 |
| Section Title | 24px | 800 | 1.2 |
| Subsection | 20px | 700 | 1.3 |
| Body | 16px | 400 | 1.6–1.7 |
| Caption | 14px | 400 | 1.5 |
| Floating Meta | 10px | 400 (mono) | 1.4 |
| Stat Label | 11px | 400 | 1.2 |
