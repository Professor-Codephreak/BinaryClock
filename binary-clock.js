// binary-clock.js
// <binary-clock> — a self-contained, embeddable binary clock widget.
// Drop this script into any page and add <binary-clock></binary-clock>.
// Drag to move, Shift-drag / right-drag (or top-left grip) to rotate in 3D,
// bottom-right grip to resize. Position, scale, rotation, and display modes
// persist in localStorage per storage-key.
// License: BANKON
'use strict';

(() => {
    if (typeof customElements === 'undefined' || customElements.get('binary-clock')) return;

    // --- Constants for Binary Padding ---
    const YEAR_BITS = 11;
    const MONTH_BITS = 4;
    const DAY_BITS = 5;
    const TIME_STD_BITS = 8; // H/M/S each render as one 8-position byte in standard binary

    // Display modes cycle in this order; 'binary' is the default. The two analog faces are
    // one dial with two numeral sets — 'roman' rings it with XII…XI, 'analog' with 12…11 —
    // so the same toggle that reaches decimal digits also reaches the decimal dial.
    const DISPLAY_MODES = ['binary', 'bcd', 'time', 'roman', 'analog'];
    const DISPLAY_MODE_LABELS = { binary: 'BIN', bcd: 'BCD', time: 'DEC', roman: 'XII', analog: 'ANA' };
    const DISPLAY_MODE_TITLES = {
        binary: 'BIN — standard binary: hours, minutes, and seconds each shown as one 8-bit byte (e.g. 22 = 00010110). Click for BCD.',
        bcd: 'BCD — binary-coded decimal: each decimal digit shown as its own 4-bit group (e.g. 22 = 0010 0010). Click for DEC.',
        time: 'DEC — plain decimal digital readout (e.g. 22). Click for XII (analog, Roman numerals).',
        roman: 'XII — analog dial with Roman numerals. Click for ANA (analog, decimal numerals).',
        analog: 'ANA — analog dial with decimal numerals. Click for BIN (standard binary).'
    };
    const ROMAN_HOURS = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

    /** The analog dial as an SVG string: numeral ring + minute ticks + three hands.
     *  Numerals are placed by trigonometry at build time; only the hands move afterward.
     *  'IIII' follows horological tradition (visual balance against VIII). */
    function analogFaceSVG(roman) {
        const C = 60, R = 54, NR = 44; // viewBox centre, face radius, numeral ring radius
        let ticks = '', nums = '';
        for (let i = 0; i < 60; i++) {
            const a = (i / 60) * 2 * Math.PI;
            const major = i % 5 === 0;
            const r1 = major ? R - 5 : R - 2.5;
            ticks += `<line x1="${(C + r1 * Math.sin(a)).toFixed(2)}" y1="${(C - r1 * Math.cos(a)).toFixed(2)}"`
                   + ` x2="${(C + R * Math.sin(a)).toFixed(2)}" y2="${(C - R * Math.cos(a)).toFixed(2)}"`
                   + ` class="${major ? 'ana-tick-major' : 'ana-tick'}"/>`;
        }
        for (let h = 0; h < 12; h++) {
            const a = (h / 12) * 2 * Math.PI;
            const label = roman ? ROMAN_HOURS[h] : (h === 0 ? '12' : String(h));
            nums += `<text x="${(C + NR * Math.sin(a)).toFixed(2)}" y="${(C - NR * Math.cos(a)).toFixed(2)}"`
                  + ` class="ana-num" text-anchor="middle" dominant-baseline="central">${label}</text>`;
        }
        return `<svg viewBox="0 0 120 120" class="ana-svg" aria-hidden="true">`
             + `<circle cx="${C}" cy="${C}" r="${R + 3}" class="ana-rim"/>`
             + `<circle cx="${C}" cy="${C}" r="${R}" class="ana-face"/>`
             + ticks + nums
             + `<line x1="${C}" y1="${C + 7}" x2="${C}" y2="${C - 26}" class="ana-hand-h"/>`
             + `<line x1="${C}" y1="${C + 9}" x2="${C}" y2="${C - 38}" class="ana-hand-m"/>`
             + `<line x1="${C}" y1="${C + 12}" x2="${C}" y2="${C - 46}" class="ana-hand-s"/>`
             + `<circle cx="${C}" cy="${C}" r="2.4" class="ana-hub"/>`
             + `</svg>`;
    }

    const DATE_MODES = ['binary', 'human'];
    const THEMES = ['dark', 'light'];
    const ALARM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
    const MAX_TIMEZONES = 10;
    const RING_LIMIT_MS = 60000; // auto-dismiss a ringing alarm after a minute
    const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

    // --- Blocktime (BLK panel) ---
    const EPOCH_BITS = 32;        // Unix epoch and block height rendered as 32-bit words
    // The Year 2038 problem: a signed 32-bit Unix time runs out of headroom at
    // 03:14:07 UTC on 19 January 2038, when bit 31 — the sign bit — is claimed
    // by the count and the value wraps to 1901-12-13. The U: row IS that word,
    // so the clock can show the bug arriving rather than describe it.
    const Y2038_LIMIT = 2147483647;   // 0111 1111 ... 1111
    const Y2038_WRAP = -2147483648;   // what a signed 32-bit int reads next
    const BLOCK_POLL_MS = 12000;  // Ethereum block cadence
    const DEFAULT_RPC_URLS = [
        'https://ethereum-rpc.publicnode.com',
        'https://cloudflare-eth.com',
        'https://eth.llamarpc.com'
    ];

    const DEFAULT_BASE = 28.8;   // px; the old 1.8rem at a 16px root
    const MIN_BASE = 12;
    const MAX_BASE = 64;
    const DRAG_THRESHOLD = 5;    // px of movement before a press becomes a drag
    const HOLD_TO_ROTATE_MS = 400; // press-and-hold this long (without moving) commits a gesture
    const EDGE_BAND = 0.18;      // outer fraction of the face where press-and-hold grabs to move

    // --- Landing / dock-on-scroll ---
    // A clock used as a page's opening feature: centred (below the heading) on
    // arrival, then out of the way in a margin once the reader starts reading.
    const DOCK_SIDES = ['right', 'left'];
    const DEFAULT_LANDING_TOP = 96;   // px reserved above the clock for a heading
    const DEFAULT_DOCK_SCALE = 16;    // px base size while docked
    const DEFAULT_DOCK_MARGIN = 24;   // px gap from the docked edge
    const DOCK_HYSTERESIS = 40;       // px of scroll overlap, so a nudge can't flicker it
    const TILT_LIMIT = 80;       // deg, both axes; stops short of edge-on so the face never vanishes
    const INITIAL_ROTATION = { x: 0, y: 0 };   // full frontal view
    const LEGACY_ROTATION = { x: -15, y: 30 }; // old default tilt; migrated to frontal on load
    const ROTATE_SENSITIVITY = 0.4;
    const STORAGE_PREFIX = 'binary-clock:v1:';
    const FONT_LINK_ID = 'binary-clock-font-vt323';

    let autoIndex = 0;

    // --- Font loading (shadow DOM can't host @font-face reliably) ---
    function ensureFontLoaded() {
        if (document.getElementById(FONT_LINK_ID)) return;
        const links = [
            { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
            { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
            { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=VT323&display=swap', id: FONT_LINK_ID }
        ];
        for (const spec of links) {
            const link = document.createElement('link');
            link.rel = spec.rel;
            link.href = spec.href;
            if (spec.crossOrigin) link.crossOrigin = spec.crossOrigin;
            if (spec.id) link.id = spec.id;
            document.head.appendChild(link);
        }
    }

    // All interior dimensions are in em so the whole widget scales off one
    // custom property (--base-font-size) set inline on the host.
    const STYLES = `
        * { box-sizing: border-box; margin: 0; padding: 0; }

        :host {
            --_c: var(--binary-clock-color, #00ff00);
            --_dim: var(--binary-clock-dim-color, #005000);
            --_off: var(--binary-clock-zero-color, var(--_c));
            --_bg: var(--binary-clock-bg, rgba(0, 20, 0, 0.9));
            --_glow: var(--_c);
            --_hi: #aaffaa;
            position: fixed;
            left: 0;
            top: 0;
            z-index: var(--binary-clock-z, 2147483000);
            display: block;
            width: max-content;
            font-size: var(--base-font-size, 28.8px);
            font-family: 'VT323', 'Courier New', monospace;
            color: var(--_c);
            line-height: 1.4;
            perspective: 41.7em;
            perspective-origin: 50% 50%;
            cursor: grab;
            touch-action: none;
            user-select: none;
            -webkit-user-select: none;
        }
        :host(.light) {
            --_c: var(--binary-clock-color-light, #007700);
            --_dim: var(--binary-clock-dim-color-light, #77aa77);
            --_off: var(--binary-clock-zero-color-light, var(--_c));
            --_bg: var(--binary-clock-bg-light, rgba(240, 252, 240, 0.93));
            --_glow: rgba(0, 160, 0, 0.4);
            --_hi: #005500;
        }
        :host([hidden]) { display: none; }
        :host(.dragging) { cursor: grabbing; }

        /* Gliding between the landing spot and the dock. Size rides along
           because font-size resolves from --base-font-size. */
        :host(.docking) {
            transition: left 0.55s cubic-bezier(.4, 0, .2, 1),
                        top 0.55s cubic-bezier(.4, 0, .2, 1),
                        font-size 0.55s cubic-bezier(.4, 0, .2, 1);
        }
        :host(.dragging) { transition: none; }
        @media (prefers-reduced-motion: reduce) {
            :host(.docking) { transition: none; }
        }

        .cube {
            position: relative;
            transform-style: preserve-3d;
            transition: transform 0.5s ease-out;
        }
        :host(.dragging) .cube { transition: none; }

        .clock-face {
            position: relative;
            padding: 0.868em;
            padding-top: 1.563em;
            border: 0.069em solid var(--_c);
            background-color: var(--_bg);
            box-shadow: 0 0 0.52em var(--_glow);
            transform: translateZ(1px);
            backface-visibility: hidden;
            min-width: 13.89em;
            transition: box-shadow 0.25s ease-out;
        }
        :host(.dragging-move) .clock-face { box-shadow: 0 0 0.9em var(--_glow); }

        .toggle-container {
            position: absolute;
            top: 0.278em;
            right: 0.278em;
            z-index: 5;
            display: flex;
            gap: 0.208em;
        }
        button {
            background-color: transparent;
            border: 0.058em solid var(--_c);
            color: var(--_c);
            text-shadow: 0 0 0.22em var(--_glow); /* as visible as the lit bits */
            padding: 0.116em 0.347em;
            font-family: inherit;
            font-size: 0.6em;
            cursor: pointer;
            transition: color 0.3s, border-color 0.3s, box-shadow 0.3s;
            border-radius: 0.174em;
            line-height: 1;
        }
        #toggle-hour-mode-btn {
            letter-spacing: 0.058em;
            min-width: 2.315em;
            text-align: center;
        }
        button.active {
            color: var(--_c);
            border-color: var(--_c);
            box-shadow: 0 0 0.29em var(--_glow);
        }
        button:hover { color: var(--_hi); border-color: var(--_hi); }
        button.active:hover { color: var(--_hi); border-color: var(--_hi); }
        button:disabled { opacity: 0.45; cursor: default; }
        button:disabled:hover { color: var(--_c); border-color: var(--_c); }

        .date-display {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-bottom: 0.52em;
            border-bottom: 0.035em dashed var(--_dim);
            gap: 0.52em;
            flex-wrap: wrap;
        }
        .date-display > div { display: flex; align-items: baseline; gap: 0.347em; }
        .date-label { font-size: 0.85em; color: var(--_c); text-shadow: 0 0 0.22em var(--_glow); }
        .binary-date {
            font-size: 0.8em;
            letter-spacing: 0.087em;
            word-break: break-all;
        }

        /* Bit cells: 0s and 1s identical in brightness and glow; annotations stay quiet. */
        .bit { transition: color 0.35s ease, text-shadow 0.35s ease, opacity 0.35s ease; }
        .bit.on { color: var(--_c); text-shadow: 0 0 0.22em var(--_glow); }
        .bit.off { color: var(--_off); text-shadow: 0 0 0.22em var(--_glow); }
        .bit.sep { color: var(--_dim); text-shadow: none; }
        .bit.aux { color: var(--_dim); text-shadow: none; font-size: 0.75em; letter-spacing: 0.05em; }
        /* Bit 31 of the epoch word: the one the Year 2038 problem consumes. */
        .bit.sign { color: var(--binary-clock-sign-color, #ffaa00); text-shadow: 0 0 0.22em var(--binary-clock-sign-color, #ffaa00); }

        .binary-clock {
            margin-top: 0.694em;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 0.52em;
        }
        /* Analog dial (XII / ANA modes) — same terminal palette, hands in the glow color */
        .analog-wrap { align-self: center; width: 7.6em; }
        .ana-svg { width: 100%; height: auto; display: block; }
        .ana-rim { fill: none; stroke: var(--_dim); stroke-width: 1.5; }
        .ana-face { fill: rgba(0, 0, 0, 0.25); stroke: var(--_c); stroke-width: 0.8; }
        .ana-tick { stroke: var(--_dim); stroke-width: 0.7; }
        .ana-tick-major { stroke: var(--_c); stroke-width: 1.2; }
        .ana-num { fill: var(--_c); font-family: inherit; font-size: 8.5px;
                   text-shadow: 0 0 3px var(--_glow); }
        .ana-hand-h { stroke: var(--_c); stroke-width: 3; stroke-linecap: round;
                      transform-origin: 60px 60px; }
        .ana-hand-m { stroke: var(--_c); stroke-width: 2; stroke-linecap: round;
                      transform-origin: 60px 60px; }
        .ana-hand-s { stroke: var(--_hi); stroke-width: 0.9; stroke-linecap: round;
                      transform-origin: 60px 60px; filter: drop-shadow(0 0 2px var(--_glow)); }
        .ana-hub { fill: var(--_c); }
        .time-section { display: flex; flex-direction: row; align-items: baseline; gap: 0.347em; width: 100%; }
        .label { font-size: 1em; color: var(--_c); text-shadow: 0 0 0.22em var(--_glow); flex-shrink: 0; width: 0.972em; text-align: right; }
        .binary-time {
            font-size: 0.9em;
            letter-spacing: 0.116em;
        }

        .seconds-bar {
            width: 100%;
            height: 0.14em;
            background-color: var(--_dim);
            border-radius: 0.07em;
            overflow: hidden;
        }
        .seconds-fill {
            height: 100%;
            width: 0%;
            background-color: var(--_c);
            box-shadow: 0 0 0.3em var(--_glow);
            transition: width 1s linear;
        }

        .alarm-panel {
            margin-top: 0.52em;
            padding-top: 0.4em;
            border-top: 0.035em dashed var(--_dim);
            display: flex;
            flex-direction: column;
            gap: 0.3em;
        }
        .alarm-panel[hidden] { display: none; }
        .alarm-row { display: flex; align-items: center; gap: 0.347em; }
        .alarm-row input {
            flex: 1;
            min-width: 0;
            background: transparent;
            border: 0.058em solid var(--_dim);
            border-radius: 0.174em;
            color: var(--_c);
            font-family: inherit;
            font-size: 0.65em;
            padding: 0.15em 0.4em;
            letter-spacing: 0.06em;
            color-scheme: dark;
        }
        :host(.light) .alarm-row input { color-scheme: light; }
        .alarm-row input:focus { outline: none; border-color: var(--_c); box-shadow: 0 0 0.29em var(--_glow); }
        .alarm-row input::placeholder { color: var(--_dim); }

        .lap-list {
            max-height: 4.5em;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 0.12em;
            font-size: 0.6em;
            letter-spacing: 0.06em;
            scrollbar-width: thin;
            scrollbar-color: var(--_dim) transparent;
        }
        .lap-list[hidden] { display: none; }
        .lap-row { display: flex; gap: 0.6em; }
        .lap-row .lap-n { color: var(--_dim); min-width: 2.2em; text-align: right; }
        .lap-row .lap-split { flex: 1; }
        .lap-row .lap-total { color: var(--_dim); }

        .tz-panel {
            margin-top: 0.52em;
            padding-top: 0.4em;
            border-top: 0.035em dashed var(--_dim);
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 0.3em;
        }
        .tz-panel[hidden] { display: none; }
        .tz-list { display: flex; flex-direction: column; gap: 0.25em; width: 100%; }
        .tz-list:empty { display: none; }
        .tz-row { display: flex; align-items: center; gap: 0.347em; width: 100%; }
        .tz-row select {
            flex: 1;
            min-width: 0;
            background: transparent;
            border: 0.058em solid var(--_dim);
            border-radius: 0.174em;
            color: var(--_c);
            font-family: inherit;
            font-size: 0.55em;
            padding: 0.15em 0.2em;
        }
        .tz-row select:focus { outline: none; border-color: var(--_c); }
        .tz-row select option { background-color: #001400; color: #00ff00; }
        :host(.light) .tz-row select option { background-color: #f0fcf0; color: #007700; }
        .tz-time {
            font-size: 0.6em;
            letter-spacing: 0.06em;
            white-space: nowrap;
        }

        .blk-panel {
            margin-top: 0.52em;
            padding-top: 0.4em;
            border-top: 0.035em dashed var(--_dim);
            display: flex;
            flex-direction: column;
            gap: 0.25em;
        }
        .blk-panel[hidden] { display: none; }
        .blk-row { display: flex; align-items: baseline; gap: 0.347em; }
        .blk-value {
            font-size: 0.6em;
            letter-spacing: 0.06em;
            white-space: nowrap;
        }

        @keyframes bc-ring {
            0%, 100% { box-shadow: 0 0 0.52em var(--_glow); }
            50% { box-shadow: 0 0 1.6em var(--_glow); }
        }
        :host(.ringing) .clock-face { animation: bc-ring 0.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
            :host(.ringing) .clock-face { animation: none; }
        }

        .handle {
            position: absolute;
            width: 0.9em;
            height: 0.9em;
            opacity: 0;
            transition: opacity 0.25s;
            z-index: 6;
        }
        .handle.resize {
            right: -0.2em;
            bottom: -0.2em;
            cursor: nwse-resize;
            border-right: 0.07em solid var(--_c);
            border-bottom: 0.07em solid var(--_c);
        }
        .handle.rotate {
            left: -0.2em;
            top: -0.2em;
            cursor: grab;
            border-left: 0.07em dotted var(--_c);
            border-top: 0.07em dotted var(--_c);
        }
        :host(:hover) .handle, :host(.dragging) .handle { opacity: 0.75; }
        :host(:hover) .handle:hover { opacity: 1; }
        @media (pointer: coarse) {
            .handle { opacity: 0.3; width: 1.3em; height: 1.3em; }
        }
    `;

    const TEMPLATE = `
        <div class="cube">
            <div class="clock-face">
                <div class="toggle-container">
                    <button id="toggle-blk-btn" title="Show/Hide Blocktime (Ethereum head block + Unix epoch)">BLK</button>
                    <button id="toggle-tz-btn" title="Show/Hide World Clock">TZ</button>
                    <button id="toggle-alarm-btn" title="Show/Hide Alarm Panel">ALM</button>
                    <button id="toggle-theme-btn" title="Toggle Dark/Light Theme">LHT</button>
                    <button id="toggle-date-btn" title="Toggle Binary / Human-Readable Date">DATE</button>
                    <button id="toggle-hour-mode-btn" title="Toggle 12/24 Hour Format">12H</button>
                    <button id="toggle-mode-btn" title="Cycle Time Display: Binary / BCD / Decimal / Analog (Roman) / Analog (Decimal)">BIN</button>
                </div>
                <div class="date-display">
                    <div><span class="date-label">Y:</span><span class="binary-date" id="year-binary">Loading..</span></div>
                    <div><span class="date-label">M:</span><span class="binary-date" id="month-binary">...</span></div>
                    <div><span class="date-label">D:</span><span class="binary-date" id="day-binary">...</span></div>
                </div>
                <div class="binary-clock">
                    <div class="analog-wrap" id="analog-wrap" hidden></div>
                    <div class="time-section hours"><span class="label">H:</span><span class="binary-time" id="hours-binary">...</span></div>
                    <div class="time-section minutes"><span class="label">M:</span><span class="binary-time" id="minutes-binary">...</span></div>
                    <div class="time-section seconds"><span class="label">S:</span><span class="binary-time" id="seconds-binary">...</span></div>
                    <div class="seconds-bar" id="seconds-bar" role="progressbar" aria-label="Progress to the next minute" aria-valuemin="0" aria-valuemax="59"><div class="seconds-fill" id="seconds-fill"></div></div>
                </div>
                <div class="alarm-panel" id="alarm-panel" hidden>
                    <div class="alarm-row"><span class="label">A:</span><input id="alarm-time" type="time" aria-label="Alarm time"><button id="alarm-arm-btn" title="Arm/Disarm Alarm">ARM</button></div>
                    <div class="alarm-row"><span class="label">T:</span><input id="timer-input" type="text" inputmode="numeric" placeholder="MM:SS" aria-label="Countdown duration" title="Duration as MM:SS, HH:MM:SS, or minutes"><button id="timer-arm-btn" title="Start/Stop Countdown">ARM</button></div>
                    <div class="alarm-row"><span class="label">W:</span><input id="stopwatch-display" readonly value="0:00.0" aria-label="Stopwatch"><button id="stopwatch-go-btn" title="Start/Stop Stopwatch">GO</button><button id="stopwatch-lap-btn" title="Record Lap" disabled>LAP</button><button id="stopwatch-reset-btn" title="Reset Stopwatch">RST</button></div>
                    <div class="lap-list" id="lap-list" aria-label="Lap times" hidden></div>
                </div>
                <div class="tz-panel" id="tz-panel" hidden>
                    <div class="tz-list" id="tz-list"></div>
                    <button id="tz-add-btn" title="Add Timezone">+ZONE</button>
                </div>
                <div class="blk-panel" id="blk-panel" hidden>
                    <div class="blk-row"><span class="label" title="Ethereum head block height">B:</span><span class="blk-value" id="blk-height">...</span></div>
                    <div class="blk-row"><span class="label" title="Head block timestamp as local clock time">T:</span><span class="blk-value" id="blk-time">...</span></div>
                    <div class="blk-row"><span class="label" title="Unix epoch, live">U:</span><span class="blk-value" id="blk-epoch">...</span></div>
                </div>
            </div>
        </div>
        <div class="handle rotate" title="Drag to rotate (or press-and-hold / Shift-drag / right-drag anywhere)"></div>
        <div class="handle resize" title="Drag to resize"></div>
    `;

    let sharedSheet = null;
    try {
        sharedSheet = new CSSStyleSheet();
        sharedSheet.replaceSync(STYLES);
    } catch (e) {
        sharedSheet = null; // fall back to a <style> tag per instance
    }

    /** Accepts "MM:SS", "HH:MM:SS", or a bare number of minutes; returns seconds or null. */
    function parseDuration(str) {
        const s = String(str).trim();
        if (!s) return null;
        if (/^\d+$/.test(s)) {
            const mins = parseInt(s, 10);
            return (mins > 0 && mins <= 5940) ? mins * 60 : null;
        }
        const m = s.match(/^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/);
        if (!m) return null;
        const total = (m[1] ? parseInt(m[1], 10) * 3600 : 0) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
        return total > 0 ? total : null;
    }

    function formatDuration(sec) {
        sec = Math.max(0, Math.round(sec));
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s).padStart(2, '0');
    }

    let tzNames = null;
    function getTimezoneNames() {
        if (!tzNames) {
            try {
                tzNames = Intl.supportedValuesOf('timeZone');
            } catch (e) {
                tzNames = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
                    'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Asia/Dubai',
                    'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
            }
            if (!tzNames.includes('UTC')) tzNames = ['UTC', ...tzNames];
        }
        return tzNames;
    }

    function isValidTimezone(tz) {
        try {
            new Intl.DateTimeFormat('en', { timeZone: tz });
            return true;
        } catch (e) {
            return false;
        }
    }

    const tzFormatters = new Map();
    /** {h, m, date} for `now` in the given IANA timezone. */
    function zoneParts(now, tz) {
        let fmt = tzFormatters.get(tz);
        if (!fmt) {
            fmt = new Intl.DateTimeFormat('en-CA', {
                timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
            });
            tzFormatters.set(tz, fmt);
        }
        const p = {};
        for (const part of fmt.formatToParts(now)) p[part.type] = part.value;
        return { h: parseInt(p.hour, 10) % 24, m: parseInt(p.minute, 10), date: `${p.year}-${p.month}-${p.day}` };
    }

    /** m:ss.t (or h:mm:ss.t past an hour) from elapsed milliseconds. */
    function formatStopwatch(ms) {
        const tenths = Math.floor(ms / 100) % 10;
        const sec = Math.floor(ms / 1000);
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s).padStart(2, '0') + '.' + tenths;
    }

    function decimalToBCD(digit) {
        const num = parseInt(digit, 10);
        if (isNaN(num) || num < 0 || num > 9) {
            console.warn(`Invalid digit provided to decimalToBCD: ${digit}`);
            return '0000';
        }
        return num.toString(2).padStart(4, '0');
    }

    // --- Bit-cell rendering ---
    // Bit strings render as one <span> per character so lit 1s glow, 0s recede,
    // and punctuation stays quiet. The span structure is reused between updates
    // (rebuilt only when the length changes) so bit flips cross-fade.

    const BIT_CLASS = { '1': 'bit on', '0': 'bit off' };

    /** cells: [{ch, cls}]. Renders into el, reusing existing spans when possible. */
    function renderCells(el, cells) {
        if (el._cellCount !== cells.length) {
            el.textContent = '';
            for (let i = 0; i < cells.length; i++) el.appendChild(document.createElement('span'));
            el._cellCount = cells.length;
        }
        for (let i = 0; i < cells.length; i++) {
            const span = el.children[i];
            if (span.textContent !== cells[i].ch) span.textContent = cells[i].ch;
            if (span.className !== cells[i].cls) span.className = cells[i].cls;
        }
    }

    /** Per-character cells for a binary/BCD string; non-bit characters go quiet. */
    function bitCells(str) {
        return [...str].map((ch) => ({ ch, cls: BIT_CLASS[ch] || 'bit sep' }));
    }

    /** A single fully-lit cell (decimal / human-readable values). */
    function litCell(str) { return [{ ch: str, cls: 'bit on' }]; }

    /** A single dim annotation cell (AM/PM, +1 day marks, block age); empty in, empty out. */
    function auxCell(str) { return str ? [{ ch: str, cls: 'bit aux' }] : []; }

    /** The epoch word, with bit 31 (the sign bit) called out. */
    function epochCells(n) {
        const cells = bitCells(groupBits(n, EPOCH_BITS));
        if (cells.length) cells[0].cls = 'bit sign';   // leftmost char is bit 31
        return cells;
    }

    /** Seconds until signed 32-bit Unix time overflows, and how to say it. */
    function y2038Remaining(epoch) {
        const left = Y2038_LIMIT - epoch;
        if (left <= 0) return { left, label: 'OVERFLOWED' };
        const years = Math.floor(left / 31556952);
        const days = Math.floor((left % 31556952) / 86400);
        return { left, label: years ? `${years}y ${days}d left` : `${days}d left` };
    }

    /** n as a fixed-width binary word, grouped into bytes: "00000001 11000011 ...". */
    function groupBits(n, bits) {
        return n.toString(2).padStart(bits, '0').replace(/(.{8})(?=.)/g, '$1 ');
    }

    class BinaryClockElement extends HTMLElement {
        static get observedAttributes() { return ['display-mode', 'hour-mode', 'date-mode', 'theme', 'alarm', 'timezones']; }

        constructor() {
            super();
            const root = this.attachShadow({ mode: 'open' });
            root.innerHTML = TEMPLATE;
            if (sharedSheet) {
                root.adoptedStyleSheets = [sharedSheet];
            } else {
                const style = document.createElement('style');
                style.textContent = STYLES;
                root.prepend(style);
            }

            this._cube = root.querySelector('.cube');
            this._yearEl = root.getElementById('year-binary');
            this._monthEl = root.getElementById('month-binary');
            this._dayEl = root.getElementById('day-binary');
            this._hoursEl = root.getElementById('hours-binary');
            this._analogWrap = root.getElementById('analog-wrap');
            this._analogNumerals = null;       // which numeral set the built dial carries
            this._minutesEl = root.getElementById('minutes-binary');
            this._secondsEl = root.getElementById('seconds-binary');
            this._secondsBar = root.getElementById('seconds-bar');
            this._secondsFill = root.getElementById('seconds-fill');
            this._prevSeconds = -1;
            this._toggleBcdBtn = root.getElementById('toggle-mode-btn');
            this._toggleHourBtn = root.getElementById('toggle-hour-mode-btn');
            this._toggleDateBtn = root.getElementById('toggle-date-btn');
            this._toggleThemeBtn = root.getElementById('toggle-theme-btn');
            this._toggleAlarmBtn = root.getElementById('toggle-alarm-btn');
            this._alarmPanel = root.getElementById('alarm-panel');
            this._alarmInput = root.getElementById('alarm-time');
            this._alarmArmBtn = root.getElementById('alarm-arm-btn');
            this._timerInput = root.getElementById('timer-input');
            this._timerArmBtn = root.getElementById('timer-arm-btn');
            this._swDisplay = root.getElementById('stopwatch-display');
            this._swGoBtn = root.getElementById('stopwatch-go-btn');
            this._swLapBtn = root.getElementById('stopwatch-lap-btn');
            this._swResetBtn = root.getElementById('stopwatch-reset-btn');
            this._lapList = root.getElementById('lap-list');
            this._toggleTzBtn = root.getElementById('toggle-tz-btn');
            this._tzPanel = root.getElementById('tz-panel');
            this._tzList = root.getElementById('tz-list');
            this._tzAddBtn = root.getElementById('tz-add-btn');
            this._toggleBlkBtn = root.getElementById('toggle-blk-btn');
            this._blkPanel = root.getElementById('blk-panel');
            this._blkHeightEl = root.getElementById('blk-height');
            this._blkTimeEl = root.getElementById('blk-time');
            this._blkEpochEl = root.getElementById('blk-epoch');
            this._resizeHandle = root.querySelector('.handle.resize');
            this._rotateHandle = root.querySelector('.handle.rotate');

            this._displayMode = 'binary'; // 'binary', 'bcd', or 'time'
            this._hourMode = '24';        // '12' or '24'
            this._dateMode = 'binary';    // 'binary' or 'human'
            this._theme = 'dark';         // 'dark' or 'light'
            this._alarm = null;           // 'HH:MM' or null
            this._alarmArmed = false;
            this._timerEnd = null;        // epoch ms when the countdown fires, or null
            this._timerDuration = null;   // last armed duration in seconds
            this._swElapsed = 0;          // accumulated stopwatch ms while stopped
            this._swStart = null;         // epoch ms of the current run, or null when stopped
            this._swTimer = null;         // 100ms display-refresh interval while running
            this._laps = [];              // lap totals in ms, oldest first (max 99)
            this._timezones = [];         // IANA zone names shown in the world-clock panel
            this._block = null;           // {height, ts} of the last fetched Ethereum head block
            this._blkTimer = null;        // poll interval while the BLK panel is open
            this._blkFetching = false;    // guards against overlapping fetches
            this._rpcIndex = 0;           // last RPC endpoint that answered
            this._ringing = false;
            this._lastTriggeredMinute = null;
            this._ringTimeout = null;
            this._beepTimer = null;
            this._audioCtx = null;
            this._rot = { ...INITIAL_ROTATION };
            this._base = DEFAULT_BASE;
            this._pos = { x: 0, y: 0 };
            this._pendingPos = null;      // saved/attribute position awaiting first layout
            this._autoCentered = false;   // true while auto-placed and untouched by the user
            this._dockSide = null;        // 'right' | 'left' when dock-on-scroll is enabled
            this._landingTop = DEFAULT_LANDING_TOP;
            this._dockScale = DEFAULT_DOCK_SCALE;
            this._dockAt = null;          // scroll depth that triggers docking; null = auto
            this._landingAlign = 'center'; // 'center' (below landing-top) | 'top' (at landing-top)
            this._landingMatch = null;    // CSS selector whose width the landing clock matches
            this._dockMargin = DEFAULT_DOCK_MARGIN;
            this._landingBase = null;     // base size to restore when it returns to landing
            this._docked = false;
            this._userPlaced = false;     // the reader has dragged or resized it themselves
            this._scrollRaf = 0;
            this._drag = null;
            this._timer = null;
            this._saveTimer = null;
            this._initialized = false;

            this._onWindowResize = this._onWindowResize.bind(this);
            this._onVisibilityChange = this._onVisibilityChange.bind(this);
            this._onScroll = this._onScroll.bind(this);

            this._toggleBcdBtn.addEventListener('click', () => {
                const next = (DISPLAY_MODES.indexOf(this._displayMode) + 1) % DISPLAY_MODES.length;
                this._setDisplayMode(DISPLAY_MODES[next]);
            });
            this._toggleHourBtn.addEventListener('click', () => {
                this._setHourMode(this._hourMode === '24' ? '12' : '24');
            });
            this._toggleDateBtn.addEventListener('click', () => {
                this._setDateMode(this._dateMode === 'binary' ? 'human' : 'binary');
            });
            this._toggleThemeBtn.addEventListener('click', () => {
                this._setTheme(this._theme === 'dark' ? 'light' : 'dark');
            });
            this._toggleAlarmBtn.addEventListener('click', () => {
                this._alarmPanel.hidden = !this._alarmPanel.hidden;
            });
            this._alarmArmBtn.addEventListener('click', () => {
                if (this._alarmArmed) this._disarmAlarm();
                else this._armAlarm(this._alarmInput.value);
            });
            this._timerArmBtn.addEventListener('click', () => {
                if (this._timerEnd !== null) this._stopTimer();
                else this._startTimer(parseDuration(this._timerInput.value));
            });
            this._swGoBtn.addEventListener('click', () => {
                if (this._swStart !== null) this.stopStopwatch();
                else this.startStopwatch();
            });
            this._swLapBtn.addEventListener('click', () => this.lapStopwatch());
            this._swResetBtn.addEventListener('click', () => this.resetStopwatch());
            this._toggleTzBtn.addEventListener('click', () => {
                this._tzPanel.hidden = !this._tzPanel.hidden;
            });
            this._toggleBlkBtn.addEventListener('click', () => {
                this._blkPanel.hidden = !this._blkPanel.hidden;
                if (this._blkPanel.hidden) this._stopBlockPolling();
                else { this._renderBlock(new Date()); this._startBlockPolling(); }
            });
            this._tzAddBtn.addEventListener('click', () => {
                if (this._timezones.length >= MAX_TIMEZONES) return;
                this._timezones.push('UTC');
                this._timezonesChanged();
            });

            this.addEventListener('pointerdown', (e) => this._onPointerDown(e));
            this.addEventListener('pointermove', (e) => this._onPointerMove(e));
            this.addEventListener('pointerup', (e) => this._onPointerUp(e));
            this.addEventListener('pointercancel', (e) => this._onPointerUp(e));
            this.addEventListener('contextmenu', (e) => e.preventDefault());
            this.addEventListener('dragstart', (e) => e.preventDefault());
            this.addEventListener('dblclick', (e) => {
                // Double-click/tap snaps back to the full frontal view.
                const path = e.composedPath();
                if (path.some((n) => n.tagName === 'BUTTON' || n.tagName === 'INPUT' || n.tagName === 'SELECT')) return;
                this._rot = { ...INITIAL_ROTATION };
                this._applyRotation();
                this._save();
            });
        }

        // --- Lifecycle ---

        connectedCallback() {
            if (this._inertProse) return;
            // A prose mention can upgrade before the rest of the document is
            // parsed, so the "is there another clock?" test would run too
            // early. Defer the verdict to DOMContentLoaded in that case.
            if (this._looksLikeProse()) {
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', () => {
                        if (this.isConnected && !this._isProseMention()) this._boot();
                    }, { once: true });
                    return;
                }
                if (this._isProseMention()) return;
            }
            this._boot();
        }

        _boot() {
            ensureFontLoaded();
            if (!this._initialized) {
                this._initialized = true;
                this._storageKey = this.getAttribute('storage-key') || `bc${autoIndex++}`;
                this._restoreState();
                this._updateBcdButtonAppearance();
                this._updateHourButtonText();
                this._updateDateButtonAppearance();
                this._applyTheme();
                if (this._alarm) this._alarmInput.value = this._alarm;
                if (this._timerDuration && this._timerEnd === null) this._timerInput.value = formatDuration(this._timerDuration);
                this._updateAlarmUI();
                this._renderLaps();
                this._renderTimezones();
                this._updateClock();
                this._applyBase();
                this._applyRotation();
                this._placeInitially();
            }
            window.addEventListener('resize', this._onWindowResize);
            document.addEventListener('visibilitychange', this._onVisibilityChange);
            if (this._dockActive) {
                window.addEventListener('scroll', this._onScroll, { passive: true });
                this._onScroll();   // arriving mid-page should dock immediately
            }
            this._tick();
            this._updateStopwatchUI(); // restarts the 100ms refresh if running (also after re-append)
            if (!this._blkPanel.hidden) this._startBlockPolling(); // resume after re-append
        }

        /**
         * Guard against an unescaped tag name in prose becoming a real widget.
         * Writing "the <binary-clock> Web Component" in a CMS field without
         * escaping the angle brackets makes the browser build a live clock in
         * the middle of the sentence — a floating widget nobody asked for.
         *
         * Deliberately narrow, so a real embed is never suppressed: it only
         * skips an instance that has NO attributes, sits inline among prose,
         * AND is not the only clock on the page. A page that means to show a
         * clock always still shows one.
         */
        /** Attribute-less and sitting inline among sentences — a prose suspect. */
        _looksLikeProse() {
            if (this.attributes.length > 0) return false;
            const parent = this.parentElement;
            if (!parent) return false;
            return (parent.textContent || '').trim().length >= 24;
        }

        _isProseMention() {
            if (!this._looksLikeProse()) return false;
            if (document.querySelectorAll('binary-clock').length < 2) return false;
            this._inertProse = true;
            this.hidden = true;
            console.warn('<binary-clock>: ignoring an attribute-less instance inside a text' +
                ' paragraph — it looks like an unescaped tag name in prose. Write' +
                ' &lt;binary-clock&gt; to show the tag as text, or give the element an' +
                ' attribute (e.g. storage-key) to render it deliberately.');
            return true;
        }

        disconnectedCallback() {
            clearTimeout(this._timer);
            this._timer = null;
            this._dismissAlarm(); // silence audio/flash if removed while ringing
            clearInterval(this._swTimer); // stopwatch state survives; only the display refresh stops
            this._swTimer = null;
            this._stopBlockPolling();
            this._stopAutoCenter();
            window.removeEventListener('resize', this._onWindowResize);
            document.removeEventListener('visibilitychange', this._onVisibilityChange);
            window.removeEventListener('scroll', this._onScroll);
            cancelAnimationFrame(this._scrollRaf);
            this._scrollRaf = 0;
            clearTimeout(this._dockTimer);
            if (this._saveTimer) this._save(); // flush pending debounced save
        }

        attributeChangedCallback(name, oldValue, newValue) {
            if (!this._initialized || oldValue === newValue) return;
            if (name === 'display-mode') this._setDisplayMode(newValue);
            else if (name === 'hour-mode') this._setHourMode(newValue);
            else if (name === 'date-mode') this._setDateMode(newValue);
            else if (name === 'theme') this._setTheme(newValue);
            else if (name === 'alarm') {
                if (newValue === null || newValue === '') this._disarmAlarm();
                else this._armAlarm(newValue);
            }
            else if (name === 'timezones') this.timezones = newValue ?? '';
        }

        // --- Public API ---

        get displayMode() { return this._displayMode; }
        set displayMode(v) { this._setDisplayMode(String(v)); }
        get hourMode() { return this._hourMode; }
        set hourMode(v) { this._setHourMode(String(v)); }
        get dateMode() { return this._dateMode; }
        set dateMode(v) { this._setDateMode(String(v)); }
        get theme() { return this._theme; }
        set theme(v) { this._setTheme(String(v)); }
        get scale() { return this._base; }

        get alarm() { return this._alarm; }
        set alarm(v) {
            if (v === null || v === '') this._disarmAlarm();
            else this._armAlarm(String(v));
        }
        get alarmArmed() { return this._alarmArmed; }

        /** Remaining countdown in whole seconds, or null when no timer is running. */
        get timerRemaining() {
            return this._timerEnd === null ? null : Math.max(0, Math.round((this._timerEnd - Date.now()) / 1000));
        }
        /** Set to seconds, "MM:SS"/"HH:MM:SS", or bare minutes to start a countdown; null stops it. */
        set timer(v) {
            if (v === null || v === '') this._stopTimer();
            else this._startTimer(typeof v === 'number' ? Math.round(v) : parseDuration(v));
        }
        get timer() { return this.timerRemaining; }

        /** Restore default rotation and scale, and re-center in the viewport. */
        resetView() {
            this._rot = { ...INITIAL_ROTATION };
            this._base = DEFAULT_BASE;
            this._applyBase();
            this._applyRotation();
            const rect = this.getBoundingClientRect();
            this._pos = this._clampPos({
                x: (window.innerWidth - rect.width) / 2,
                y: (window.innerHeight - rect.height) / 2
            }, rect);
            this._applyPos();
            this._save();
        }

        clearSavedState() {
            try { localStorage.removeItem(STORAGE_PREFIX + this._storageKey); } catch (e) { /* ignore */ }
        }

        // --- State / persistence ---

        _restoreState() {
            const saved = this._loadState();
            const attrMode = this.getAttribute('display-mode');
            const attrHour = this.getAttribute('hour-mode');
            const attrScale = parseFloat(this.getAttribute('scale'));
            const attrX = parseFloat(this.getAttribute('x'));
            const attrY = parseFloat(this.getAttribute('y'));

            const mode = saved?.displayMode ?? attrMode;
            if (DISPLAY_MODES.includes(mode)) this._displayMode = mode;
            const hour = saved?.hourMode ?? attrHour;
            if (hour === '12' || hour === '24') this._hourMode = hour;
            const date = saved?.dateMode ?? this.getAttribute('date-mode');
            if (DATE_MODES.includes(date)) this._dateMode = date;
            const theme = saved?.theme ?? this.getAttribute('theme');
            if (THEMES.includes(theme)) this._theme = theme;

            const alarm = saved ? saved.alarm : this.getAttribute('alarm');
            if (typeof alarm === 'string' && ALARM_RE.test(alarm)) {
                this._alarm = alarm;
                this._alarmArmed = saved ? saved.alarmArmed === true : true; // attribute arms by default
            }
            if (Number.isFinite(saved?.timerDuration) && saved.timerDuration > 0) {
                this._timerDuration = saved.timerDuration;
            }
            if (Number.isFinite(saved?.timerEnd) && saved.timerEnd > Date.now()) {
                this._timerEnd = saved.timerEnd; // resume a countdown still in the future
            }
            if (Number.isFinite(saved?.swElapsed) && saved.swElapsed >= 0) {
                this._swElapsed = saved.swElapsed;
            }
            if (Number.isFinite(saved?.swStart)) {
                this._swStart = Math.min(saved.swStart, Date.now()); // running: keeps counting across reloads
            }
            if (Array.isArray(saved?.laps)) {
                this._laps = saved.laps.filter((n) => Number.isFinite(n) && n >= 0).slice(0, 99);
            }
            const zones = Array.isArray(saved?.timezones)
                ? saved.timezones
                : (this.getAttribute('timezones') || '').split(',').map((s) => s.trim()).filter(Boolean);
            this._timezones = zones.filter(isValidTimezone).slice(0, MAX_TIMEZONES);

            const base = saved?.base ?? attrScale;
            if (Number.isFinite(base)) this._base = Math.min(MAX_BASE, Math.max(MIN_BASE, base));

            // Landing / dock-on-scroll. Only meaningful while the reader has not
            // placed the clock themselves — their choice always outranks ours.
            this._userPlaced = saved?.placed === true;
            const dock = (this.getAttribute('dock') || '').trim().toLowerCase();
            if (DOCK_SIDES.includes(dock)) this._dockSide = dock;
            const landingTop = parseFloat(this.getAttribute('landing-top'));
            if (Number.isFinite(landingTop) && landingTop >= 0) this._landingTop = landingTop;
            const dockScale = parseFloat(this.getAttribute('dock-scale'));
            if (Number.isFinite(dockScale)) {
                this._dockScale = Math.min(MAX_BASE, Math.max(MIN_BASE, dockScale));
            }
            const dockAt = parseFloat(this.getAttribute('dock-at'));
            if (Number.isFinite(dockAt) && dockAt >= 0) this._dockAt = dockAt;
            const align = (this.getAttribute('landing-align') || '').trim().toLowerCase();
            if (align === 'top' || align === 'center') this._landingAlign = align;
            const match = (this.getAttribute('landing-match') || '').trim();
            if (match) this._landingMatch = match;
            const dockMargin = parseFloat(this.getAttribute('dock-margin'));
            if (Number.isFinite(dockMargin) && dockMargin >= 0) this._dockMargin = dockMargin;
            if (this._dockSide && !this._userPlaced) {
                this._landingBase = this._base;
                this._pendingPos = null;   // landing placement owns the position
            }

            if (Number.isFinite(saved?.rotX) && Number.isFinite(saved?.rotY)
                && !(saved.rotX === LEGACY_ROTATION.x && saved.rotY === LEGACY_ROTATION.y)) {
                const lim = (v) => Math.max(-TILT_LIMIT, Math.min(TILT_LIMIT, v));
                this._rot = { x: lim(saved.rotX), y: lim(saved.rotY) };
            }

            const x = saved?.x ?? attrX;
            const y = saved?.y ?? attrY;
            if (Number.isFinite(x) && Number.isFinite(y)) this._pendingPos = { x, y };
        }

        _loadState() {
            if (this.hasAttribute('no-persist')) return null;
            try {
                const raw = localStorage.getItem(STORAGE_PREFIX + this._storageKey);
                if (!raw) return null;
                const state = JSON.parse(raw);
                return (state && state.v === 1) ? state : null;
            } catch (e) {
                return null;
            }
        }

        _save() {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
            if (this.hasAttribute('no-persist')) return;
            try {
                localStorage.setItem(STORAGE_PREFIX + this._storageKey, JSON.stringify({
                    v: 1,
                    x: Math.round(this._pos.x),
                    y: Math.round(this._pos.y),
                    base: Math.round(this._base * 100) / 100,
                    rotX: Math.round(this._rot.x * 10) / 10,
                    rotY: Math.round(this._rot.y * 10) / 10,
                    displayMode: this._displayMode,
                    hourMode: this._hourMode,
                    dateMode: this._dateMode,
                    theme: this._theme,
                    alarm: this._alarm,
                    alarmArmed: this._alarmArmed,
                    timerEnd: this._timerEnd,
                    timerDuration: this._timerDuration,
                    swElapsed: this._swElapsed,
                    swStart: this._swStart,
                    laps: this._laps,
                    timezones: this._timezones,
                    placed: this._userPlaced
                }));
            } catch (e) { /* storage full or unavailable */ }
        }

        _saveDebounced() {
            clearTimeout(this._saveTimer);
            this._saveTimer = setTimeout(() => this._save(), 200);
        }

        // --- Placement / geometry ---

        _placeInitially() {
            // Hide for one frame so we can measure, fit, and position before first paint.
            this.style.visibility = 'hidden';
            requestAnimationFrame(() => {
                if (!this.isConnected) { this.style.visibility = ''; return; }
                const wasAuto = !this._pendingPos;
                this._fitAndPlace(this._pendingPos);
                this._pendingPos = null;
                this.style.visibility = '';
                this._autoCentered = wasAuto;
                // Text metrics change once VT323 arrives, which changes the
                // widget's width — an auto-centred clock must follow. fonts.ready
                // alone is not enough: it can resolve before the face has
                // relaid out, leaving the clock visibly off-centre. Watch the
                // box itself until the reader takes over placement.
                if (wasAuto) {
                    if (document.fonts && document.fonts.ready) {
                        document.fonts.ready.then(() => {
                            if (this._autoCentered && this.isConnected) this._fitAndPlace(null);
                        });
                    }
                    this._watchAutoCenter();
                }
            });
        }

        /** Keep an untouched clock centred while its own size is still settling. */
        _watchAutoCenter() {
            if (this._centerObserver || typeof ResizeObserver === 'undefined') return;
            this._centerObserver = new ResizeObserver(() => {
                if (!this._autoCentered || !this.isConnected) return this._stopAutoCenter();
                this._fitAndPlace(null);
            });
            this._centerObserver.observe(this);
        }

        _stopAutoCenter() {
            if (!this._centerObserver) return;
            this._centerObserver.disconnect();
            this._centerObserver = null;
        }

        /** True while the clock is still ours to place (dock enabled, reader hasn't). */
        get _dockActive() { return !!this._dockSide && !this._userPlaced; }

        /** Scroll depth at which the clock leaves the landing spot. */
        _dockThreshold() {
            if (Number.isFinite(this._dockAt)) return this._dockAt;
            return Math.max(120, window.innerHeight * 0.35);
        }

        /** The element a `landing-match` selector names, if it is laid out. */
        _matchTarget() {
            if (!this._landingMatch) return null;
            let els;
            try { els = document.querySelectorAll(this._landingMatch); } catch (e) { return null; }
            for (const el of els) {
                const r = el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) return r;
            }
            return null;
        }

        /**
         * Size the landing clock to the matched element's width (the widget scales
         * linearly with its base size). Returns true when the base changed.
         */
        _matchLanding() {
            const r = this._matchTarget();
            if (!r) return false;
            const w = this.getBoundingClientRect().width;
            if (!w) return false;
            const base = Math.min(MAX_BASE, Math.max(MIN_BASE, this._base * (r.width / w)));
            if (Math.abs(base - this._base) < 0.05) return false;
            this._base = base;
            this._landingBase = base;
            this._applyBase();
            return true;
        }

        /**
         * Centred horizontally; vertically either centred in the space below the
         * heading allowance (default) or pinned at `landing-top` (`landing-align="top"`).
         * With `landing-match`, it centres over that element instead.
         */
        _landingPos(rect) {
            const top = Math.min(this._landingTop, Math.max(0, window.innerHeight - rect.height));
            const m = this._matchTarget();
            const x = m ? m.left + (m.width - rect.width) / 2 : (window.innerWidth - rect.width) / 2;
            if (this._landingAlign === 'top') return { x, y: top };
            return { x, y: top + Math.max(0, (window.innerHeight - top - rect.height) / 2) };
        }

        /** Tucked against the docked edge, clear of the article. */
        _dockPos(width, height) {
            const m = this._dockMargin;
            const y = this._landingAlign === 'top' ? m : Math.min(m + this._landingTop / 2, Math.max(m, window.innerHeight - height - m));
            return {
                x: this._dockSide === 'left' ? m : Math.max(m, window.innerWidth - width - m),
                y: Math.max(0, Math.min(y, window.innerHeight - height))
            };
        }

        _onScroll() {
            if (!this._dockActive || this._scrollRaf) return;
            this._scrollRaf = requestAnimationFrame(() => {
                this._scrollRaf = 0;
                if (!this._dockActive || !this.isConnected) return;
                const y = window.scrollY || window.pageYOffset || 0;
                const threshold = this._dockThreshold();
                // Hysteresis: undocking needs a little more travel than docking,
                // so a jittery trackpad can't oscillate the widget.
                if (!this._docked && y > threshold) this._setDocked(true);
                else if (this._docked && y < threshold - DOCK_HYSTERESIS) this._setDocked(false);
            });
        }

        /** Glide between the landing spot and the dock. */
        _setDocked(docked) {
            if (this._docked === docked || !this._dockActive) return;
            this._docked = docked;
            const rect = this.getBoundingClientRect();
            let targetBase = docked ? this._dockScale : (this._landingBase ?? this._base);
            if (!docked) {
                const m = this._matchTarget();
                if (m && rect.width && this._base) {
                    targetBase = Math.min(MAX_BASE, Math.max(MIN_BASE, (rect.width / this._base) ? m.width / (rect.width / this._base) : targetBase));
                    this._landingBase = targetBase;
                }
            }
            // The box is mid-transition, so scale the current measurement rather
            // than waiting a frame — that way position and size move together.
            const k = this._base ? targetBase / this._base : 1;
            const w = rect.width * k;
            const h = rect.height * k;

            this.classList.add('docking');
            this._base = targetBase;
            this._applyBase();
            this._pos = this._clampPos(docked ? this._dockPos(w, h) : this._landingPos({ width: w, height: h }),
                { width: w, height: h });
            this._applyPos();
            clearTimeout(this._dockTimer);
            this._dockTimer = setTimeout(() => this.classList.remove('docking'), 700);
            this.dispatchEvent(new CustomEvent('binary-clock-dock', {
                bubbles: true, composed: true, detail: { docked, side: this._dockSide }
            }));
        }

        /** Read-only: is the clock currently tucked into its dock? */
        get docked() { return this._docked; }

        _fitAndPlace(target) {
            let rect = this.getBoundingClientRect();
            const fit = Math.min(
                1,
                rect.width ? (window.innerWidth * 0.95) / rect.width : 1,
                rect.height ? (window.innerHeight * 0.95) / rect.height : 1
            );
            if (fit < 1) {
                this._base = Math.max(MIN_BASE, this._base * fit);
                this._applyBase();
                rect = this.getBoundingClientRect();
            }
            if (!target && this._dockActive && !this._docked && this._matchLanding()) {
                rect = this.getBoundingClientRect();
            }
            const pos = target
                || (this._dockActive
                    ? (this._docked ? this._dockPos(rect.width, rect.height) : this._landingPos(rect))
                    : { x: (window.innerWidth - rect.width) / 2,
                        y: (window.innerHeight - rect.height) / 2 });
            this._pos = this._clampPos(pos, rect);
            this._applyPos();
        }

        _clampPos(pos, rect) {
            const r = rect || this.getBoundingClientRect();
            return {
                x: Math.max(0, Math.min(pos.x, window.innerWidth - r.width)),
                y: Math.max(0, Math.min(pos.y, window.innerHeight - r.height))
            };
        }

        _applyPos() {
            this.style.left = `${this._pos.x}px`;
            this.style.top = `${this._pos.y}px`;
        }

        _applyBase() {
            this.style.setProperty('--base-font-size', `${this._base}px`);
        }

        _applyRotation() {
            this._cube.style.transform = `rotateX(${this._rot.x}deg) rotateY(${this._rot.y}deg)`;
        }

        _onWindowResize() {
            if (this._dockActive) {
                if (!this._docked) this._matchLanding();
                const rect = this.getBoundingClientRect();
                this._pos = this._clampPos(
                    this._docked ? this._dockPos(rect.width, rect.height) : this._landingPos(rect), rect);
                this._applyPos();
                return;   // an auto-placed clock is ours to position; nothing to save
            }
            this._pos = this._clampPos(this._pos);
            this._applyPos();
            this._saveDebounced();
        }

        // --- Drag / rotate / resize state machine ---

        _onPointerDown(e) {
            if (this._ringing) { this._dismissAlarm(); return; } // any tap silences the alarm
            if (this._drag) return;
            if (e.button !== 0 && e.button !== 2) return;
            const path = e.composedPath();
            // Buttons/inputs/selects keep their native behavior; never start a drag from them.
            if (path.some((n) => n.tagName === 'BUTTON' || n.tagName === 'INPUT' || n.tagName === 'SELECT')) return;

            let mode;
            if (path.includes(this._resizeHandle)) mode = 'resize';
            else if (path.includes(this._rotateHandle) || e.shiftKey || e.button === 2) mode = 'rotate';
            else mode = 'move';

            const rect = this.getBoundingClientRect();
            this._drag = {
                mode,
                pointerId: e.pointerId,
                active: mode === 'resize', // resize commits immediately; move/rotate wait for threshold
                startX: e.clientX,
                startY: e.clientY,
                startPos: { ...this._pos },
                startRot: { ...this._rot },
                startBase: this._base,
                centerX: rect.left + rect.width / 2,
                centerY: rect.top + rect.height / 2,
                holdTimer: null
            };
            if (this._drag.active) this._beginDrag();
            else if (mode === 'move') {
                // Press-and-hold commits a gesture by zone: the center tilts on
                // axis, the outer edge band grabs the widget for drag-and-drop.
                const fx = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
                const fy = rect.height ? (e.clientY - rect.top) / rect.height : 0.5;
                const inCenter = fx > EDGE_BAND && fx < 1 - EDGE_BAND && fy > EDGE_BAND && fy < 1 - EDGE_BAND;
                this._drag.holdTimer = setTimeout(() => {
                    const d = this._drag;
                    if (!d || d.active) return;
                    if (inCenter) d.mode = 'rotate';
                    d.active = true;
                    this._beginDrag();
                    if (navigator.vibrate) navigator.vibrate(15);
                }, HOLD_TO_ROTATE_MS);
            }
            this.setPointerCapture(e.pointerId);
            e.preventDefault();
        }

        _onPointerMove(e) {
            const d = this._drag;
            if (!d || e.pointerId !== d.pointerId) return;
            const dx = e.clientX - d.startX;
            const dy = e.clientY - d.startY;

            if (!d.active) {
                if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return; // still a click, not a drag
                clearTimeout(d.holdTimer); // moving early commits to a move, not a hold-rotate
                d.active = true;
                this._beginDrag();
            }

            if (d.mode === 'move') {
                this._pos = this._clampPos({ x: d.startPos.x + dx, y: d.startPos.y + dy });
                this._applyPos();
            } else if (d.mode === 'rotate') {
                const lim = (v) => Math.max(-TILT_LIMIT, Math.min(TILT_LIMIT, v));
                this._rot.y = lim(d.startRot.y + dx * ROTATE_SENSITIVITY);
                this._rot.x = lim(d.startRot.x - dy * ROTATE_SENSITIVITY);
                this._applyRotation();
            } else { // resize: scale by diagonal displacement from the widget center
                const startDiag = Math.hypot(d.startX - d.centerX, d.startY - d.centerY) || 1;
                const newDiag = Math.hypot(e.clientX - d.centerX, e.clientY - d.centerY);
                this._base = Math.min(MAX_BASE, Math.max(MIN_BASE, d.startBase * (newDiag / startDiag)));
                this._applyBase();
                this._pos = this._clampPos(this._pos); // growing near an edge must not overflow
                this._applyPos();
            }
            this._saveDebounced();
        }

        _onPointerUp(e) {
            const d = this._drag;
            if (!d || e.pointerId !== d.pointerId) return;
            clearTimeout(d.holdTimer);
            const wasActive = d.active;
            this._drag = null;
            this._endDrag();
            if (wasActive) this._save();
        }

        _beginDrag() {
            this._autoCentered = false; // user has taken control of placement
            this._stopAutoCenter();
            if (this._dockSide) {       // their placement outranks the dock, permanently
                this._userPlaced = true;
                window.removeEventListener('scroll', this._onScroll);
                this.classList.remove('docking');
            }
            this.classList.add('dragging');
            if (this._drag.mode === 'move') this.classList.add('dragging-move');
        }

        _endDrag() {
            this.classList.remove('dragging', 'dragging-move');
        }

        // --- Mode toggles ---

        _setDisplayMode(mode) {
            if (!DISPLAY_MODES.includes(mode) || mode === this._displayMode) return;
            this._displayMode = mode;
            this._updateBcdButtonAppearance();
            this._updateClock();
            this._save();
            this._emitChange();
        }

        _setHourMode(mode) {
            if ((mode !== '12' && mode !== '24') || mode === this._hourMode) return;
            this._hourMode = mode;
            this._updateHourButtonText();
            this._updateClock();
            this._save();
            this._emitChange();
        }

        _setDateMode(mode) {
            if (!DATE_MODES.includes(mode) || mode === this._dateMode) return;
            this._dateMode = mode;
            this._updateDateButtonAppearance();
            this._updateClock();
            this._save();
            this._emitChange();
        }

        _setTheme(theme) {
            if (!THEMES.includes(theme) || theme === this._theme) return;
            this._theme = theme;
            this._applyTheme();
            this._save();
            this._emitChange();
        }

        /** Applies the theme class and labels the button with the theme it switches TO. */
        _applyTheme() {
            this.classList.toggle('light', this._theme === 'light');
            this._toggleThemeBtn.textContent = (this._theme === 'dark') ? 'LHT' : 'DRK';
            this._toggleThemeBtn.classList.toggle('active', this._theme === 'light');
        }

        // --- Alarm & countdown timer ---

        _armAlarm(value) {
            if (typeof value !== 'string' || !ALARM_RE.test(value)) return;
            this._alarm = value;
            this._alarmArmed = true;
            this._lastTriggeredMinute = null;
            this._alarmInput.value = value;
            this._updateAlarmUI();
            this._save();
            this._emitChange();
        }

        _disarmAlarm() {
            if (!this._alarmArmed) return;
            this._alarmArmed = false;
            this._updateAlarmUI();
            this._save();
            this._emitChange();
        }

        _startTimer(seconds) {
            if (!Number.isFinite(seconds) || seconds <= 0) return;
            this._timerDuration = seconds;
            this._timerEnd = Date.now() + seconds * 1000;
            this._updateAlarmUI();
            this._save();
            this._emitChange();
        }

        _stopTimer() {
            if (this._timerEnd === null) return;
            this._timerEnd = null;
            this._timerInput.value = this._timerDuration ? formatDuration(this._timerDuration) : '';
            this._updateAlarmUI();
            this._save();
            this._emitChange();
        }

        /** Reflects armed/running/ringing state onto the panel and the ALM header button. */
        _updateAlarmUI() {
            const timerRunning = this._timerEnd !== null;
            this._toggleAlarmBtn.classList.toggle('active', this._alarmArmed || timerRunning || this._ringing);
            this._alarmArmBtn.textContent = this._alarmArmed ? 'OFF' : 'ARM';
            this._alarmArmBtn.classList.toggle('active', this._alarmArmed);
            this._timerArmBtn.textContent = timerRunning ? 'OFF' : 'ARM';
            this._timerArmBtn.classList.toggle('active', timerRunning);
            this._timerInput.readOnly = timerRunning;
        }

        /** Called every tick; fires the alarm/timer and keeps the countdown display live. */
        _checkAlarm(now) {
            if (this._timerEnd !== null) {
                const remaining = this._timerEnd - now.getTime();
                if (remaining <= 0) {
                    this._timerEnd = null;
                    this._timerInput.value = this._timerDuration ? formatDuration(this._timerDuration) : '';
                    this._startRinging('timer');
                } else {
                    this._timerInput.value = formatDuration(remaining / 1000);
                }
            }
            if (this._alarmArmed && !this._ringing) {
                const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
                if (hhmm === this._alarm && hhmm !== this._lastTriggeredMinute) {
                    this._lastTriggeredMinute = hhmm;
                    this._alarmArmed = false; // one-shot
                    this._startRinging('alarm');
                }
            }
        }

        _startRinging(kind) {
            this._ringing = true;
            this.classList.add('ringing');
            this._updateAlarmUI();
            this._startBeeps();
            clearTimeout(this._ringTimeout);
            this._ringTimeout = setTimeout(() => this._dismissAlarm(), RING_LIMIT_MS);
            this._save();
            this.dispatchEvent(new CustomEvent('binary-clock-alarm', {
                bubbles: true,
                composed: true,
                detail: { kind, alarm: this._alarm, timerDuration: this._timerDuration }
            }));
        }

        /** Stops a ringing alarm/timer (also bound to any tap on the widget while ringing). */
        dismissAlarm() { this._dismissAlarm(); }

        _dismissAlarm() {
            if (!this._ringing) return;
            this._ringing = false;
            this.classList.remove('ringing');
            clearTimeout(this._ringTimeout);
            this._ringTimeout = null;
            this._stopBeeps();
            this._updateAlarmUI();
            this._save();
        }

        _startBeeps() {
            try {
                if (!this._audioCtx) this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                if (this._audioCtx.state === 'suspended') this._audioCtx.resume();
                const beep = () => {
                    try {
                        const ctx = this._audioCtx;
                        const t = ctx.currentTime;
                        for (const off of [0, 0.18]) { // terminal-style double beep
                            const osc = ctx.createOscillator();
                            const gain = ctx.createGain();
                            osc.type = 'square';
                            osc.frequency.value = 880;
                            gain.gain.setValueAtTime(0.0001, t + off);
                            gain.gain.exponentialRampToValueAtTime(0.12, t + off + 0.01);
                            gain.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.12);
                            osc.connect(gain).connect(ctx.destination);
                            osc.start(t + off);
                            osc.stop(t + off + 0.15);
                        }
                    } catch (e) { /* keep flashing even if audio fails */ }
                };
                beep();
                this._beepTimer = setInterval(beep, 1000);
            } catch (e) { /* no audio available: visual ring only */ }
        }

        _stopBeeps() {
            clearInterval(this._beepTimer);
            this._beepTimer = null;
        }

        // --- Stopwatch ---

        /** Elapsed stopwatch time in milliseconds. */
        get stopwatchElapsed() {
            return this._swElapsed + (this._swStart !== null ? Date.now() - this._swStart : 0);
        }
        get stopwatchRunning() { return this._swStart !== null; }

        startStopwatch() {
            if (this._swStart !== null) return;
            this._swStart = Date.now();
            this._updateStopwatchUI();
            this._save();
            this._emitChange();
        }

        stopStopwatch() {
            if (this._swStart === null) return;
            this._swElapsed += Date.now() - this._swStart;
            this._swStart = null;
            this._updateStopwatchUI();
            this._save();
            this._emitChange();
        }

        resetStopwatch() {
            if (this._swStart === null && this._swElapsed === 0 && this._laps.length === 0) return;
            this._swStart = null;
            this._swElapsed = 0;
            this._laps = [];
            this._renderLaps();
            this._updateStopwatchUI();
            this._save();
            this._emitChange();
        }

        /** Records a lap while running; returns {lap, total, split} in ms, or null. */
        lapStopwatch() {
            if (this._swStart === null || this._laps.length >= 99) return null;
            const total = Math.round(this.stopwatchElapsed);
            const split = total - (this._laps.length ? this._laps[this._laps.length - 1] : 0);
            this._laps.push(total);
            this._renderLaps();
            this._save();
            this._emitChange();
            return { lap: this._laps.length, total, split };
        }

        /** Laps as {lap, total, split} objects (ms), oldest first. */
        get stopwatchLaps() {
            return this._laps.map((total, i) => ({
                lap: i + 1,
                total,
                split: total - (i ? this._laps[i - 1] : 0)
            }));
        }

        /** Rebuilds the lap list, newest lap on top so it's visible without scrolling. */
        _renderLaps() {
            this._lapList.hidden = this._laps.length === 0;
            this._lapList.textContent = '';
            const laps = this.stopwatchLaps;
            for (let i = laps.length - 1; i >= 0; i--) {
                const row = document.createElement('div');
                row.className = 'lap-row';
                const n = document.createElement('span');
                n.className = 'lap-n';
                n.textContent = 'L' + laps[i].lap;
                const split = document.createElement('span');
                split.className = 'lap-split';
                split.textContent = '+' + formatStopwatch(laps[i].split);
                const total = document.createElement('span');
                total.className = 'lap-total';
                total.textContent = formatStopwatch(laps[i].total);
                row.append(n, split, total);
                this._lapList.appendChild(row);
            }
        }

        /** Reflects run state onto the row and manages the 100ms display refresh. */
        _updateStopwatchUI() {
            const running = this._swStart !== null;
            this._swGoBtn.textContent = running ? 'STP' : 'GO';
            this._swGoBtn.classList.toggle('active', running);
            this._swLapBtn.disabled = !running;
            this._swDisplay.value = formatStopwatch(this.stopwatchElapsed);
            if (running && this._swTimer === null && this.isConnected) {
                this._swTimer = setInterval(() => {
                    this._swDisplay.value = formatStopwatch(this.stopwatchElapsed);
                }, 100);
            } else if (!running && this._swTimer !== null) {
                clearInterval(this._swTimer);
                this._swTimer = null;
            }
        }

        // --- World clock ---

        get timezones() { return [...this._timezones]; }
        /** Accepts an array of IANA names or a comma-separated string; invalid zones are dropped. */
        set timezones(v) {
            const arr = Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim()).filter(Boolean);
            this._timezones = arr.filter(isValidTimezone).slice(0, MAX_TIMEZONES);
            this._timezonesChanged();
        }

        _timezonesChanged() {
            this._renderTimezones();
            this._updateWorldTimes(new Date());
            this._save();
            this._emitChange();
        }

        /** Rebuilds the world-clock rows (select + live time + remove button). */
        _renderTimezones() {
            this._tzList.textContent = '';
            const names = getTimezoneNames();
            this._timezones.forEach((tz, i) => {
                const row = document.createElement('div');
                row.className = 'tz-row';
                const select = document.createElement('select');
                select.setAttribute('aria-label', 'Timezone');
                for (const name of names) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = name;
                    select.appendChild(opt);
                }
                if (!names.includes(tz)) select.appendChild(new Option(tz, tz));
                select.value = tz;
                select.addEventListener('change', () => {
                    this._timezones[i] = select.value;
                    this._updateWorldTimes(new Date());
                    this._save();
                    this._emitChange();
                });
                const time = document.createElement('span');
                time.className = 'tz-time';
                const del = document.createElement('button');
                del.textContent = 'X';
                del.title = 'Remove Timezone';
                del.addEventListener('click', () => {
                    this._timezones.splice(i, 1);
                    this._timezonesChanged();
                });
                row.append(select, time, del);
                this._tzList.appendChild(row);
            });
        }

        /** Refreshes every world-clock row in the active display mode / hour format. */
        _updateWorldTimes(now) {
            if (!this._timezones.length) return;
            const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const times = this._tzList.querySelectorAll('.tz-time');
            this._timezones.forEach((tz, i) => {
                if (times[i]) this._renderZoneTime(times[i], now, tz, localDate);
            });
        }

        _renderZoneTime(el, now, tz, localDate) {
            try {
                const { h, m, date } = zoneParts(now, tz);
                const dayMark = date > localDate ? ' +1' : (date < localDate ? ' -1' : '');
                let hours = h;
                let meridiem = '';
                if (this._hourMode === '12') {
                    hours = h % 12 || 12;
                    meridiem = h < 12 ? ' AM' : ' PM';
                }
                const hStr = String(hours).padStart(2, '0');
                const mStr = String(m).padStart(2, '0');
                let cells;
                if (this._displayMode === 'bcd') {
                    cells = bitCells(`${decimalToBCD(hStr[0])} ${decimalToBCD(hStr[1])}:${decimalToBCD(mStr[0])} ${decimalToBCD(mStr[1])}`);
                } else if (this._displayMode === 'time') {
                    cells = litCell(hStr + ':' + mStr);
                } else {
                    cells = bitCells(hours.toString(2).padStart(TIME_STD_BITS, '0') + ':' + m.toString(2).padStart(TIME_STD_BITS, '0'));
                }
                renderCells(el, cells.concat(auxCell(meridiem), auxCell(dayMark)));
            } catch (e) {
                renderCells(el, [{ ch: '?', cls: 'bit sep' }]);
            }
        }

        // --- Blocktime ---

        /**
         * The Year 2038 position of the clock's own epoch reading:
         * `{epoch, signBit, secondsLeft, overflowAt, wrapsTo}`. The U: row in the
         * BLK panel renders exactly this word, sign bit highlighted.
         */
        get y2038() {
            const epoch = Math.floor(Date.now() / 1000);
            return {
                epoch,
                signBit: (epoch >>> 31) & 1,
                secondsLeft: Y2038_LIMIT - epoch,
                overflowAt: new Date(Y2038_LIMIT * 1000).toISOString(),
                wrapsTo: new Date(Y2038_WRAP * 1000).toISOString()
            };
        }

        /** Height of the last fetched Ethereum head block, or null before the first fetch. */
        get blockHeight() { return this._block ? this._block.height : null; }
        /** Unix timestamp (seconds) of that block, or null. */
        get blockTimestamp() { return this._block ? this._block.ts : null; }

        _startBlockPolling() {
            if (!this.isConnected) return;
            this._fetchBlock();
            clearInterval(this._blkTimer);
            this._blkTimer = setInterval(() => this._fetchBlock(), BLOCK_POLL_MS);
        }

        _stopBlockPolling() {
            clearInterval(this._blkTimer);
            this._blkTimer = null;
        }

        /** Fetches the head block from the first RPC endpoint that answers, sticking with it. */
        async _fetchBlock() {
            if (this._blkFetching || document.hidden) return;
            this._blkFetching = true;
            const custom = this.getAttribute('rpc');
            const urls = custom ? [custom] : DEFAULT_RPC_URLS;
            for (let i = 0; i < urls.length; i++) {
                const at = (this._rpcIndex + i) % urls.length;
                try {
                    const res = await fetch(urls[at], {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', false] })
                    });
                    const b = (await res.json())?.result;
                    const height = parseInt(b?.number, 16);
                    const ts = parseInt(b?.timestamp, 16);
                    if (Number.isFinite(height) && Number.isFinite(ts)) {
                        this._rpcIndex = at;
                        this._block = { height, ts };
                        this._renderBlock(new Date());
                        break;
                    }
                } catch (e) { /* endpoint down or offline: try the next */ }
            }
            this._blkFetching = false;
        }

        /** B: head block height · T: its timestamp as clock time (+age) · U: live Unix epoch. */
        _renderBlock(now) {
            if (this._blkPanel.hidden) return;
            const epoch = Math.floor(now.getTime() / 1000);
            const asWord = (n) => (this._displayMode === 'time') ? litCell(String(n)) : bitCells(groupBits(n, EPOCH_BITS));
            // U: is a signed 32-bit Unix time — the Year 2038 word itself.
            const y2038 = y2038Remaining(epoch);
            renderCells(this._blkEpochEl, (this._displayMode === 'time'
                ? litCell(String(epoch))
                : epochCells(epoch)).concat(auxCell(' ' + y2038.label)));
            if (!this._block) {
                renderCells(this._blkHeightEl, auxCell('...'));
                renderCells(this._blkTimeEl, auxCell('...'));
                return;
            }
            renderCells(this._blkHeightEl, asWord(this._block.height));
            const bd = new Date(this._block.ts * 1000);
            const age = Math.max(0, epoch - this._block.ts);
            renderCells(this._blkTimeEl,
                this._timeCells(bd.getHours(), bd.getMinutes(), bd.getSeconds()).concat(auxCell(` +${age}s`)));
        }

        /** Cells for an H:M:S reading in the active display mode / hour format. */
        _timeCells(h24, m, s) {
            let hours = h24;
            let meridiem = '';
            if (this._hourMode === '12') {
                hours = h24 % 12 || 12;
                meridiem = h24 < 12 ? ' AM' : ' PM';
            }
            const hStr = String(hours).padStart(2, '0');
            const mStr = String(m).padStart(2, '0');
            const sStr = String(s).padStart(2, '0');
            let cells;
            if (this._displayMode === 'bcd') {
                cells = bitCells([hStr, mStr, sStr]
                    .map((d) => decimalToBCD(d[0]) + ' ' + decimalToBCD(d[1])).join(':'));
            } else if (this._displayMode === 'time' || this._displayMode === 'roman'
                       || this._displayMode === 'analog') {
                // world-clock / blocktime rows have no dial — in the analog modes they
                // fall back to the decimal readout rather than pretending
                cells = litCell(`${hStr}:${mStr}:${sStr}`);
            } else {
                cells = bitCells(hours.toString(2).padStart(TIME_STD_BITS, '0') + ':'
                    + m.toString(2).padStart(TIME_STD_BITS, '0') + ':'
                    + s.toString(2).padStart(TIME_STD_BITS, '0'));
            }
            return cells.concat(auxCell(meridiem));
        }

        _emitChange() {
            this.dispatchEvent(new CustomEvent('binary-clock-change', {
                bubbles: true,
                composed: true,
                detail: {
                    displayMode: this._displayMode,
                    hourMode: this._hourMode,
                    dateMode: this._dateMode,
                    theme: this._theme,
                    alarm: this._alarm,
                    alarmArmed: this._alarmArmed,
                    timerRunning: this._timerEnd !== null,
                    stopwatchRunning: this._swStart !== null,
                    timezones: [...this._timezones]
                }
            }));
        }

        /** Updates the display-mode button's label, hover explanation, and active appearance. */
        _updateBcdButtonAppearance() {
            this._toggleBcdBtn.textContent = DISPLAY_MODE_LABELS[this._displayMode];
            this._toggleBcdBtn.title = DISPLAY_MODE_TITLES[this._displayMode];
            this._toggleBcdBtn.classList.toggle('active', this._displayMode !== 'binary');
        }

        /** Updates the DATE toggle button's active appearance. */
        _updateDateButtonAppearance() {
            this._toggleDateBtn.classList.toggle('active', this._dateMode === 'human');
        }

        /** The 12/24 button is labeled with the hour format it will switch TO. */
        _updateHourButtonText() {
            this._toggleHourBtn.textContent = (this._hourMode === '24') ? '12H' : '24H';
        }

        // --- Clock ---

        /**
         * Fill targets (s+1)/60 so the 1s linear transition sweeps the bar
         * continuously, reaching 100% exactly as the minute rolls over.
         */
        _updateSecondsBar(seconds) {
            const fill = this._secondsFill;
            if (seconds < this._prevSeconds) {
                // Minute rollover (or backwards clock jump): snap back, don't animate.
                fill.style.transition = 'none';
                fill.style.width = `${(seconds / 60) * 100}%`;
                void fill.offsetWidth; // flush styles so the next change animates
                fill.style.transition = '';
            }
            this._prevSeconds = seconds;
            fill.style.width = `${((seconds + 1) / 60) * 100}%`;
            this._secondsBar.setAttribute('aria-valuenow', String(seconds));
        }

        _tick() {
            clearTimeout(this._timer);
            this._updateClock();
            // Self-aligning: fire just after the next second boundary, no drift.
            const delay = 1000 - (Date.now() % 1000) + 5;
            this._timer = setTimeout(() => this._tick(), delay);
        }

        _onVisibilityChange() {
            if (!document.hidden) {
                this._updateClock();
                if (!this._blkPanel.hidden) this._fetchBlock(); // catch up after time away
            }
        }

        /** Builds the dial once per numeral set, then only rotates the hands each tick.
         *  Hour hand creeps with minutes, minute hand with seconds; the second hand steps —
         *  the same 1 Hz drift-free tick that drives every other mode. */
        _renderAnalog(now, rawHours24) {
            const numerals = this._displayMode; // 'roman' | 'analog'
            if (this._analogNumerals !== numerals) {
                this._analogWrap.innerHTML = analogFaceSVG(numerals === 'roman');
                this._analogNumerals = numerals;
                this._anaH = this._analogWrap.querySelector('.ana-hand-h');
                this._anaM = this._analogWrap.querySelector('.ana-hand-m');
                this._anaS = this._analogWrap.querySelector('.ana-hand-s');
            }
            const s = now.getSeconds(), m = now.getMinutes(), h = rawHours24 % 12;
            this._anaH.style.transform = `rotate(${h * 30 + m / 2}deg)`;
            this._anaM.style.transform = `rotate(${m * 6 + s / 10}deg)`;
            this._anaS.style.transform = `rotate(${s * 6}deg)`;
        }

        _updateClock() {
            try {
                const now = new Date();

                // 1. Update Date (Standard Binary, or Human-Readable when toggled)
                if (this._dateMode === 'human') {
                    renderCells(this._yearEl, litCell(String(now.getFullYear())));
                    renderCells(this._monthEl, litCell(MONTH_NAMES[now.getMonth()]));
                    renderCells(this._dayEl, litCell(String(now.getDate()).padStart(2, '0')));
                } else {
                    renderCells(this._yearEl, bitCells(now.getFullYear().toString(2).padStart(YEAR_BITS, '0')));
                    renderCells(this._monthEl, bitCells((now.getMonth() + 1).toString(2).padStart(MONTH_BITS, '0')));
                    renderCells(this._dayEl, bitCells(now.getDate().toString(2).padStart(DAY_BITS, '0')));
                }

                // 2. Process Hours based on 12/24 mode
                const rawHours24 = now.getHours(); // 0-23
                let displayHours;
                if (this._hourMode === '12') {
                    displayHours = rawHours24 % 12;
                    if (displayHours === 0) displayHours = 12;
                } else {
                    displayHours = rawHours24;
                }

                const hoursStr = String(displayHours).padStart(2, '0');
                const minutesStr = String(now.getMinutes()).padStart(2, '0');
                const secondsStr = String(now.getSeconds()).padStart(2, '0');

                // 3. Update Time Display (Based on displayMode Binary/BCD/Decimal/Analog).
                // In 12h mode every encoding carries a dim AM/PM annotation.
                const meridiem = (this._hourMode === '12') ? (rawHours24 < 12 ? ' AM' : ' PM') : '';
                const analog = this._displayMode === 'roman' || this._displayMode === 'analog';
                this._analogWrap.hidden = !analog;
                for (const el of [this._hoursEl, this._minutesEl, this._secondsEl])
                    el.parentElement.hidden = analog;   // the dial replaces the H/M/S rows
                if (analog) {
                    this._renderAnalog(now, rawHours24);
                } else if (this._displayMode === 'bcd') {
                    renderCells(this._hoursEl,
                        bitCells(decimalToBCD(hoursStr[0]) + ' ' + decimalToBCD(hoursStr[1])).concat(auxCell(meridiem)));
                    renderCells(this._minutesEl, bitCells(decimalToBCD(minutesStr[0]) + ' ' + decimalToBCD(minutesStr[1])));
                    renderCells(this._secondsEl, bitCells(decimalToBCD(secondsStr[0]) + ' ' + decimalToBCD(secondsStr[1])));
                } else if (this._displayMode === 'time') {
                    renderCells(this._hoursEl, litCell(hoursStr).concat(auxCell(meridiem)));
                    renderCells(this._minutesEl, litCell(minutesStr));
                    renderCells(this._secondsEl, litCell(secondsStr));
                } else {
                    // One 8-position byte per row; equal widths keep the
                    // place-value columns aligned across H/M/S.
                    renderCells(this._hoursEl, bitCells(displayHours.toString(2).padStart(TIME_STD_BITS, '0')).concat(auxCell(meridiem)));
                    renderCells(this._minutesEl, bitCells(parseInt(minutesStr, 10).toString(2).padStart(TIME_STD_BITS, '0')));
                    renderCells(this._secondsEl, bitCells(parseInt(secondsStr, 10).toString(2).padStart(TIME_STD_BITS, '0')));
                }

                // 4. Thin strip below the time rows sweeps toward the next minute
                this._updateSecondsBar(parseInt(secondsStr, 10));

                // 5. Alarm & countdown (active in every display mode)
                this._checkAlarm(now);

                // 6. World clock rows follow the active display mode
                this._updateWorldTimes(now);

                // 7. Blocktime panel (epoch ticks every second; block rows on fetch)
                this._renderBlock(now);
            } catch (error) {
                console.error('Error during clock update:', error);
            }
        }
    }

    customElements.define('binary-clock', BinaryClockElement);
})();
