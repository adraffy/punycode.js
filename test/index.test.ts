import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decode, decodeLabel, encode, encodeLabel, isHostname, isSurrogate } from '../src/index.ts';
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
			assert.equal(encode(decoded), expected.slice(4));
			assert.deepEqual(decodeLabel(encoded), cpsOf(decoded));
			assert.deepEqual(decodeLabel(expected), cpsOf(decoded));
			assert.deepEqual(decode(encoded.slice(4)), cpsOf(decoded));
		});
	}
	test('(S) -> $1.00 <-', () => {
		assert.equal(encode('-> $1.00 <-'), '-> $1.00 <--');
		assert.deepEqual(decode('-> $1.00 <--'), cpsOf('-> $1.00 <-'));
	});
});

describe('encode', () => {
	test('basic code points get a trailing delimiter', () => {
		assert.equal(encode('abc'), 'abc-');
		assert.equal(encode(''), '');
		assert.equal(encode('💩'), 'ls8h');
	});
	test('accepts any iterable', () => {
		assert.equal(encode(new Uint32Array([0x1f4a9])), 'ls8h');
		assert.equal(encode(new Set([0x1f4a9])), 'ls8h');
	});
	test('surrogates are encoded as distinct code points', () => {
		assert.equal(encode([0xd83d, 0xdca9]), '8c9by4f');
		assert.equal(encode('\u{D83D}'), '8c9b');
	});
	test('rejects invalid input', () => {
		assert.throws(() => encode([-1]), RangeError);
		assert.throws(() => encode([0x110000]), RangeError);
		assert.throws(() => encode([1.5]), RangeError);
		assert.throws(() => encode(['a' as unknown as number]), RangeError);
		assert.throws(() => encode(123 as unknown as string), TypeError);
		assert.throws(() => encode(null as unknown as string), TypeError);
		assert.throws(() => encode({} as unknown as string), TypeError);
	});
});

describe('decode', () => {
	test('basics', () => {
		assert.deepEqual(decode('ls8h'), [0x1f4a9]);
		assert.deepEqual(decode('LS8H'), [0x1f4a9]);
		assert.deepEqual(decode(new Uint8Array([0x6c, 0x73, 0x38, 0x68])), [0x1f4a9]);
		assert.deepEqual(decode('abc-'), cpsOf('abc'));
		assert.deepEqual(decode(''), []);
		assert.deepEqual(decode('-'), []);
	});
	test('rejects non-ASCII', () => {
		assert.throws(() => decode('ñ'), RangeError);
		assert.throws(() => decode([0x80]), RangeError);
		assert.throws(() => decode([-1]), RangeError);
		assert.throws(() => decode(123 as unknown as string), TypeError);
	});
	test('rejects invalid digits', () => {
		assert.throws(() => decode('ls_h'), /invalid encoding/);
		assert.throws(() => decode('a-b-c!'), /invalid encoding/);
	});
	test('rejects truncated input', () => {
		assert.throws(() => decode('9'), /truncated/);
		assert.throws(() => decode('a99'), /truncated/);
	});
	test('rejects code points above U+10FFFF', () => {
		assert.throws(() => decode('99999999a'), RangeError);
	});
	// v1 returned [NaN] for the second case
	test('rejects overflow (RFC 3492 §6.4)', () => {
		assert.throws(() => decode(`${'9'.repeat(20)}a`), /overflow/);
		assert.throws(() => decode(`${'9'.repeat(400)}a`), /overflow/);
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
});

describe('decodeLabel', () => {
	test('decodes the ACE prefix in any case', () => {
		assert.deepEqual(decodeLabel('xn--ls8h'), [0x1f4a9]);
		assert.deepEqual(decodeLabel('XN--LS8H'), [0x1f4a9]);
		assert.deepEqual(decodeLabel('Xn--ls8h'), [0x1f4a9]);
		assert.deepEqual(decodeLabel(new TextEncoder().encode('xn--ls8h')), [0x1f4a9]);
		assert.deepEqual(decodeLabel('xn--'), []);
	});
	test('unprefixed input is returned as code points', () => {
		assert.deepEqual(decodeLabel('abc'), [0x61, 0x62, 0x63]);
		assert.deepEqual(decodeLabel('ls8h'), cpsOf('ls8h'));
		assert.deepEqual(decodeLabel('xn-'), cpsOf('xn-'));
	});
	test('always returns a new array', () => {
		const input = [0x61, 0x62, 0x63];
		const output = decodeLabel(input);
		assert.deepEqual(output, input);
		assert.notEqual(output, input);
	});
	test('surrogate encodings decode to the same string', () => {
		const a = decodeLabel(encodeLabel('💩'));
		const b = decodeLabel(encodeLabel([0xd83d, 0xdca9]));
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
