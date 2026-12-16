'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { build } = require('../report.js');

// Fictional USD rates per million. Each format deliberately has its own prices.
const prices = {
  chat: { regular: '2', read: '0.5', output: '3' },
  responses: { regular: '4', read: '1', writeShort: '5', writeLong: '6', writeUnknown: '9', output: '7' },
  messages: { regular: '2', read: '0.25', writeShort: '4', writeLong: '9', output: '8' }
};
const chat = {
  prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 4 },
  completion_tokens: 5, completion_tokens_details: { reasoning_tokens: 2 }
};
const response = details => ({
  object: 'response', usage: { input_tokens: 10, input_tokens_details: details, output_tokens: 1 }
});
const messages = {
  type: 'message',
  usage: {
    input_tokens: 3, cache_read_input_tokens: 4, cache_creation_input_tokens: 3,
    cache_creation: { ephemeral_5m_input_tokens: 2, ephemeral_1h_input_tokens: 1 },
    output_tokens: 5, output_tokens_details: { thinking_tokens: 2 }
  }
};
const assume = { assumeNoWrites: true };

test('mixed formats use their own prices and count reasoning inside output', () => {
  const full = response({
    cached_tokens: 4, cache_write_tokens: 3,
    cache_write_tokens_details: { ttl_30m_tokens: 2, ttl_12h_tokens: 1 }
  });
  full.usage.output_tokens = 5;
  full.usage.output_tokens_details = { reasoning_tokens: 2 };
  const report = build(JSON.stringify([messages, full, chat]), prices);
  assert.equal(report.version, 1);
  assert.equal(report.records, 3);
  assert.equal(report.rejected, 0);
  assert.deepEqual(report.errors, []);
  assert.equal(report.complete, true);
  assert.deepEqual(report.groups.map(g => g.format), ['chat', 'responses', 'messages']);
  for (const group of report.groups) {
    assert.equal(group.complete, true);
    assert.equal(group.records, 1);
    assert.equal(group.priceable, 1);
    assert.deepEqual(group.review, []);
    assert.deepEqual(group.assumed, []);
    assert.deepEqual(group.usage.counts, group.estimate.counts);
    const { input, output, reasoning, total } = group.usage.counts;
    assert.deepEqual([input, output, reasoning, total], ['10', '5', '2', '15']);
  }
  // In millionths of a dollar, 12+2+15, 12+4+10+6+35 and 6+1+8+9+40.
  assert.deepEqual(report.groups.map(g => g.estimate.total), ['0.000029', '0.000067', '0.000064']);
  assert.deepEqual(report.groups.map(g => g.estimate.difference), ['0.000006', '0.000008', '-0.000004']);
  assert.deepEqual(report.groups.map(g => g.usage.counts.duplicateTotal), ['21', '24', '24']);
});

test('only absent writes without evidence of a write can be assumed away', () => {
  const text = JSON.stringify([
    response({ cached_tokens: 4 }),
    response({}),
    response({ cached_tokens: 0, cache_write_tokens_details: { ttl_30m_tokens: 2 } }),
    response({ cached_tokens: 0, cache_write_tokens_details: { ttl_12h_tokens: 1 } }),
    response({ cached_tokens: 0, cache_write_tokens: 2 }),
    response({ cached_tokens: 0, cache_write_tokens: 0 }),
    response({ cache_write_tokens: 0 })
  ]);
  const strict = build(text, prices).groups[0];
  const enabled = build(text, prices, assume);
  const group = enabled.groups[0];
  assert.equal(enabled.complete, false);
  assert.equal(group.complete, false);
  assert.equal(group.records, 7);
  assert.equal(group.usage.counts.total, '77');
  assert.equal(group.usage.counts.writeUnknown, '2');
  assert.deepEqual(group.usage, strict.usage);
  assert.equal(strict.priceable, 1);
  assert.equal(strict.estimate.total, '0.000047');
  assert.deepEqual(strict.assumed, []);
  assert.deepEqual(group.assumed, [{ line: 1, flags: ['missingWrite'] }]);
  assert.deepEqual(group.review, [
    { line: 2, flags: ['missingRead', 'missingWrite'] },
    { line: 3, flags: ['missingWrite'] },
    { line: 4, flags: ['missingWrite'] },
    { line: 5, flags: ['unknownTTL'] },
    { line: 7, flags: ['missingRead'] }
  ]);
  assert.deepEqual(strict.review, [...group.assumed, ...group.review]);
  assert.equal(group.priceable, 2);
  assert.equal(group.estimate.records, 2);
  assert.equal(group.estimate.counts.total, '22');
  assert.equal(group.estimate.total, '0.000082');
  assert.deepEqual(build(text, prices).groups[0], strict);
});

