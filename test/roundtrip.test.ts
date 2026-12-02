import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	decodeLabel,
	decodeLabelCodePoints,
	decodePunycode,
	decodePunycodeCodePoints,
	encodeLabel,
	encodePunycode,
	isSurrogate,
} from '../src/index.ts';

const MAX_CODE_POINT = 0x10ffff;

// cps never contains surrogates
function check(cps: number[]) {
	const s = String.fromCodePoint(...cps);
	const label = encodeLabel(cps);
	assert.equal(encodeLabel(s), label);
	assert.equal(decodeLabel(label), s);
	assert.deepEqual(decodeLabelCodePoints(label), cps);
	assert.equal(decodePunycode(encodePunycode(s)), s);
}

function randomCodePoint(): number {
	while (true) {
		const cp = Math.floor(Math.random() * (MAX_CODE_POINT + 1));
		if (!isSurrogate(cp)) return cp;
	}
}

test('random round-trip', () => {
	for (let n = 1; n <= 24; n++) {
		const cps = Array<number>(n);
		for (let r = Math.floor(250_000 / n); r; r--) {
			for (let i = 0; i < n; i++) cps[i] = randomCodePoint();
			check(cps);
		}
	}
});

// String.fromCodePoint() would merge adjacent surrogates, so check code points only
for (const [name, fn] of [
	['[cp]', (cp: number) => [cp]],
	['[a, cp]', (cp: number) => [0x61, cp]],
	['[cp, a]', (cp: number) => [cp, 0x61]],
] as const) {
	test(`exhaustive ${name}`, () => {
		for (let cp = 0; cp <= MAX_CODE_POINT; cp++) {
			const cps = fn(cp);
			assert.deepEqual(decodeLabelCodePoints(encodeLabel(cps, true)), cps);
			assert.deepEqual(decodePunycodeCodePoints(encodePunycode(cps, true)), cps);
		}
	});
}
