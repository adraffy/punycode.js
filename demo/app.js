import { decodeLabelCodePoints, encodeLabel, isHostname, isSurrogate } from '../dist/index.js';

/** @typedef {'unicode' | 'punycode'} Source */
/** @typedef {'ok' | 'warn' | 'bad'} Level */
/** @typedef {{ level: Level, text: string }} Note */
/** @typedef {{ cps: number[], punycode: string, notes: Note[], failed: boolean }} Row */

/** @type {Record<Level, string>} */
const ICONS = { ok: '✓', warn: '⚠', bad: '✗' };

const unicodeField = byId('unicode', HTMLInputElement);
const punycodeField = byId('punycode', HTMLInputElement);
const splitCheck = byId('split', HTMLInputElement);
const errorBox = byId('error', HTMLElement);
const results = byId('results', HTMLElement);
const help = byId('help', HTMLElement);
const dnsCheck = byId('check-dns', HTMLElement);
const urlCheck = byId('check-url', HTMLElement);
const labelRows = byId('labels', HTMLElement);

/** @type {Source} */
let source = 'unicode';

for (const button of document.querySelectorAll('#examples button')) {
	if (!(button instanceof HTMLButtonElement)) continue;
	const text = button.textContent ?? '';
	const kind = 'punycode' in button.dataset ? 'punycode' : 'unicode';
	try {
		button.title =
			kind === 'punycode'
				? String.fromCodePoint(...decodeLabelCodePoints(text))
				: unescapeText(text)
						.split('.')
						.map((label) => encodeLabel(label))
						.join('.');
	} catch (err) {
		button.title = message(err);
	}
	button.addEventListener('click', () => setInput(kind, text));
}

unicodeField.addEventListener('input', () => setSource('unicode'));
punycodeField.addEventListener('input', () => setSource('punycode'));
splitCheck.addEventListener('change', update);
window.addEventListener('hashchange', readHash);

byId('escape', HTMLButtonElement).addEventListener('click', () => {
	let raw;
	try {
		raw = unescapeText(unicodeField.value);
	} catch (err) {
		showError(err);
		return;
	}
	const forms = [...new Set([raw, escapeText(raw, false), escapeText(raw, true)])];
	setInput('unicode', forms[(forms.indexOf(unicodeField.value) + 1) % forms.length] ?? raw);
});

const shareButton = byId('share', HTMLButtonElement);
shareButton.addEventListener('click', () => copy(shareButton, location.href));

for (const button of document.querySelectorAll('button.copy')) {
	if (!(button instanceof HTMLButtonElement)) continue;
	const field = byId(button.dataset.for ?? '', HTMLInputElement);
	button.addEventListener('click', () => copy(button, field.value));
}

readHash();

/**
 * @param {Source} kind
 * @param {string} value
 */
function setInput(kind, value) {
	(kind === 'unicode' ? unicodeField : punycodeField).value = value;
	setSource(kind);
}

/** @param {Source} kind */
function setSource(kind) {
	source = kind;
	update();
}

function readHash() {
	const match = /^#([up])=(.*)$/s.exec(location.hash);
	if (!match) {
		update();
		return;
	}
	const [, key, encoded = ''] = match;
	let value = encoded;
	try {
		value = decodeURIComponent(encoded);
	} catch {}
	setInput(key === 'p' ? 'punycode' : 'unicode', value);
}

/** @param {string} value */
function writeHash(value) {
	const url = value
		? `#${source === 'punycode' ? 'p' : 'u'}=${encodeURIComponent(value)}`
		: location.pathname + location.search;
	history.replaceState(null, '', url);
}

