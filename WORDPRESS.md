# Embedding in WordPress

How to put `<binary-clock>` and `<binary-converter>` into a WordPress post — and
the Text ↔ Binary terminal from the companion
[binarytotext](https://github.com/Professor-Codephreak/binarytotext) repo
alongside them. Why the markup is shaped the way it is, and what to check when
it misbehaves.

Reference installation:
[Professor Codephreak Does It Again — a Binary Clock and a Text ↔ Binary Converter](https://rage.pythai.net/professor-codephreak-binary-clock-binarytotext/)
(post 1408 on rage.pythai.net).

---

## 1. The short version

One **Custom HTML** block. No plugin, no theme edit, no upload, no build step:

```html
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@main/binary-clock.js"></script>
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@main/binary-converter.js"></script>
<binary-clock storage-key="my-post" scale="37" dock="right"></binary-clock>
<binary-converter storage-key="my-post" scale="16" x="24" y="420"></binary-converter>
```

Both widgets are `position: fixed`, so they float above the article and the
block can live anywhere in the post.

`dock="right"` is **landing mode**: the clock arrives centred as the page's
opening feature — below an allowance for your heading — then glides into the
right margin at a small size once the reader scrolls into the article, so the
text is never covered (§3.2). Drop `dock` for a clock that simply sits where it
is placed. Everything below explains the choices.

---

## 2. How it loads

### 2.1 jsDelivr serves GitHub directly

```
https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@<ref>/binary-clock.js
```

`<ref>` is a branch (`main`), tag, or commit SHA. The file your readers run is
the file in the repository — no Media Library copy to keep in sync.

### 2.2 Script order does not matter

`<binary-clock>` and `<binary-converter>` are Web Components. The browser
upgrades matching elements whenever the definition arrives, so the script may
come before or after the elements. (This is the opposite of the binarytotext
terminal, which *requires* its container to exist first — see §6.)

### 2.3 Nothing else is required

No stylesheet: the widgets carry their styles inside a shadow root. The VT323
font is injected into `<head>` automatically, with a monospace fallback offline.

---

## 3. Choosing attributes

| Attribute | Values | Notes |
| :--- | :--- | :--- |
| `storage-key` | any string | **Set it.** Namespaces saved position/size/modes per page. |
| `scale` | 12–64 | Base font size in px. **Omit for the regular size**; `16` is deliberately small. |
| `x`, `y` | px | Initial position. Omit to centre. |
| `display-mode` | `binary` \| `bcd` \| `time` | Initial encoding |
| `hour-mode` | `24` \| `12` | Initial hour format |
| `date-mode` | `binary` \| `human` | Initial date row |
| `theme` | `dark` \| `light` | Matches your post's palette |
| `timezones` | comma-separated IANA | Pre-populate the world clock |
| `alarm` | `HH:MM` | Set and arm |
| `sound` | URL | An audio file (`.ogg` `.wav` `.mp3` `.mp4`/`.m4a`) the alarm rings with — upload it to the Media Library and paste its URL. Readers can still pick their own file with `FILE` |
| `analog` | boolean | Start on the analog dial (`ANA`) instead of the binary rows |
| `rpc` | URL | Your own EVM endpoint for the blocktime panel |
| `no-persist` | boolean | Disable `localStorage` |
| `dock` | `right` \| `left` | Landing mode: centred on arrival, docked to that margin once the reader scrolls (§3.2) |
| `landing-top` | px | Heading allowance above the landing position (default 96) |
| `dock-scale` | px | Size while docked (default 16) |
| `dock-at` | px | Scroll depth that triggers docking (default 35% of viewport height) |
| `landing-align` | `center` \| `top` | Landing clock centred below `landing-top` (default) or pinned at it |
| `landing-match` | CSS selector | Size to and centre over that element (a logo) |
| `dock-margin` | px | Gap from the docked edge / top (default 24) |

The converter takes `storage-key`, `mode` (`text2bin` | `bin2text`), `theme`,
`x`, `y`, `scale`, `no-persist`.

### 3.1 Saved state beats attributes

Attributes are **first-run defaults**. Once a reader moves, resizes, or retoggles
a widget, their `localStorage` entry wins on every later visit. So if you change
`scale="16"` to the regular size and still see a small clock, that is your own
saved state, not a broken embed. To push a new default to returning readers,
change the `storage-key` as well:

```html
<binary-clock storage-key="my-post-2"></binary-clock>
```

### 3.2 Landing mode — centred on arrival, out of the way while reading

For a post where the clock is the opening feature:

```html
<binary-clock storage-key="my-post" scale="37" dock="right"
              landing-top="96" dock-scale="16"></binary-clock>
```

The clock arrives centred — in the space *below* `landing-top`, so your page
heading is never covered — and glides into the right margin at `dock-scale`
once the reader scrolls into the article. Scrolling back to the top brings it
home. The first time the reader drags or resizes it, docking switches off for
good: their placement outranks yours, and that choice persists.

Or let it measure the logo itself and sit right on it, 12 px from the top
(this is what the reference post does):

```html
<binary-clock storage-key="my-post" dock="right" landing-align="top" landing-top="12"
              landing-match=".custom-logo" dock-margin="12" dock-at="40"></binary-clock>
```

`landing-match` takes any CSS selector (`.custom-logo` is what WordPress gives
a Customizer logo); `landing-align="top"` pins the clock at `landing-top` instead
of centring it below; `dock-at="40"` docks on the first scroll.

Match the clock to a logo or hero image by width: the widget is roughly
`13.9 × scale` px wide, so `scale="37"` ≈ 512 px. Lean into the translucent face
with an inline custom property if it sits over imagery:

```html
<binary-clock … style="--binary-clock-bg: rgba(0,20,0,0.55)"></binary-clock>
```

### 3.3 One clock is enough

A second `<binary-clock>` renders a second floating widget showing the same time
at a different size. Both are `position: fixed`, so the extra one follows the
reader down the page and tends to park itself on top of whatever they are trying
to read. If you want a second widget beside the clock, make it the converter —
it does something the clock doesn't.

---

## 4. Adding the terminal converter

The binarytotext terminal is a different kind of embed: not a Web Component, but
a script that attaches [xterm.js](https://xtermjs.org/) to a container you
provide.

```html
<div style="border:2px solid #00ff00;border-radius:5px;box-shadow:0 0 15px rgba(0,255,0,.5);padding:8px;margin:1.5em 0;">
  <div style="font-family:'Courier New',monospace;color:#00ff00;text-align:center;margin:0 0 6px;font-size:.95em;">
    Text ↔ Binary Converter — type <code style="color:#aaffaa">help</code> · click inside to focus
  </div>
  <div id="xterm-container" style="width:100%;height:360px;"></div>
</div>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css">
<script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js"></script>
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/binarytotext@main/script.js"></script>
```

Three rules for this one:

1. **Order is fixed** — container, then xterm.js, then `script.js`. The script
   runs on load and needs both the global `Terminal` and the container element to
   exist already.
2. **`id="xterm-container"` exactly**, and only one per page.
3. **Give the container a height**, or it collapses to nothing.

A **COPY** button injects itself into the terminal's top-right after the first
conversion; `copy` does the same from the keyboard.

### 4.1 Which converter should I use?

| | `<binary-converter>` (this repo) | terminal (binarytotext) |
| :--- | :--- | :--- |
| Interface | Floating widget, SWAP toggle | Command line: `text2bin`, `bin2text` |
| Dependencies | None | xterm.js |
| Markup | One element | Container + 2 scripts, ordered |
| Mobile | Works with soft keyboards | `term.onKey` may not receive soft-keyboard input |
| Unicode | UTF-8 clean (`€` → 3 bytes) | Per code point; exact for U+0000–U+00FF |

The reference post carries both, plus a plain two-textarea fallback for phones.

---

## 5. A Year 2038 teaching embed

The `BLK` panel's `U:` row is the Unix epoch rendered as the exact signed 32-bit
word that overflows at 03:14:07 UTC on 19 January 2038, with bit 31 — the sign
bit the problem consumes — drawn in amber and the remaining headroom counted
beside it. For a post about Y2038, that makes the clock an instrument rather
than an illustration: the reader watches the word fill up.

```html
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@main/binary-clock.js"></script>
<binary-clock storage-key="y2038-post" scale="37" dock="right"
              style="--binary-clock-sign-color:#ffcc33"></binary-clock>
```

Tell readers to press **`BLK`**. Pair it with the terminal (§4) and one line of
prose — "type `epoch`" — and they get the count, the 32-bit word, the sign bit,
the exact overflow moment, the wrap back to 1901, and the one-line fix, without
leaving the article.

Two presentational notes:

* `--binary-clock-sign-color` themes the sign bit; amber by default so it reads
  as a warning against the green field.
* Switching the clock to `DEC` shows the same instant as an unremarkable
  ten-digit number. That contrast — invisible in base 10, obvious in base 2 — is
  the point of the embed, and worth a sentence in the post.

The narrative and the research note live in the
[README](README.md#the-year-2038-problem-on-the-face-of-the-clock); the API is
`clock.y2038` → `{epoch, signBit, secondsLeft, overflowAt, wrapsTo}`.

---

## 6. WordPress-specific gotchas

### 6.1 `unfiltered_html`

Only administrators (and editors on single-site installs) can save raw
`<script>` tags in post content. For authors and contributors, KSES strips them
on save: the editor preview looks right, the published page is inert. Symptom:
the elements are in the page source, nothing happens.

### 6.2 `wpautop`

WordPress inserts `<p>`/`<br>` into content. Keep the tags on their own lines
with **no blank lines between them** inside the Custom HTML block; a blank line
is what invites paragraph wrapping.

### 6.3 Unescaped tag names in prose — including the excerpt

This, in the body **or the excerpt**:

```
a 3D <binary-clock> Web Component
```

is not a printed tag name. The browser builds a real element from it, and once
the script has loaded, an unattributed floating clock appears in the middle of
your sentence. It is `position: fixed`, so it then follows readers around the
page and covers whatever is beneath it. Escape it:

```
a 3D &lt;binary-clock&gt; Web Component
```

The excerpt is the easy one to miss: many themes render it as HTML in an intro
block, and you never see it in the body editor.

`binary-clock.js` defends against this — an attribute-less instance sitting
inline among prose is skipped when another clock exists on the page, with a
console warning naming the cause (TECHNICAL.md §7) — but escaping is the real
fix.

### 6.4 Branch caching, and why to pin

jsDelivr caches branch refs (`@main`) with a long `s-maxage`. A push can take
hours to reach readers, and purging is best-effort. For anything you want
current — or simply stable — **pin a commit SHA**:

```html
<script src="https://cdn.jsdelivr.net/gh/Professor-Codephreak/BinaryClock@5e8e2b7/binary-clock.js"></script>
```

A pinned URL is a fresh cache key, served immediately, and your published page
can never change because someone pushed to `main`. Pinning is the difference
between "a live embed" and "an embed that changes under you".

### 6.5 Theme JavaScript

Host themes run their own handlers alongside the widgets. Anything unexplained —
a widget that stops responding, a console error you didn't cause — is worth
checking against the console before assuming the embed is wrong.

---

## 7. Verifying an install

In the browser console on the published page:

```js
document.querySelectorAll('binary-clock').length       // expect 1
document.querySelectorAll('binary-converter').length   // expect 0 or 1
document.querySelector('binary-clock').scale           // 28.8 = regular size
document.querySelectorAll('#xterm-container').length   // expect 1 if using the terminal
```

Visually: exactly one clock, ticking; drag it, and it should move and remember
where you left it after a reload.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| No clock at all | Script blocked by KSES, or the CDN URL is wrong | Publish as admin (§6.1); check the console |
| Two clocks | A duplicate element, or an unescaped tag name in body/excerpt | Remove the duplicate; escape the prose mention (§6.3) |
| Clock is small | `scale="16"`, or a saved size in `localStorage` | Drop `scale`; bump `storage-key` (§3.1) |
| Attribute changes do nothing | Saved state wins | Bump `storage-key` |
| Clock covers the article | Expected of a `position: fixed` widget | Drag it aside — the position persists; or set `x`/`y` |
| Terminal box empty | Wrong order, missing/duplicate container, or no height | See §4 |
| Update not visible | jsDelivr branch cache | Pin the SHA (§6.4) |
| Clock vanishes when tilted far | Pre-2026 build without the ±80° clamp | Update |

---

## 9. Self-hosting

Upload the scripts to the Media Library or a child theme and point `src` at
them:

```html
<script src="/wp-content/uploads/binary-clock.js"></script>
```

You trade CDN caching quirks for re-uploading on each update. WordPress may
reject `.js` uploads depending on configuration; a child theme directory is
usually smoother.
