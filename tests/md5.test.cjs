'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('Pages MD5 helper matches standard vectors', async () => {
  const { md5 } = await import('../functions/lib/md5.js');
  const encode = value => new TextEncoder().encode(value);
  assert.equal(md5(encode('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5(encode('abc')), '900150983cd24fb0d6963f7d28e17f72');
});