function update() {
	const input = source === 'unicode' ? unicodeField : punycodeField;
	const output = source === 'unicode' ? punycodeField : unicodeField;
	const value = input.value;
	writeHash(value);
	input.classList.remove('error');
	output.classList.remove('error');
	errorBox.hidden = true;
	help.hidden = !!value;
	results.hidden = true;
	if (!value) {
		output.value = '';
		return;
	}

	let text;
	try {
		text = source === 'unicode' ? unescapeText(value) : value;
	} catch (err) {
		input.classList.add('error');
		output.value = '';
		showError(err);
		return;
	}
	const split = splitCheck.checked;
	const labels = split ? text.split('.') : [text];
	const rows = labels.map((label) => (source === 'unicode' ? fromUnicode(label) : fromPunycode(label)));
	// unsplit input may contain dots, so only the DNS check applies to it
	if (split) {
		rows.forEach((row, i) => {
			if (row.failed) return;
			if (i > 0 && i === rows.length - 1 && !row.cps.length) {
				// a single trailing dot is allowed: it is the DNS root, not a label
				row.notes.push({ level: 'ok', text: 'Root (trailing dot)' });
			} else {
				row.notes.push(...hostnameNotes(row.punycode));
			}
		});
	}
	renderRows(rows);
	results.hidden = false;

	const failed = rows.findIndex((row) => row.failed);
	if (failed >= 0) {
		input.classList.add('error');
		output.value = '';
		showError(`Label ${failed + 1}: ${rows[failed]?.notes[0]?.text}`);
		renderNote(dnsCheck, { level: 'bad', text: 'Invalid Punycode' });
		renderNote(urlCheck, { level: 'bad', text: 'Invalid Punycode' });
		return;
	}

	const unicode = rows.map((row) => String.fromCodePoint(...row.cps)).join('.');
	const punycode = rows.map((row) => row.punycode).join('.');
	output.value = source === 'unicode' ? punycode : unicode;
	renderNote(dnsCheck, checkHostname(punycode));
	renderNote(urlCheck, checkURL(unicode, punycode));
}

/**
 * @param {string} label
 * @returns {Row}
 */
function fromUnicode(label) {
	const cps = Array.from(label, (ch) => ch.codePointAt(0) ?? 0);
	const punycode = encodeLabel(cps, true);
	/** @type {Note[]} */
	const notes = [];
	if (cps.some(isSurrogate)) {
		notes.push({ level: 'warn', text: 'Contains an unpaired surrogate' });
	}
	return { cps, punycode, notes, failed: false };
}

/**
 * @param {string} label
 * @returns {Row}
 */
function fromPunycode(label) {
	let cps;
	try {
		cps = decodeLabelCodePoints(label);
	} catch (err) {
		return { cps: [], punycode: label, notes: [{ level: 'bad', text: message(err) }], failed: true };
	}
	/** @type {Note[]} */
	const notes = [];
	const canonical = encodeLabel(cps, true);
	if (canonical !== label) {
		notes.push({ level: 'warn', text: `Not canonical, expected ${canonical}` });
	}
	if (cps.some(isSurrogate)) {
		const asString = encodeLabel(String.fromCodePoint(...cps), true);
		notes.push({
			level: 'warn',
			text:
				asString === canonical
					? 'Contains an unpaired surrogate: not valid as a string'
					: `Contains surrogates: as a string, this is ${asString}`,
		});
	}
	return { cps, punycode: label, notes, failed: false };
}

/**
 * Explains why a label is not a valid hostname label (RFC 1123).
 * @param {string} label
 * @returns {Note[]}
 */
function hostnameNotes(label) {
	/** @type {Note[]} */
	const notes = [];
	if (!label) {
		notes.push({ level: 'bad', text: 'Empty label' });
	} else {
		if (label.length > 63) {
			notes.push({ level: 'bad', text: `${label.length} characters, hostname labels allow 63` });
		}
		if (/[^a-z0-9-]/i.test(label)) {
			notes.push({ level: 'bad', text: 'Hostname labels only allow letters, digits, and hyphens' });
		}
		if (label.startsWith('-') || label.endsWith('-')) {
			notes.push({ level: 'bad', text: 'Hostname labels cannot start or end with a hyphen' });
		}
	}
	if (!notes.length) {
		notes.push({ level: 'ok', text: 'Valid hostname label' });
	}
	return notes;
}

/**
 * @param {string} name
 * @returns {Note}
 */
function checkHostname(name) {
	if (isHostname(name)) {
		return { level: 'ok', text: 'Valid' };
	}
	const length = name.replace(/\.$/, '').length;
	if (length > 253) {
		return { level: 'bad', text: `Invalid: ${length} characters, hostnames allow 253` };
	}
	return { level: 'bad', text: 'Invalid: see labels below' };
}

/**
 * Compares against what the browser's URL parser (UTS #46) produces.
 * @param {string} unicode
 * @param {string} punycode
 * @returns {Note}
 */
