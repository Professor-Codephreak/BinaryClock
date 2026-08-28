# Technical Reference

How `<binary-clock>` and `<binary-converter>` are built, and why. Companion
documents: [WORDPRESS.md](WORDPRESS.md) for embedding, [README.md](README.md)
for the user-facing API, [faq.html](faq.html) for readers.

---

## 1. Design constraints

Both widgets are written to the same brief, and every structural decision below
follows from it:

1. **One script tag, no build step, no dependencies.** A `<script>` and an
   element. Nothing to compile, install, or configure.
2. **Immune to the host page, and harmless to it.** Dropped into a CMS whose CSS
   and JavaScript are unknown and possibly hostile.
3. **Everything scales from one number.** A widget that can be resized by
   dragging cannot have fixed pixel dimensions anywhere inside it.
4. **State survives a reload**, per instance, without a server.

---

## 2. Custom elements + shadow DOM

Each widget is a custom element whose entire interior lives in an open shadow
root:

```js
class BinaryClockElement extends HTMLElement {
    constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = TEMPLATE;
        root.adoptedStyleSheets = [sharedSheet];   // one CSSStyleSheet for all instances
    }
}
customElements.define('binary-clock', BinaryClockElement);
```

The shadow boundary is what makes constraint 2 achievable: a WordPress theme's
`p { margin: 2em }` or `* { box-sizing: content-box }` cannot reach inside, and
the widget's own styles cannot leak out. `adoptedStyleSheets` shares a single
parsed stylesheet across every instance on the page, with a `<style>` tag
fallback for browsers that lack constructable stylesheets.

The font is the one thing that *must* live outside the shadow root: `@font-face`
resolution is document-scoped, so `ensureFontLoaded()` injects the VT323 link
into `document.head` once, guarded by id. Absent a network, the stack falls back
to `'Courier New', monospace`.

---

## 3. One number scales everything

The host carries `--base-font-size` (default 28.8 px) and **every interior
dimension is expressed in `em`** — padding, borders, gaps, glow radii, even the
seconds bar's height:

```css
.clock-face { padding: 0.868em; border: 0.069em solid var(--_c); min-width: 13.89em; }
```

Resizing is therefore a single property write:

```js
_applyBase() { this.style.setProperty('--base-font-size', `${this._base}px`); }
```

No layout recalculation, no per-element maths, and the widget stays visually
proportionate from 12 px to 64 px. The odd-looking constants (`0.868em`) are the
original pixel design divided by the base — deliberate, so the default rendering
is byte-identical to the pre-`em` version.

---

## 4. Time rendering

### 4.1 Bit cells

A bit string is not written as text. Each character becomes its own `<span>`,
classed by what it is:

```js
function bitCells(str) {
    return [...str].map(ch => ({ ch, cls: BIT_CLASS[ch] || 'bit sep' }));
}
```

`renderCells()` then reconciles against the existing spans, rebuilding the
structure only when the cell *count* changes, and touching `textContent` /
`className` only when they differ. Two consequences: bit flips animate via CSS
transitions (the DOM node persists, so the browser has something to transition),
and a per-second update mutates a handful of properties rather than reflowing a
text node.

Cells come in four kinds: `on` (a `1`), `off` (a `0`), `sep` (`:` and spaces),
and `aux` (dim annotations — AM/PM, `+1` day markers, block age). The `0`s and
`1`s are deliberately identical in colour and glow, differing only in glyph;
`--binary-clock-zero-color` exists for anyone who wants the recessive-zero LED
look back.

### 4.2 Byte alignment

Standard binary renders H, M, and S each as one **8-bit byte**:

```
15:08:26  →  H: 00001111   M: 00001000   S: 00011010
```

Equal widths across the three rows keep the place-value columns aligned without
padding hacks, and the same width is used for the world-clock rows and the
blocktime `T:` row, so the whole instrument speaks in bytes. The date row keeps
field-sized encodings (11-bit year, 4-bit month, 5-bit day) because those are
dates, not bytes.

BCD renders each decimal digit as its own nibble (`22` → `0010 0010`), which is
what hardware binary clocks do and why the two modes look so different.

### 4.3 Drift-free ticking

```js
_tick() {
    this._updateClock();
    const delay = 1000 - (Date.now() % 1000) + 5;   // re-aim at the next boundary
    this._timer = setTimeout(() => this._tick(), delay);
}
```

