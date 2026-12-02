import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	decodeLabel,
	decodeLabelCodePoints,
	decodePunycode,
	decodePunycodeCodePoints,
	encodeLabel,
	encodePunycode,
	isHostname,
	isSurrogate,
} from '../src/index.ts';
import { RFC3492_VECTORS } from './vectors.ts';

const cpsOf = (s: string) => Array.from(s, (ch) => ch.codePointAt(0) as number);

// encoders output lowercase, so drop the mixed-case annotations after the delimiter
function lowercaseDigits(s: string) {
	const pos = s.lastIndexOf('-') + 1;
	return s.slice(0, pos) + s.slice(pos).toLowerCase();
}

describe('RFC 3492 §7.1 vectors', () => {
	for (const { name, decoded, encoded } of RFC3492_VECTORS) {
		test(name, () => {
			const expected = lowercaseDigits(encoded);
			assert.equal(encodeLabel(decoded), expected);
			assert.equal(encodeLabel(cpsOf(decoded)), expected);
			assert.equal(encodePunycode(decoded), expected.slice(4));
			assert.equal(decodeLabel(encoded), decoded);
			assert.equal(decodeLabel(expected), decoded);
			assert.deepEqual(decodeLabelCodePoints(encoded), cpsOf(decoded));
			assert.equal(decodePunycode(encoded.slice(4)), decoded);
			assert.deepEqual(decodePunycodeCodePoints(encoded.slice(4)), cpsOf(decoded));
		});
	}
	test('(S) -> $1.00 <-', () => {
		assert.equal(encodePunycode('-> $1.00 <-'), '-> $1.00 <--');
		assert.equal(decodePunycode('-> $1.00 <--'), '-> $1.00 <-');
	});
});

describe('encodePunycode', () => {
	test('basic code points get a trailing delimiter', () => {
		assert.equal(encodePunycode('abc'), 'abc-');
		assert.equal(encodePunycode(''), '');
		assert.equal(encodePunycode('💩'), 'ls8h');
	});
	test('accepts any iterable', () => {
		assert.equal(encodePunycode(new Uint32Array([0x1f4a9])), 'ls8h');
		assert.equal(encodePunycode(new Set([0x1f4a9])), 'ls8h');
	});
	test('rejects surrogates by default', () => {
		assert.throws(() => encodePunycode('\u{D83D}'), /surrogate: U\+D83D/);
		assert.throws(() => encodePunycode([0xd83d, 0xdca9]), RangeError);
	});
	test('allowSurrogates encodes them as distinct code points', () => {
		assert.equal(encodePunycode([0xd83d, 0xdca9], true), '8c9by4f');
		assert.equal(encodePunycode('\u{D83D}', true), '8c9b');
		assert.equal(encodePunycode('💩', true), 'ls8h');
	});
	test('rejects invalid input', () => {
		assert.throws(() => encodePunycode([-1]), RangeError);
		assert.throws(() => encodePunycode([0x110000]), RangeError);
		assert.throws(() => encodePunycode([1.5]), RangeError);
		assert.throws(() => encodePunycode(['a' as unknown as number]), RangeError);
		assert.throws(() => encodePunycode(123 as unknown as string), TypeError);
		assert.throws(() => encodePunycode(null as unknown as string), TypeError);
		assert.throws(() => encodePunycode({} as unknown as string), TypeError);
	});
});

describe('decodePunycode', () => {
	test('basics', () => {
		assert.equal(decodePunycode('ls8h'), '💩');
		assert.equal(decodePunycode('LS8H'), '💩');
		assert.equal(decodePunycode(new Uint8Array([0x6c, 0x73, 0x38, 0x68])), '💩');
		assert.equal(decodePunycode('abc-'), 'abc');
		assert.equal(decodePunycode(''), '');
		assert.equal(decodePunycode('-'), '');
	});
	test('rejects surrogates', () => {
		assert.throws(() => decodePunycode('8c9by4f'), /surrogate: U\+D83D/);
		assert.throws(() => decodePunycode('8c9b'), RangeError);
	});
	test('code points', () => {
		assert.deepEqual(decodePunycodeCodePoints('ls8h'), [0x1f4a9]);
		assert.deepEqual(decodePunycodeCodePoints('8c9by4f'), [0xd83d, 0xdca9]);
		assert.deepEqual(decodePunycodeCodePoints('abc-'), cpsOf('abc'));
	});
	test('rejects non-ASCII', () => {
		assert.throws(() => decodePunycode('ñ'), RangeError);
		assert.throws(() => decodePunycode([0x80]), RangeError);
		assert.throws(() => decodePunycode([-1]), RangeError);
		assert.throws(() => decodePunycode(123 as unknown as string), TypeError);
	});
	test('rejects invalid digits', () => {
		assert.throws(() => decodePunycode('ls_h'), /invalid encoding/);
		assert.throws(() => decodePunycode('a-b-c!'), /invalid encoding/);
	});
	test('rejects truncated input', () => {
		assert.throws(() => decodePunycode('9'), /truncated/);
		assert.throws(() => decodePunycode('a99'), /truncated/);
	});
	test('rejects code points above U+10FFFF', () => {
		assert.throws(() => decodePunycode('99999999a'), RangeError);
	});
	// v1 returned [NaN] for the second case
	test('rejects overflow (RFC 3492 §6.4)', () => {
		assert.throws(() => decodePunycodeCodePoints(`${'9'.repeat(20)}a`), /overflow/);
		assert.throws(() => decodePunycodeCodePoints(`${'9'.repeat(400)}a`), /overflow/);
	});
});

