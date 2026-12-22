'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parse, awake } = require('./nvidia');

test('nvidia-smi output is read, unknown values stay empty', () => {
  assert.deepStrictEqual(parse('RTX 3050, 12, 100, 4096\nOld card, [N/A], [N/A], [N/A]\n'), [
    { name: 'RTX 3050', percent: 12, mem_used: 104857600, mem_total: 4294967296 },
    { name: 'Old card', percent: null, mem_used: null, mem_total: null },
  ]);
});

test('a machine without graphics folders is fine', () => {
  assert.strictEqual(awake('/does/not/exist'), false);
});