`setInterval(1000)` accumulates drift and eventually skips a displayed second.
Re-computing the delay from the wall clock each tick self-corrects, and the +5 ms
lands safely *after* the boundary rather than racing it. `visibilitychange`
forces a redraw when a backgrounded tab returns, since browsers throttle timers.

---

## 5. Interaction

A single pointer-event state machine covers move, tilt, and resize, and the
gesture is chosen by **where** the press lands and **how long** it is held:

| Gesture | Result |
| :--- | :--- |
| Drag | Move |
| Press-and-hold ~0.4 s in the centre, then drag | Tilt on axis |
| Press-and-hold ~0.4 s in the outer 18 % band | Grab for deliberate drag-and-drop |
| Shift-drag / right-drag / top-left grip | Tilt |
| Bottom-right grip | Resize |
| Double-click | Snap back to the frontal view |

Notes on the details that matter:

* **A 5 px threshold** separates a click from a drag, so the toggle buttons never
  fight the drag handler.
* **Buttons, inputs, selects and textareas are excluded** from drag initiation by
  inspecting `e.composedPath()` — the shadow boundary means `e.target` alone
  would not tell you.
* **Tilt is clamped to ±80°** on both axes. At 90° a flat panel is edge-on and
  vanishes; stopping short keeps the widget on screen in every orientation. (An
  earlier build allowed full rotation and shipped a back face; the clamp made the
  back face unreachable, so it was removed.)
* **`setPointerCapture`** keeps a drag alive when the pointer leaves the element.
* The widget re-clamps into the viewport on window `resize`.

---

## 6. Landing mode

`dock="right"` turns the clock into a page's opening feature: centred on
arrival, tucked into a margin once the reader starts reading. The design notes
that matter:

* **The landing position is not the viewport centre.** It centres in the space
  *below* `landing-top` (default 96 px), so a page heading is never overlapped.
* **Position and size move together.** The transition rides on `left`, `top`,
  and `font-size` — the last one works because `font-size: var(--base-font-size)`,
  so changing the custom property animates the whole widget (§3). The target
  geometry is computed by scaling the current measurement by
  `targetBase / currentBase` rather than waiting a frame, so the widget aims at
  where it will end up rather than where it currently is.
* **Hysteresis, not a bare threshold.** Docking triggers at the threshold;
  undocking needs 40 px more travel back. A single threshold makes a trackpad
  nudge at the boundary oscillate the widget.
* **Scroll work is rAF-throttled** and the listener is `passive`, so it cannot
  make the page's scrolling janky.
* **The reader outranks the author, permanently.** The first drag or resize sets
  `_userPlaced`, removes the scroll listener, and persists the takeover — on
  every later visit the clock stays where they left it and never docks again.
* **Arriving mid-page docks immediately** (the listener fires once on connect)
  rather than animating from a landing spot the reader never saw.
* `prefers-reduced-motion` drops the transition entirely.

## 7. Persistence

Per instance, keyed by `storage-key`:

```
binary-clock:v1:<key>       {x, y, base, rotX, rotY, displayMode, hourMode,
                             dateMode, theme, analog, alarm, alarmArmed,
                             sound, soundName, timerEnd, timerDuration,
                             swElapsed, swStart, laps, timezones, placed}
binary-converter:v1:<key>   {x, y, base, mode, theme}
IndexedDB binary-clock/sounds[<key>]   {name, type, blob}   — the picked alarm file
```

* **A picked alarm sound lives in IndexedDB**, not localStorage: an MP3 is
  megabytes, localStorage is ~5 MB in total and string-only. localStorage keeps
  only the choice (`sound: 'file'`) and the file name, so the dropdown can show
  the name immediately while the blob is fetched asynchronously; if the blob is
  gone (cleared site data, `no-persist`), the choice degrades to the tone.

* **Saved state beats attributes.** Attributes are first-run defaults; once a
  reader has touched the widget, their choices win. To force a new default on
  returning readers, change the `storage-key`.
* **Mid-drag writes are debounced** (~200 ms); mode toggles and drag-end save
  immediately; `disconnectedCallback` flushes a pending save.
* **Time-based state is epoch-based**, so a running stopwatch keeps counting
  across a reload and a countdown resumes only if its deadline is still ahead.
* Every read is validated and clamped before use — a hand-edited or
  version-skewed entry degrades to defaults rather than throwing.
* `no-persist` opts out entirely.

---