describe('encodeLabel', () => {
	test('ASCII passes through unchanged', () => {
		assert.equal(encodeLabel('abc'), 'abc');
		assert.equal(encodeLabel([0x61, 0x62, 0x63]), 'abc');
		assert.equal(encodeLabel(''), '');
		assert.equal(encodeLabel('xn--ls8h'), 'xn--ls8h');
	});
	test('non-ASCII gets the ACE prefix', () => {
		assert.equal(encodeLabel('💩'), 'xn--ls8h');
		assert.equal(encodeLabel([0x1f4a9]), 'xn--ls8h');
		assert.equal(encodeLabel('mañana'), 'xn--maana-pta');
	});
	test('rejects surrogates by default', () => {
		const sliced = '💩'.slice(0, 1);
		assert.throws(() => encodeLabel(sliced), /surrogate: U\+D83D/);
		assert.throws(() => encodeLabel([0xdca9]), /surrogate: U\+DCA9/);
	});
	test('allowSurrogates', () => {
		assert.equal(encodeLabel('💩'.slice(0, 1), true), 'xn--8c9b');
		assert.equal(encodeLabel([0xd83d, 0xdca9], true), 'xn--8c9by4f');
		assert.equal(encodeLabel('💩', true), 'xn--ls8h');
		assert.equal(encodeLabel('abc', true), 'abc');
	});
});

describe('decodeLabel', () => {
	test('decodes the ACE prefix in any case', () => {
		assert.equal(decodeLabel('xn--ls8h'), '💩');
		assert.equal(decodeLabel('XN--LS8H'), '💩');
		assert.equal(decodeLabel('Xn--ls8h'), '💩');
		assert.equal(decodeLabel(new TextEncoder().encode('xn--ls8h')), '💩');
		assert.equal(decodeLabel('xn--'), '');
	});
	test('unprefixed input is returned as-is', () => {
		assert.equal(decodeLabel('abc'), 'abc');
		assert.equal(decodeLabel('ls8h'), 'ls8h');
		assert.equal(decodeLabel('xn-'), 'xn-');
		assert.equal(decodeLabel([0x61, 0x62, 0x63]), 'abc');
	});
	test('rejects non-ASCII', () => {
		assert.throws(() => decodeLabel('ñ'), RangeError);
		assert.throws(() => decodeLabel('💩'), RangeError);
	});
	test('rejects surrogates', () => {
		assert.throws(() => decodeLabel('xn--8c9by4f'), /surrogate/);
		assert.throws(() => decodeLabel('xn--8c9b'), /surrogate/);
	});
});

describe('decodeLabelCodePoints', () => {
	test('basics', () => {
		assert.deepEqual(decodeLabelCodePoints('xn--ls8h'), [0x1f4a9]);
		assert.deepEqual(decodeLabelCodePoints('abc'), [0x61, 0x62, 0x63]);
		assert.deepEqual(decodeLabelCodePoints('xn--'), []);
	});
	test('always returns a new array', () => {
		const input = [0x61, 0x62, 0x63];
		const output = decodeLabelCodePoints(input);
		assert.deepEqual(output, input);
		assert.notEqual(output, input);
	});
	test('surrogate encodings collapse to the same string', () => {
		const a = decodeLabelCodePoints(encodeLabel('💩'));
		const b = decodeLabelCodePoints(encodeLabel([0xd83d, 0xdca9], true));
		assert.notDeepEqual(a, b);
		assert.equal(String.fromCodePoint(...a), String.fromCodePoint(...b));
		assert.equal(a.some(isSurrogate), false);
		assert.equal(b.some(isSurrogate), true);
	});
});

test('isSurrogate', () => {
	assert.equal(isSurrogate(0x61), false);
	assert.equal(isSurrogate(0xd7ff), false);
	assert.equal(isSurrogate(0xd800), true);
	assert.equal(isSurrogate(0xdfff), true);
	assert.equal(isSurrogate(0xe000), false);
});

describe('isHostname', () => {
	test('valid', () => {
		for (const name of [
			'a',
			'example.com',
			'example.com.',
			'xn--ls8h.eth',
			'EXAMPLE.COM',
			'a-b.c-d',
			'1.2.3.4',
			'3com.com',
			'a'.repeat(63),
			Array(4).fill('a'.repeat(62)).join('.'), // 251
			`${Array(4).fill('a'.repeat(62)).join('.')}.a`, // 253
			`${Array(4).fill('a'.repeat(62)).join('.')}.a.`, // 253 + trailing dot
		]) {
			assert.equal(isHostname(name), true, name);
		}
	});
	test('invalid', () => {
		for (const name of [
			'',
			'.',
			'..',
			'a..b',
			'.a',
			'a..',
			'-a',
			'a-',
			'a.-b',
			'a_b',
			'a b',
			'💩.eth',
			'a'.repeat(64),
			`${Array(4).fill('a'.repeat(62)).join('.')}.ab`, // 254
		]) {
			assert.equal(isHostname(name), false, name);
		}
	});
	test('composes with encodeLabel', () => {
		const name = ['💩', 'eth'].map((label) => encodeLabel(label)).join('.');
		assert.equal(name, 'xn--ls8h.eth');
		assert.equal(isHostname(name), true);
	});
});
