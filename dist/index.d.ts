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
/** Accepted Unicode input: a string, or any iterable of code points. */
export type UnicodeInput = string | Iterable<number>;
/** Accepted ASCII input: a string, or array-like of bytes/code points (eg. `Uint8Array`). */
export type ASCIIInput = string | ArrayLike<number>;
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
export declare function encode(input: UnicodeInput): string;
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
export declare function decode(input: ASCIIInput): number[];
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
export declare function encodeLabel(input: UnicodeInput): string;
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
export declare function decodeLabel(input: ASCIIInput): number[];
/**
 * Returns true if the code point is a UTF-16 surrogate (`U+D800` to `U+DFFF`).
 *
 * Surrogates are valid Punycode input but cannot round-trip through a
 * JavaScript string: `[0xD83D, 0xDCA9]` and `[0x1F4A9]` encode differently
 * yet produce the same string.
 *
 * @see https://www.unicode.org/versions/latest/core-spec/chapter-3/#G2630
 */
export declare function isSurrogate(cp: number): boolean;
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
export declare function isHostname(name: string): boolean;
//# sourceMappingURL=index.d.ts.map