## 8. Guarding against prose mentions

Writing `the <binary-clock> Web Component` in a CMS field without escaping the
angle brackets does not print a tag name — the browser builds a live element,
and a floating clock appears mid-sentence. `_isProseMention()` skips an instance
when **all** of the following hold:

1. it has no attributes at all,
2. it sits inline in a parent carrying ≥ 24 characters of text, and
3. it is **not** the only clock on the page.

The third condition is what makes the heuristic safe: a page that means to show a
clock always still shows one. The verdict defers to `DOMContentLoaded` when the
document is still parsing, because a prose mention can upgrade before the real
embed further down the page has been parsed — the count test would otherwise run
too early. A console warning names the cause and the fix.

---

## 9. Living in someone else's page

Lessons the widgets encode, applicable to any embeddable component:

* **Own your stacking context**, and let it be overridden: `--binary-clock-z`
  defaults to 2147483000, not `2147483647`, leaving room above.
* **`touch-action: none`** on the host, or mobile scrolling steals your drags.
* **Never let a host-page call sit on the path to releasing your own state.**
  The companion converter learned this the hard way: a theme's jQuery threw
  inside `term.scrollToBottom()`, killing a completion callback and latching the
  terminal busy forever.
* **Feature-detect, never assume**: `Intl.supportedValuesOf`, constructable
  stylesheets, `navigator.vibrate`, `AudioContext`, and `localStorage` are each
  wrapped or fallen back on.
* **Network work only while visible.** The blocktime panel polls only when it is
  open *and* the tab is visible.

---

## 10. The converter widget

`<binary-converter>` shares the clock's visual language and theme variables, and
adds two things of its own:

* **UTF-8 correctness.** Encoding goes through `TextEncoder`, so every group is
  exactly 8 bits even for non-ASCII (`€` → 3 bytes) and round-trips cleanly. The
  Python CLIs in the binarytotext repo encode per code point instead, which is
  exact for U+0000–U+00FF and breaks the 8-bit rule above it.
* **Round-trip in one click.** `SWAP` feeds the previous result back into the
  input, so encode→decode is a single button.

Decoding is forgiving about whitespace and strict about bits. Segments are split
on any whitespace; if every segment is a whole number of bytes (8, 16, 24 … bits)
each is chunked; otherwise, if the *total* is a whole number of bytes, the stream
is rejoined end to end — which is what rows copied out of the opening image
need, since the field wraps mid-byte — and the count line says so. Only when
neither holds does it fail, naming the offending segment and its length.

Bytes are decoded as UTF-8 with `fatal: true`; on failure they are read one byte
per character (Latin-1). That is exactly the per-code-point dialect of the
Python CLIs for U+0080–U+00FF, so `11101001` comes back as `é` rather than
U+FFFD, and the count line flags `Latin-1` so the reader knows which agreement
was in force.

* **The result is tracked, not scraped.** `_result` holds the conversion; the
  output element also shows placeholders and error text. Reading the result
  back from the DOM is how SWAP once fed *binary appears here* into the input.
* **SAVE writes exactly the result** — no trailing newline — as a Blob download
  named `<binary|text>-YYYYMMDD-HHMMSS.txt` (local time), so
  OPEN → SAVE → OPEN is byte-for-byte. OPEN (button or file drop) reads the
  file with `File.text()`, capped at 1 MiB, and switches to `BIN→TXT` when the
  content is nothing but bits and whitespace.
* **COPY degrades in steps**: Clipboard API → `execCommand('copy')` on a
  hidden textarea → select the output and label the button `SEL`, so a
  non-secure origin still gets the text into the clipboard with one more key.
* Output wraps with `overflow-wrap: anywhere` and `word-break: normal`, so lines
  break between bytes and never inside one.

---

## 11. Analog dial

`ANA` swaps the H/M/S rows and seconds bar for an inline SVG in a 100×100
viewBox: 60 ticks and 12 numerals built once in the constructor, three hands
rotated with `transform="rotate(deg 50 50)"` from the same per-second tick that
drives the rows. The minute and hour hands creep (`m·6 + s·0.1`, `h·30 + m·0.5`)
like a movement; the second hand steps. Numerals follow the display mode —
4-bit binary (`0001` … `1100`) in BIN/BCD, decimal in DEC, Roman in XII (with
the horological `IIII`) — so the dial teaches the same table the rows do. A
12-hour dial loses AM/PM, so a dim annotation under the pivot gives it back:
`AM`/`PM` in 12-hour mode; in 24-hour mode the hour as an 8-bit byte, `22h`, or
`XXII`. The dial is a toggle (`analog`), orthogonal to the numeral system; the
1.0-era `display-mode="analog"` is mapped to `time` + `analog` on load.

