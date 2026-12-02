/**
 * Low-level Punycode (RFC 3492) encoder/decoder without IDNA.
 *
 * - {@link encode} / {@link decode} implement raw Bootstring for Punycode.
 * - {@link encodeLabel} / {@link decodeLabel} add or strip the `xn--` ACE prefix.
 * - {@link isHostname} checks RFC 952/1123 hostname syntax (LDH).
 *
 * No mapping, normalization, or label validation is applied.
 * Unicode is represented as code points (`number[]`) so decoding is lossless,
 * including lone surrogates that a JavaScript string cannot round-trip.
 *
 * @see https://datatracker.ietf.org/doc/html/rfc3492
 * @module
 */
// Bootstring parameters for Punycode
// https://datatracker.ietf.org/doc/html/rfc3492#section-5
const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 0x80;
const DELIMITER = 0x2d; // "-"
const MAX_CODE_POINT = 0x10ffff;
const ACE_PREFIX = 'xn--';
// 0-25 => a-z, 26-35 => 0-9
// "An encoder SHOULD output only uppercase forms or only lowercase forms" => lowercase
const DIGITS = 'abcdefghijklmnopqrstuvwxyz0123456789';
/**
 * Encode Unicode as raw Punycode (no `xn--` prefix).
 *
 * Follows RFC 3492 exactly: if any basic (ASCII) code points are present,
 * they are followed by a `-` delimiter, even when nothing else is encoded.
 *
 * @throws {TypeError} if input is not a string or iterable
 * @throws {RangeError} if a code point is invalid or the encoding overflows
 *
 * @example
 * encode('💩'); // "ls8h"
 * encode('mañana'); // "maana-pta"
 * encode('abc'); // "abc-"
 */
export function encode(input) {
    return encodeCodePoints(codePointsFrom(input));
}
/**
 * Decode raw Punycode (no `xn--` prefix) to code points.
 *
 * Letters are accepted in either case.
 *
 * @throws {TypeError} if input is not a string or array-like
 * @throws {RangeError} if input is not ASCII, is not valid Punycode, or overflows
 *
 * @example
 * decode('ls8h'); // [0x1F4A9]
 * String.fromCodePoint(...decode('maana-pta')); // "mañana"
 */
export function decode(input) {
    return decodeCodePoints(asciiFrom(input));
}
/**
 * Encode a single label: returns it unchanged if it is entirely ASCII,
 * otherwise returns `"xn--"` followed by its Punycode.
 *
 * Does not split on dots: pass one label at a time.
 *
 * @throws {TypeError} if input is not a string or iterable
 * @throws {RangeError} if a code point is invalid or the encoding overflows
 *
 * @example
 * encodeLabel('💩'); // "xn--ls8h"
 * encodeLabel([0x1F4A9]); // "xn--ls8h"
 * encodeLabel('abc'); // "abc"
 */
export function encodeLabel(input) {
    const cps = codePointsFrom(input);
    if (cps.every(isBasic)) {
        return typeof input === 'string' ? input : String.fromCharCode(...cps);
    }
    return ACE_PREFIX + encodeCodePoints(cps);
}
/**
 * Decode a single label: if it starts with `xn--` (any case), the remainder
 * is decoded as Punycode, otherwise its code points are returned as-is.
 *
 * Always returns a new array.
 *
 * @throws {TypeError} if input is not a string or array-like
 * @throws {RangeError} if input is not ASCII, or is prefixed and not valid Punycode
 *
 * @example
 * decodeLabel('xn--ls8h'); // [0x1F4A9]
 * decodeLabel('abc'); // [0x61, 0x62, 0x63]
 * decodeLabel(new TextEncoder().encode('xn--ls8h')); // [0x1F4A9]
 */
export function decodeLabel(input) {
    const cps = asciiFrom(input);
    return hasACEPrefix(cps) ? decodeCodePoints(cps.slice(ACE_PREFIX.length)) : cps;
}
/**
 * Returns true if the code point is a UTF-16 surrogate (`U+D800` to `U+DFFF`).
 *
 * Surrogates are valid Punycode input but cannot round-trip through a
 * JavaScript string: `[0xD83D, 0xDCA9]` and `[0x1F4A9]` encode differently
 * yet produce the same string.
 *
 * @see https://www.unicode.org/versions/latest/core-spec/chapter-3/#G2630
 */
export function isSurrogate(cp) {
    return cp >= 0xd800 && cp <= 0xdfff;
}
/**
 * Returns true if `name` is a syntactically valid DNS hostname
 * (RFC 952, as relaxed by RFC 1123 §2.1):
 *
 * - every label is 1–63 ASCII letters, digits, or hyphens
 * - no label starts or ends with a hyphen
 * - at most 253 characters, excluding a single optional trailing dot
 *
 * Useful for checking the output of {@link encodeLabel} joined with dots.
 * It does not require an alphabetic top-level label.
 *
 * @example
 * isHostname('xn--ls8h.eth'); // true
 * isHostname('💩.eth'); // false
 * isHostname('-abc.com'); // false
 */