function checkURL(unicode, punycode) {
	let host;
	try {
		host = new URL(`http://${unicode}`).hostname;
	} catch {
		return { level: 'bad', text: 'Rejected by this browser' };
	}
	if (host === punycode) {
		return { level: 'ok', text: 'Browser produces the same hostname' };
	}
	return { level: 'warn', text: `Browser produces ${host}` };
}

/** @param {Row[]} rows */
function renderRows(rows) {
	labelRows.replaceChildren(
		...rows.map((row, i) =>
			h(
				'tr',
				{},
				h('td', {}, String(i + 1)),
				h('td', { className: 'cps' }, ...(row.cps.length ? row.cps.map(codePointChip) : [h('i', {}, 'empty')])),
				h('td', { className: 'punycode' }, row.punycode),
				h(
					'td',
					{},
					h(
						'ul',
						{ className: 'notes' },
						...row.notes.map((note) => h('li', { className: note.level }, noteText(note))),
					),
				),
			),
		),
	);
}

/**
 * @param {HTMLElement} el
 * @param {Note} note
 */
function renderNote(el, note) {
	el.className = note.level;
	el.textContent = noteText(note);
}

/** @param {Note} note */
function noteText(note) {
	return `${ICONS[note.level]} ${note.text}`;
}

/** @param {number} cp */
function codePointChip(cp) {
	const hex = hexCodePoint(cp);
	let kind = '';
	if (isSurrogate(cp)) {
		kind = 'surrogate';
	} else if (cp === 0x200c || cp === 0x200d) {
		kind = 'joiner';
	} else if (cp === 0xfe0e || cp === 0xfe0f) {
		kind = 'variation';
	} else if (cp < 0x80) {
		kind = 'ascii';
	}
	const char = isSurrogate(cp) ? '' : ` ${String.fromCodePoint(cp)}`;
	return h('span', { className: `cp ${kind}`, title: `U+${hex.padStart(4, '0')}${char}` }, hex);
}

/** @param {unknown} err */
function showError(err) {
	errorBox.textContent = `⚠ ${message(err)}`;
	errorBox.hidden = false;
}

/** @param {unknown} err */
function message(err) {
	return err instanceof Error ? err.message : String(err);
}

/**
 * Replaces `{HEX}` escapes with code points.
 * @param {string} s
 */
function unescapeText(s) {
	return s.replace(/\{([^}]*)\}/gu, (_, hex) => {
		const cp = /^[0-9a-f]{1,6}$/i.test(hex) ? Number.parseInt(hex, 16) : Number.NaN;
		if (!(cp <= 0x10ffff)) throw new Error(`Invalid escape: {${hex}}`);
		return String.fromCodePoint(cp);
	});
}

/**
 * Escapes everything except printable ASCII as `{HEX}`, or everything if `all`.
 * @param {string} s
 * @param {boolean} all
 */
function escapeText(s, all) {
	return Array.from(s, (ch) => {
		const cp = ch.codePointAt(0) ?? 0;
		return !all && cp >= 0x21 && cp <= 0x7e && ch !== '{' && ch !== '}' ? ch : `{${hexCodePoint(cp)}}`;
	}).join('');
}

/** @param {number} cp */
function hexCodePoint(cp) {
	return cp.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * @param {HTMLButtonElement} button
 * @param {string} text
 */
async function copy(button, text) {
	button.dataset.label ??= button.textContent ?? '';
	try {
		await navigator.clipboard.writeText(text);
		button.textContent = button.dataset.done ?? 'Copied!';
	} catch {
		button.textContent = 'Failed';
	}
	clearTimeout(Number(button.dataset.timer));
	button.dataset.timer = String(
		setTimeout(() => {
			button.textContent = button.dataset.label ?? '';
		}, 1200),
	);
}

/**
 * Creates an element. Children are added as text, never parsed as HTML.
 * @param {string} tag
 * @param {{ className?: string, title?: string }} props
 * @param {(Node | string)[]} children
 */
function h(tag, props, ...children) {
	const el = document.createElement(tag);
	if (props.className) el.className = props.className;
	if (props.title) el.title = props.title;
	el.append(...children);
	return el;
}

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @param {{ new (): T, prototype: T }} type
 * @returns {T}
 */
function byId(id, type) {
	const el = document.getElementById(id);
	if (!(el instanceof type)) throw new Error(`expected #${id}`);
	return el;
}