XII itself is a numeral system for the rows — `XXII:XXXVII:X` — with `N`
(medieval *nulla*) where Rome had no zero. World-clock rows follow; blocktime
stays decimal since a block height exceeds `MMMCMXCIX`. Everything is `currentColor`-driven through the
same custom properties, so the dial themes with the face; the second hand
borrows the amber sign-bit colour.

---

## 12. Alarm sound

Three sources, selected in the `S:` row and persisted as `sound`:

| Source | What it is | Played by |
| :--- | :--- | :--- |
| `tone` | Built-in terminal double beep | Web Audio oscillator, no asset |
| `file` | An audio file the reader picked | `<audio>` on a `blob:` URL, looping |
| `url` | The `sound` attribute | `<audio>` on that URL, looping |

`FILE` opens the OS file dialog through a hidden `<input type="file">` accepting
`.ogg .oga .opus .wav .mp3 .mp4 .m4a .aac .flac .webm`. A pick is refused — the
button flashes `ERR` with the reason in its tooltip — when it is over 20 MiB or
`canPlayType()` says the browser cannot decode it; otherwise it is stored in
IndexedDB and selected. **No transcoding is involved**: the browser's media
pipeline decodes every listed container natively, and an `.mp4` plays its audio
track. ffmpeg has no place in a static page and is not needed.

Ringing calls `_startSound()`: the chosen source plays through a fresh
`Audio` element with `loop = true`, and the promise from `play()` decides the
outcome. Any failure — decode error, unreachable URL, autoplay refused — starts
the tone instead, so an alarm is never silent because an asset was. `TEST`
plays the selection for three seconds through the same path (without looping)
and, being a user gesture, is also what unlocks audio for an alarm that fires
while nobody is touching the page. Dismissing pauses the element and drops its
`src`; the `blob:` URL for a picked file is created on demand and revoked when
the file is replaced or cleared.

---

## 13. Blocktime

The `BLK` panel reads `eth_getBlockByNumber("latest")` from public JSON-RPC
endpoints, trying each in turn and sticking with whichever answers
(`rpc` attribute overrides the list). It renders three rows: head block height,
that block's timestamp expressed as clock time with a `+Ns` age annotation, and
the live Unix epoch — all in the clock's active encoding, as 32-bit words in
binary modes. Polling runs at 12 s only while the panel is open and the tab is
visible, and a fetch failure leaves the rows dim while the epoch keeps ticking.

---

## 14. Testing

Behaviour is verified by driving a real browser rather than unit-testing
internals, because the interesting failures are integration failures. Regressions
worth keeping covered:

1. **Encoding accuracy** — all 24 hours in standard binary and BCD, in both hour
   formats, against independently computed expectations, plus live rows against
   wall-clock time.
2. **Gesture separation** — a quick drag moves without tilting; a centre hold
   tilts without moving; an edge hold engages the grab before any motion.
3. **Tilt clamping** — a 500 px drag pins rotation at exactly ±80°.
4. **Persistence** — a chosen tilt survives a reload; the legacy default is
   migrated.
5. **Prose guard** — with the real page's element ordering (script tag *between*
   the two clocks), the phantom is suppressed and the real clock renders.
6. **Landing mode** — lands centred below the heading allowance; docks to the
   margin at `dock-scale` on scroll; returns on scroll back; and a dragged clock
   ignores scrolling from then on.
7. **Converter** — Hello round-trip, unbroken-stream and mid-byte-wrapped
   decoding, error reporting, UTF-8 and Latin-1 decoding, SWAP on an empty
   widget, SAVE's file name and exact content, COPY, OPEN by input and by drop,
   bytes never split across lines, drag-by-frame without disturbing the textarea.
8. **Analog dial** — hand angles against the wall clock, numerals per display
   mode, the annotation per hour mode, persistence of `analog`.
9. **Alarm sound** — TONE beeps; a picked WAV is selected, plays on TEST,
   loops when a countdown fires, survives a reload from IndexedDB; a `.txt` is
   refused; a dead `sound` URL falls back to the tone; a live one plays.