export function isHostname(name) {
    if (typeof name !== 'string')
        return false;
    if (name.endsWith('.'))
        name = name.slice(0, -1);
    return name.length > 0 && name.length <= 253 && name.split('.').every((label) => LDH_LABEL.test(label));
}
const LDH_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
// https://datatracker.ietf.org/doc/html/rfc3492#section-6.3
function encodeCodePoints(cps) {
    let out = '';
    for (const cp of cps) {
        if (isBasic(cp))
            out += String.fromCharCode(cp);
    }
    const b = out.length;
    if (b)
        out += '-';
    let n = INITIAL_N;
    let delta = 0;
    let bias = INITIAL_BIAS;
    let h = b;
    while (h < cps.length) {
        let m = MAX_CODE_POINT;
        for (const cp of cps) {
            if (cp >= n && cp < m)
                m = cp;
        }
        delta += (m - n) * (h + 1);
        if (delta > Number.MAX_SAFE_INTEGER)
            throw new RangeError('overflow');
        n = m;
        for (const cp of cps) {
            if (cp < n) {
                if (++delta > Number.MAX_SAFE_INTEGER)
                    throw new RangeError('overflow');
            }
            else if (cp === n) {
                let q = delta;
                for (let k = BASE;; k += BASE) {
                    const t = threshold(k, bias);
                    if (q < t)
                        break;
                    out += DIGITS[t + ((q - t) % (BASE - t))];
                    q = Math.floor((q - t) / (BASE - t));
                }
                out += DIGITS[q];
                bias = adapt(delta, h + 1, h === b);
                delta = 0;
                h++;
            }
        }
        delta++;
        n++;
    }
    return out;
}
// https://datatracker.ietf.org/doc/html/rfc3492#section-6.2
function decodeCodePoints(cps) {
    const b = cps.lastIndexOf(DELIMITER);
    const out = b > 0 ? cps.slice(0, b) : [];
    let pos = b + 1;
    let n = INITIAL_N;
    let bias = INITIAL_BIAS;
    let i = 0;
    while (pos < cps.length) {
        const prev = i;
        for (let w = 1, k = BASE;; k += BASE) {
            if (pos >= cps.length)
                throw new RangeError('invalid encoding: truncated');
            const digit = digitFrom(cps[pos++]);
            i += digit * w;
            // https://datatracker.ietf.org/doc/html/rfc3492#section-6.4
            // within 2^53, all intermediate math is exact
            if (i > Number.MAX_SAFE_INTEGER)
                throw new RangeError('overflow');
            const t = threshold(k, bias);
            if (digit < t)
                break;
            w *= BASE - t;
        }
        const len = out.length + 1;
        bias = adapt(i - prev, len, prev === 0);
        n += Math.floor(i / len);
        if (n > MAX_CODE_POINT)
            throw new RangeError('invalid encoding: code point out of range');
        i %= len;
        out.splice(i++, 0, n);
    }
    return out;
}
// https://datatracker.ietf.org/doc/html/rfc3492#section-6.1
function adapt(delta, numPoints, firstTime) {
    delta = Math.floor(delta / (firstTime ? DAMP : 2));
    delta += Math.floor(delta / numPoints);
    let k = 0;
    while (delta > ((BASE - T_MIN) * T_MAX) >> 1) {
        delta = Math.floor(delta / (BASE - T_MIN));
        k += BASE;
    }
    return k + Math.floor(((BASE - T_MIN + 1) * delta) / (delta + SKEW));
}
function threshold(k, bias) {
    return k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
}
// "A decoder MUST recognize the letters in both uppercase and lowercase forms"
function digitFrom(cp) {
    if (cp >= 0x61 && cp <= 0x7a)
        return cp - 0x61; // a-z => 0-25
    if (cp >= 0x41 && cp <= 0x5a)
        return cp - 0x41; // A-Z => 0-25
    if (cp >= 0x30 && cp <= 0x39)
        return cp - 0x16; // 0-9 => 26-35
    throw new RangeError(`invalid encoding: unexpected ${JSON.stringify(String.fromCharCode(cp))}`);
}
function isBasic(cp) {
    return cp < INITIAL_N;
}
// "xn--" in any case
function hasACEPrefix(cps) {
    return String.fromCharCode(...cps.slice(0, ACE_PREFIX.length)).toLowerCase() === ACE_PREFIX;
}
function codePointsFrom(input) {
    if (typeof input === 'string') {
        return Array.from(input, (ch) => ch.codePointAt(0));
    }
    if (typeof input !== 'object' || input === null || !(Symbol.iterator in input)) {
        throw new TypeError('expected string or iterable of code points');
    }
    const cps = Array.from(input);
    for (const cp of cps) {
        if (!Number.isInteger(cp) || cp < 0 || cp > MAX_CODE_POINT) {
            throw new RangeError(`invalid code point: ${cp}`);
        }
    }
    return cps;
}
function asciiFrom(input) {
    let cps;
    if (typeof input === 'string') {
        cps = Array.from({ length: input.length }, (_, i) => input.charCodeAt(i));
    }
    else if (typeof input === 'object' && input !== null && typeof input.length === 'number') {
        cps = Array.from(input);
    }
    else {
        throw new TypeError('expected string or array-like of ASCII');
    }
    for (const cp of cps) {
        if (!Number.isInteger(cp) || cp < 0 || !isBasic(cp)) {
            throw new RangeError(`expected ASCII: ${cp}`);
        }
    }
    return cps;
}
//# sourceMappingURL=index.js.map