# punycode.js

[![CI](https://github.com/adraffy/punycode.js/actions/workflows/ci.yml/badge.svg)](https://github.com/adraffy/punycode.js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@adraffy/punycode)](https://www.npmjs.com/package/@adraffy/punycode)

0-dependency low-level [Punycode](https://datatracker.ietf.org/doc/html/rfc3492) encoder/decoder without IDNA, written in TypeScript.

[**Demo**](https://adraffy.github.io/punycode.js/) ⭐️

```sh
npm i @adraffy/punycode
```

```ts
// browser: https://cdn.jsdelivr.net/npm/@adraffy/punycode@2/+esm
import { encodeLabel, decodeLabel } from '@adraffy/punycode';
```

## Labels

Most code wants the label-level functions, which handle the `xn--` prefix.
They do **not** split on dots, so pass one label at a time.

```ts
import { encodeLabel, decodeLabel } from '@adraffy/punycode';

// (string | Iterable<number>) => string
// input: Unicode string or code points
// output: unchanged if ASCII, otherwise "xn--" + Punycode
encodeLabel('💩'); // "xn--ls8h"
encodeLabel([0x1f4a9]); // "xn--ls8h"
encodeLabel('abc'); // "abc"

// (string | ArrayLike<number>) => number[]
// input: ASCII string, bytes (eg. Uint8Array), or code points
// output: code points, decoded if prefixed by "xn--" (any case)
decodeLabel('xn--ls8h'); // [0x1F4A9]
decodeLabel('abc'); // [0x61, 0x62, 0x63]
String.fromCodePoint(...decodeLabel('xn--maana-pta')); // "mañana"
```

## Raw Punycode

`encodePunycode` and `decodePunycode` are RFC 3492 Bootstring for Punycode, with no prefix handling.

```ts
import { encodePunycode, decodePunycode } from '@adraffy/punycode';

encodePunycode('💩'); // "ls8h"
encodePunycode('mañana'); // "maana-pta"
encodePunycode('abc'); // "abc-" (basic code points are always followed by a delimiter)

decodePunycode('ls8h'); // [0x1F4A9]
decodePunycode('LS8H'); // [0x1F4A9]
```

## Hostnames

`isHostname` checks [RFC 1123](https://datatracker.ietf.org/doc/html/rfc1123#section-2.1) hostname syntax: labels of 1–63 letters, digits, or hyphens, no leading or trailing hyphen, and at most 253 characters (one trailing dot allowed).

```ts
import { encodeLabel, isHostname } from '@adraffy/punycode';

const name = '💩.eth'.split('.').map((label) => encodeLabel(label)).join('.'); // "xn--ls8h.eth"
isHostname(name); // true
isHostname('💩.eth'); // false
```

## Errors

All functions throw on invalid input:

- `TypeError` when the input is not a string, iterable, or array-like
- `RangeError` for an invalid code point, non-ASCII input to a decoder, invalid Punycode, or overflow ([§6.4](https://datatracker.ietf.org/doc/html/rfc3492#section-6.4))

## Surrogates

Decoded values are code points, because strings cannot represent every Punycode result losslessly:

```ts
import { encodeLabel, decodeLabel, isSurrogate } from '@adraffy/punycode';

const s = '💩';
// two different encodings
encodeLabel(s); // "xn--ls8h"
encodeLabel([s.charCodeAt(0), s.charCodeAt(1)]); // "xn--8c9by4f"
// two different decodings
decodeLabel('xn--ls8h'); // [0x1F4A9]
decodeLabel('xn--8c9by4f'); // [0xD83D, 0xDCA9]
// however, both produce the same string
```

To accept only canonical labels:

```ts
const cps = decodeLabel(label);
// rejects strings that cannot round-trip
if (cps.some(isSurrogate)) throw new Error('contains surrogates');
// rejects alternate encodings, eg. "xn--LS8H" or "xn--abc-"
if (encodeLabel(cps) !== label) throw new Error('not canonical');
```

## Migrating from 1.x

| 1.x | 2.x |
| --- | --- |
| `puny_encoded(x)` | `encodeLabel(x)` |
| `puny_encoded_bytes(x)` | `[...encodeLabel(x)].map((c) => c.charCodeAt(0))` |
| `puny_decoded(x)` | `decodeLabel(x)` |
| `puny_decode(x)` | `decodePunycode(x)` |
| `is_surrogate(cp)` | `isSurrogate(cp)` |
| `MIN_CP`, `MAX_CP` | removed |
| `dist/index.cjs` | removed: use `require()` of ESM (Node.js ≥ 20.19) |
| `dist/index.min.js` | removed: use `https://cdn.jsdelivr.net/npm/@adraffy/punycode@2/+esm` |

New in 2.x: `encodePunycode` (raw Punycode), `isHostname`, and overflow detection in the decoder.

## Development

* `npm test` — run [tests](./test/) (requires Node.js ≥ 22.18 for TypeScript type stripping)
* `npm run check` — [Biome](https://biomejs.dev/) lint/format check and `tsc` type check
* `npm run fix` — apply Biome fixes
* `npm run build` — compile [`src/`](./src/) to `dist/`
* [`demo/`](./demo/) — after `npm run build`, serve the repo root with any static server and open `/demo/`