test('an entirely withheld group has no quote even if its rates are zero', () => {
  const text = JSON.stringify([
    { ...messages, usage: { input_tokens: 4, output_tokens: 0, cache_read_input_tokens: 0,
      cache_creation: { ephemeral_1h_input_tokens: 1 } } },
    { ...chat, prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 2 } }
  ]);
  const free = { regular: '0', writeLong: '0', writeUnknown: '0', output: '0' };
  const report = build(text, { chat: free, messages: free }, assume);
  assert.equal(report.complete, false);
  assert.equal(report.records, 2);
  assert.equal(report.rejected, 0);
  assert.deepEqual(report.groups.map(g => g.review), [
    [{ line: 2, flags: ['unknownTTL'] }], [{ line: 1, flags: ['missingWrite'] }]
  ]);
  for (const group of report.groups) {
    assert.equal(group.priceable, 0);
    assert.equal(group.estimate.total, null);
    assert.equal(group.complete, false);
    assert.deepEqual(group.assumed, []);
  }
});

test('a rejected line makes the batch incomplete without losing good records or exposing text', () => {
  function run(label) {
    const good = { id: label + '-id', model: label + '-model', usage: chat,
      choices: [{ message: { content: label + '-body' } }] };
    const data = [
      JSON.stringify(good), '', '{' + label + '-broken',
      JSON.stringify(good), JSON.stringify({ usage: { prompt_tokens: 2 }, extra: label }),
      JSON.stringify({ ...good, id: label + '-second' })
    ].join('\r\n');
    return build(data, prices);
  }
  const report = run('fictional-a');
  assert.deepEqual(report, run('fictional-b'));
  assert.doesNotMatch(JSON.stringify(report), /fictional/);
  assert.equal(report.complete, false);
  assert.equal(report.records, 2);
  assert.equal(report.rejected, 3);
  assert.deepEqual(report.errors, [
    { line: 3, code: 'invalidJSON' },
    { line: 4, code: 'duplicateId' },
    { line: 5, code: 'missingCount' }
  ]);
  assert.equal(report.groups.length, 1);
  assert.equal(report.groups[0].complete, true);
  assert.equal(report.groups[0].estimate.total, '0.000058');
});

test('empty, rejected, zero usage, missing rates and zero prices remain distinguishable', () => {
  for (const [text, code] of [['', 'empty'], ['[]', 'empty'], ['null', 'invalidRecord']]) {
    assert.deepEqual(build(text), { version: 1, records: 0, rejected: 1,
      errors: [{ line: 1, code }], groups: [], complete: false });
  }
  const zero = build(JSON.stringify({
    prompt_tokens: 0, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 0 }
  }));
  assert.equal(zero.complete, true);
  assert.equal(zero.groups[0].estimate.total, '0');
  const text = JSON.stringify(chat);
  const partial = build(text, { chat: { output: '3' } });
  assert.equal(partial.complete, false);
  assert.equal(partial.groups[0].priceable, 1);
  assert.deepEqual(partial.groups[0].estimate.missing, ['regular', 'read']);
  assert.equal(partial.groups[0].estimate.known, '0.000015');
  assert.equal(partial.groups[0].estimate.total, null);
  const free = build(text, { chat: { regular: '0', read: '0', output: '0' } });
  assert.equal(free.complete, true);
  assert.equal(free.groups[0].estimate.total, '0');
});

test('the smallest rate survives aggregation and explicit assumptions remain visible', () => {
  const text = JSON.stringify([response({ cached_tokens: 10 }), response({ cached_tokens: 10 })]);
  const report = build(text, { responses: { read: '0', output: '0.00000001' } }, assume);
  assert.equal(report.complete, true);
  assert.deepEqual(report.groups[0].assumed, [
    { line: 1, flags: ['missingWrite'] }, { line: 2, flags: ['missingWrite'] }
  ]);
  assert.equal(report.groups[0].estimate.total, '0.00000000000002');
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});

test('invalid options and prices fail even when a format is absent', () => {
  const text = JSON.stringify(chat);
  for (const options of [null, [], { assumeNoWrites: 'true' }, { assumeNoWrite: true }]) {
    assert.throws(() => build(text, prices, options), { code: 'INVALID_OPTIONS' });
  }
  for (const table of [null, [], { other: {} }, { responses: [] }, { messages: { unknown: '1' } }]) {
    assert.throws(() => build(text, table), { code: 'INVALID_RATES' });
  }
  for (const read of ['1'.repeat(37), '0.000000001', 1, 'fictional-input']) {
    assert.throws(() => build(text, { messages: { read } }), { code: 'INVALID_RATE' });
  }
});

test('plain browser scripts and CommonJS produce the same redacted report', () => {
  const context = vm.createContext({});
  for (const file of ['../usage.js', '../pricing.js', '../report.js']) {
    vm.runInContext(fs.readFileSync(require.resolve(file), 'utf8'), context);
  }
  assert.deepEqual(Object.keys(context).sort(), ['ReceiptPricing', 'ReceiptReport', 'ReceiptUsage']);
  const text = JSON.stringify([response({ cached_tokens: 0 }), chat, messages, null]);
  context.args = JSON.stringify([text, prices, assume]);
  const json = vm.runInContext('JSON.stringify(ReceiptReport.build(...JSON.parse(args)))', context);
  assert.deepEqual(JSON.parse(json), build(text, prices, assume));
});
