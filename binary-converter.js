// binary-converter.js
// <binary-converter> — a self-contained text ↔ binary converter widget.
// Companion to <binary-clock>: same terminal face, same 8-bit space-separated
// dialect (see https://github.com/Professor-Codephreak/binarytotext).
// Drag the frame to move, bottom-right grip to resize. Position, scale, and
// direction persist in localStorage per storage-key.
// License: BANKON
'use strict';

(() => {
    if (typeof customElements === 'undefined' || customElements.get('binary-converter')) return;

    const MODES = ['text2bin', 'bin2text'];
    const MODE_LABELS = { text2bin: 'TXT→BIN', bin2text: 'BIN→TXT' };
    const MODE_TITLES = {
        text2bin: 'Converting text to binary — each character becomes one 8-bit byte. Click to convert binary back to text.',
        bin2text: 'Converting binary to text — space-separated 8-bit bytes become characters. Click to convert text to binary.'
    };
    const PLACEHOLDERS = {
        text2bin: 'type text here',
        bin2text: '01001000 01100101 01101100 01101100 01101111'
    };

    const DEFAULT_BASE = 20;
    const MIN_BASE = 12;
    const MAX_BASE = 48;
    const DRAG_THRESHOLD = 5;
    const STORAGE_PREFIX = 'binary-converter:v1:';
    const FONT_LINK_ID = 'binary-clock-font-vt323'; // shared with <binary-clock>

    let autoIndex = 0;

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

    // Colors follow the clock's custom properties so both widgets theme together.
    const STYLES = `
        * { box-sizing: border-box; margin: 0; padding: 0; }

        :host {
            --_c: var(--binary-clock-color, #00ff00);
            --_dim: var(--binary-clock-dim-color, #005000);
            --_bg: var(--binary-clock-bg, rgba(0, 20, 0, 0.9));
            --_glow: var(--_c);
            --_hi: #aaffaa;
            --_err: var(--binary-converter-error-color, #ffaa00);
            position: fixed;
            left: 0;
            top: 0;
            z-index: var(--binary-clock-z, 2147483000);
            display: block;
            width: max-content;
            font-size: var(--base-font-size, 20px);
            font-family: 'VT323', 'Courier New', monospace;
            color: var(--_c);
            line-height: 1.4;
            cursor: grab;
            touch-action: none;
            user-select: none;
            -webkit-user-select: none;
        }
        :host(.light) {
            --_c: var(--binary-clock-color-light, #007700);
            --_dim: var(--binary-clock-dim-color-light, #77aa77);
            --_bg: var(--binary-clock-bg-light, rgba(240, 252, 240, 0.93));
            --_glow: rgba(0, 160, 0, 0.4);
            --_hi: #005500;
        }
        :host([hidden]) { display: none; }
        :host(.dragging) { cursor: grabbing; }

        .face {
            position: relative;
            padding: 0.6em 0.8em 0.8em;
            border: 0.069em solid var(--_c);
            background-color: var(--_bg);
            box-shadow: 0 0 0.52em var(--_glow);
            width: 17em;
            transition: box-shadow 0.25s ease-out;
        }
        :host(.dragging) .face { box-shadow: 0 0 0.9em var(--_glow); }

        .head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.5em;
            padding-bottom: 0.4em;
            margin-bottom: 0.5em;
            border-bottom: 0.035em dashed var(--_dim);
        }
        .title {
            font-size: 0.8em;
            letter-spacing: 0.08em;
            text-shadow: 0 0 0.22em var(--_glow);
            white-space: nowrap;
        }
        .btns { display: flex; gap: 0.25em; }

        button {
            background-color: transparent;
            border: 0.058em solid var(--_c);
            color: var(--_c);
            text-shadow: 0 0 0.22em var(--_glow);
            padding: 0.12em 0.4em;
            font-family: inherit;
            font-size: 0.7em;
            cursor: pointer;
            transition: color 0.3s, border-color 0.3s, box-shadow 0.3s;
            border-radius: 0.174em;
            line-height: 1;
            white-space: nowrap;
        }
        button:hover { color: var(--_hi); border-color: var(--_hi); }
        button.active { box-shadow: 0 0 0.29em var(--_glow); }

        label {
            display: block;
            font-size: 0.7em;
            color: var(--_c);
            text-shadow: 0 0 0.22em var(--_glow);
            letter-spacing: 0.06em;
            margin-bottom: 0.15em;
        }

        textarea, .out {
            display: block;
            width: 100%;
            background: transparent;
            border: 0.058em solid var(--_dim);
            border-radius: 0.174em;
            color: var(--_c);
            font-family: inherit;
            font-size: 0.8em;
            line-height: 1.35;
            padding: 0.3em 0.4em;
            letter-spacing: 0.05em;
            word-break: break-all;
            white-space: pre-wrap;
            overflow-y: auto;
            user-select: text;
            -webkit-user-select: text;
        }
        textarea {
            resize: none;
            height: 3.6em;
            cursor: text;
        }
        textarea:focus { outline: none; border-color: var(--_c); box-shadow: 0 0 0.29em var(--_glow); }
        textarea::placeholder { color: var(--_dim); }

        .out {
            min-height: 3.6em;
            max-height: 7em;
            margin-bottom: 0.1em;
            text-shadow: 0 0 0.2em var(--_glow);
        }
        .out.empty { color: var(--_dim); text-shadow: none; }
        .out.error { color: var(--_err); border-color: var(--_err); text-shadow: none; }

        .row { margin-bottom: 0.5em; }
        .foot { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; }
        .count { font-size: 0.65em; color: var(--_dim); white-space: nowrap; }

        .handle {
            position: absolute;
            width: 0.9em;
            height: 0.9em;
            opacity: 0;
            transition: opacity 0.25s;
            z-index: 6;
            right: -0.2em;
            bottom: -0.2em;
            cursor: nwse-resize;
            border-right: 0.07em solid var(--_c);
            border-bottom: 0.07em solid var(--_c);
        }
        :host(:hover) .handle, :host(.dragging) .handle { opacity: 0.75; }
        :host(:hover) .handle:hover { opacity: 1; }
        @media (pointer: coarse) {
            .handle { opacity: 0.3; width: 1.3em; height: 1.3em; }
        }
    `;

    const TEMPLATE = `
        <div class="face">
            <div class="head">
                <span class="title" id="title">TXT&#8594;BIN</span>
                <div class="btns">
                    <button id="swap-btn" title="Swap conversion direction">SWAP</button>
                    <button id="copy-btn" title="Copy the result">COPY</button>
                    <button id="clear-btn" title="Clear">CLR</button>
                </div>
            </div>
            <div class="row">
                <label for="in" id="in-label">IN</label>
                <textarea id="in" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
            </div>
            <div class="row">
                <label for="out" id="out-label">OUT</label>
                <div class="out empty" id="out" role="status" aria-live="polite" aria-label="Conversion result"></div>
            </div>
            <div class="foot"><span class="count" id="count"></span></div>
            <div class="handle" title="Drag to resize"></div>
        </div>
    `;

    let sharedSheet = null;
    try {
        sharedSheet = new CSSStyleSheet();
        sharedSheet.replaceSync(STYLES);
    } catch (e) {
        sharedSheet = null;
    }

    /** Text → space-separated 8-bit bytes (UTF-8, so non-ASCII works too). */
    function textToBinary(text) {
        const bytes = new TextEncoder().encode(text);
        const out = new Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) out[i] = bytes[i].toString(2).padStart(8, '0');
        return out.join(' ');
    }

    /**
     * Space-separated (or unbroken) 8-bit binary → text.
     * Returns {text} or {error} with a message naming the offending segment.
     */
    function binaryToText(input) {
        const s = String(input).trim();
        if (!s) return { text: '' };
        let tokens;
        if (/\s/.test(s)) {
            tokens = s.split(/\s+/);
        } else if (/^[01]+$/.test(s) && s.length % 8 === 0) {
            tokens = s.match(/.{8}/g); // unbroken stream: chunk it into bytes
        } else if (/^[01]+$/.test(s)) {
            return { error: `Error: ${s.length} bits is not a whole number of 8-bit bytes.` };
        } else {
            tokens = [s];
        }
        const bytes = new Uint8Array(tokens.length);
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i];
            if (!/^[01]+$/.test(t)) {
                return { error: `Error: invalid binary segment -> '${t}'. Only 0 and 1 are allowed.` };
            }
            if (t.length !== 8) {
                return { error: `Error: each segment must be 8 bits. Error at -> '${t}' (${t.length}).` };
            }
            bytes[i] = parseInt(t, 2);
        }
        try {
            return { text: new TextDecoder('utf-8', { fatal: false }).decode(bytes) };
        } catch (e) {
            return { error: 'Error: could not decode those bytes as text.' };
        }
    }

    class BinaryConverterElement extends HTMLElement {
        static get observedAttributes() { return ['mode', 'theme']; }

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

            this._titleEl = root.getElementById('title');
            this._swapBtn = root.getElementById('swap-btn');
            this._copyBtn = root.getElementById('copy-btn');
            this._clearBtn = root.getElementById('clear-btn');
            this._inEl = root.getElementById('in');
            this._outEl = root.getElementById('out');
            this._inLabel = root.getElementById('in-label');
            this._outLabel = root.getElementById('out-label');
            this._countEl = root.getElementById('count');
            this._handle = root.querySelector('.handle');

            this._mode = 'text2bin';
            this._theme = 'dark';
            this._base = DEFAULT_BASE;
            this._pos = { x: 0, y: 0 };
            this._pendingPos = null;
            this._autoPlaced = false;
            this._drag = null;
            this._saveTimer = null;
            this._initialized = false;

            this._onWindowResize = this._onWindowResize.bind(this);

            this._swapBtn.addEventListener('click', () => {
                this._setMode(this._mode === 'text2bin' ? 'bin2text' : 'text2bin');
            });
            this._copyBtn.addEventListener('click', () => this._copyResult());
            this._clearBtn.addEventListener('click', () => {
                this._inEl.value = '';
                this._convert();
                this._inEl.focus();
            });
            this._inEl.addEventListener('input', () => this._convert());

            this.addEventListener('pointerdown', (e) => this._onPointerDown(e));
            this.addEventListener('pointermove', (e) => this._onPointerMove(e));
            this.addEventListener('pointerup', (e) => this._onPointerUp(e));
            this.addEventListener('pointercancel', (e) => this._onPointerUp(e));
            this.addEventListener('dragstart', (e) => e.preventDefault());
        }

        // --- Lifecycle ---

        connectedCallback() {
            ensureFontLoaded();
            if (!this._initialized) {
                this._initialized = true;
                this._storageKey = this.getAttribute('storage-key') || `bcv${autoIndex++}`;
                this._restoreState();
                this._applyMode();
                this._applyTheme();
                this._convert();
                this._applyBase();
                this._placeInitially();
            }
            window.addEventListener('resize', this._onWindowResize);
        }

        disconnectedCallback() {
            window.removeEventListener('resize', this._onWindowResize);
            if (this._saveTimer) this._save();
        }

        attributeChangedCallback(name, oldValue, newValue) {
            if (!this._initialized || oldValue === newValue) return;
            if (name === 'mode') this._setMode(newValue);
            else if (name === 'theme') this._setTheme(newValue);
        }

        // --- Public API ---

        get mode() { return this._mode; }
        set mode(v) { this._setMode(String(v)); }
        get theme() { return this._theme; }
        set theme(v) { this._setTheme(String(v)); }
        /** Current input text. */
        get value() { return this._inEl.value; }
        set value(v) { this._inEl.value = String(v ?? ''); this._convert(); }
        /** Current conversion result (empty string when the input is invalid). */
        get result() { return this._error ? '' : this._outEl.textContent; }

        /** Convert without touching the widget: static-style helpers. */
        static toBinary(text) { return textToBinary(String(text)); }
        static toText(binary) { return binaryToText(binary); }

        clearSavedState() {
            try { localStorage.removeItem(STORAGE_PREFIX + this._storageKey); } catch (e) { /* ignore */ }
        }

        // --- State ---

        _restoreState() {
            const saved = this._loadState();
            const mode = saved?.mode ?? this.getAttribute('mode');
            if (MODES.includes(mode)) this._mode = mode;
            const theme = saved?.theme ?? this.getAttribute('theme');
            if (theme === 'dark' || theme === 'light') this._theme = theme;
            const base = saved?.base ?? parseFloat(this.getAttribute('scale'));
            if (Number.isFinite(base)) this._base = Math.min(MAX_BASE, Math.max(MIN_BASE, base));
            const x = saved?.x ?? parseFloat(this.getAttribute('x'));
            const y = saved?.y ?? parseFloat(this.getAttribute('y'));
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
                    mode: this._mode,
                    theme: this._theme
                }));
            } catch (e) { /* storage full or unavailable */ }
        }

        _saveDebounced() {
            clearTimeout(this._saveTimer);
            this._saveTimer = setTimeout(() => this._save(), 200);
        }

        // --- Conversion ---

        _setMode(mode) {
            if (!MODES.includes(mode) || mode === this._mode) return;
            // Swapping feeds the previous result back in, so a round trip is one click.
            const prev = this._error ? '' : this._outEl.textContent;
            this._mode = mode;
            this._applyMode();
            if (prev) this._inEl.value = prev;
            this._convert();
            this._save();
            this._emitChange();
        }

        _applyMode() {
            this._titleEl.textContent = MODE_LABELS[this._mode];
            this._swapBtn.title = MODE_TITLES[this._mode];
            this._inEl.placeholder = PLACEHOLDERS[this._mode];
            const toBin = this._mode === 'text2bin';
            this._inLabel.textContent = toBin ? 'TEXT' : 'BINARY';
            this._outLabel.textContent = toBin ? 'BINARY' : 'TEXT';
            this._inEl.setAttribute('aria-label', toBin ? 'Text to convert' : 'Binary to convert');
        }

        _setTheme(theme) {
            if ((theme !== 'dark' && theme !== 'light') || theme === this._theme) return;
            this._theme = theme;
            this._applyTheme();
            this._save();
        }

        _applyTheme() {
            this.classList.toggle('light', this._theme === 'light');
        }

        _convert() {
            const input = this._inEl.value;
            this._error = false;
            if (!input.trim()) {
                this._outEl.textContent = this._mode === 'text2bin' ? 'binary appears here' : 'text appears here';
                this._outEl.className = 'out empty';
                this._countEl.textContent = '';
                return;
            }
            if (this._mode === 'text2bin') {
                const bin = textToBinary(input);
                this._outEl.textContent = bin;
                this._outEl.className = 'out';
                const bytes = bin ? bin.split(' ').length : 0;
                this._countEl.textContent = `${bytes} byte${bytes === 1 ? '' : 's'} · ${bytes * 8} bits`;
            } else {
                const res = binaryToText(input);
                if (res.error) {
                    this._error = true;
                    this._outEl.textContent = res.error;
                    this._outEl.className = 'out error';
                    this._countEl.textContent = '';
                } else {
                    this._outEl.textContent = res.text;
                    this._outEl.className = 'out';
                    const chars = [...res.text].length;
                    this._countEl.textContent = `${chars} char${chars === 1 ? '' : 's'}`;
                }
            }
            this._emitChange();
        }

        async _copyResult() {
            const text = this._outEl.classList.contains('empty') ? '' : this._outEl.textContent;
            if (!text || this._error) return;
            try {
                await navigator.clipboard.writeText(text);
                const prev = this._copyBtn.textContent;
                this._copyBtn.textContent = 'OK';
                this._copyBtn.classList.add('active');
                setTimeout(() => {
                    this._copyBtn.textContent = prev;
                    this._copyBtn.classList.remove('active');
                }, 900);
            } catch (e) { /* clipboard blocked: the text is selectable anyway */ }
        }

        _emitChange() {
            this.dispatchEvent(new CustomEvent('binary-converter-change', {
                bubbles: true,
                composed: true,
                detail: { mode: this._mode, value: this._inEl.value, result: this.result, error: this._error }
            }));
        }

        // --- Placement / drag / resize ---

        _placeInitially() {
            this.style.visibility = 'hidden';
            requestAnimationFrame(() => {
                if (!this.isConnected) { this.style.visibility = ''; return; }
                const rect = this.getBoundingClientRect();
                const pos = this._pendingPos || {
                    x: Math.max(0, window.innerWidth - rect.width - 40),
                    y: Math.max(0, window.innerHeight - rect.height - 60)
                };
                this._autoPlaced = !this._pendingPos;
                this._pendingPos = null;
                this._pos = this._clampPos(pos, rect);
                this._applyPos();
                this.style.visibility = '';
            });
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

        _onWindowResize() {
            this._pos = this._clampPos(this._pos);
            this._applyPos();
            this._saveDebounced();
        }

        _onPointerDown(e) {
            if (this._drag || e.button !== 0) return;
            const path = e.composedPath();
            // The text field and buttons keep their native behavior.
            if (path.some((n) => n.tagName === 'BUTTON' || n.tagName === 'TEXTAREA')) return;
            const onHandle = path.includes(this._handle);
            // Selecting the output text must not drag the widget.
            if (!onHandle && path.includes(this._outEl)) return;

            const rect = this.getBoundingClientRect();
            this._drag = {
                mode: onHandle ? 'resize' : 'move',
                pointerId: e.pointerId,
                active: onHandle,
                startX: e.clientX,
                startY: e.clientY,
                startPos: { ...this._pos },
                startBase: this._base,
                centerX: rect.left + rect.width / 2,
                centerY: rect.top + rect.height / 2
            };
            if (this._drag.active) this.classList.add('dragging');
            this.setPointerCapture(e.pointerId);
            e.preventDefault();
        }

        _onPointerMove(e) {
            const d = this._drag;
            if (!d || e.pointerId !== d.pointerId) return;
            const dx = e.clientX - d.startX;
            const dy = e.clientY - d.startY;
            if (!d.active) {
                if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
                d.active = true;
                this.classList.add('dragging');
            }
            if (d.mode === 'move') {
                this._pos = this._clampPos({ x: d.startPos.x + dx, y: d.startPos.y + dy });
                this._applyPos();
            } else {
                const startDiag = Math.hypot(d.startX - d.centerX, d.startY - d.centerY) || 1;
                const newDiag = Math.hypot(e.clientX - d.centerX, e.clientY - d.centerY);
                this._base = Math.min(MAX_BASE, Math.max(MIN_BASE, d.startBase * (newDiag / startDiag)));
                this._applyBase();
                this._pos = this._clampPos(this._pos);
                this._applyPos();
            }
            this._saveDebounced();
        }

        _onPointerUp(e) {
            const d = this._drag;
            if (!d || e.pointerId !== d.pointerId) return;
            const wasActive = d.active;
            this._drag = null;
            this.classList.remove('dragging');
            if (wasActive) this._save();
        }
    }

    customElements.define('binary-converter', BinaryConverterElement);
})();
