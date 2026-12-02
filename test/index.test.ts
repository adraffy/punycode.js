import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decodeLabel, decodePunycode, encodeLabel, encodePunycode, isHostname, isSurrogate } from '../src/index.ts';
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
			assert.deepEqual(decodeLabel(encoded), cpsOf(decoded));
			assert.deepEqual(decodeLabel(expected), cpsOf(decoded));
			assert.deepEqual(decodePunycode(encoded.slice(4)), cpsOf(decoded));
		});
	}
	test('(S) -> $1.00 <-', () => {
		assert.equal(encodePunycode('-> $1.00 <-'), '-> $1.00 <--');
		assert.deepEqual(decodePunycode('-> $1.00 <--'), cpsOf('-> $1.00 <-'));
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
	test('surrogates are encoded as distinct code points', () => {
		assert.equal(encodePunycode([0xd83d, 0xdca9]), '8c9by4f');
		assert.equal(encodePunycode('\u{D83D}'), '8c9b');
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
		assert.deepEqual(decodePunycode('ls8h'), [0x1f4a9]);
		assert.deepEqual(decodePunycode('LS8H'), [0x1f4a9]);
		assert.deepEqual(decodePunycode(new Uint8Array([0x6c, 0x73, 0x38, 0x68])), [0x1f4a9]);
		assert.deepEqual(decodePunycode('abc-'), cpsOf('abc'));
		assert.deepEqual(decodePunycode(''), []);
		assert.deepEqual(decodePunycode('-'), []);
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
		assert.throws(() => decodePunycode(`${'9'.repeat(20)}a`), /overflow/);
		assert.throws(() => decodePunycode(`${'9'.repeat(400)}a`), /overflow/);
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
