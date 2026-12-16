'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const entry = path.resolve(__dirname, '../cli.cjs');
const chat = {
  id: 'example-id-hidden', model: 'example-model-hidden', key: 'example-key-hidden',
  choices: [{ message: { content: 'example-body-hidden' } }],
  usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens: 20 }
};
const rates = { chat: { regular: '2', read: '0.5', output: '6' } };
const responses = {
  object: 'response',
  usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2 }
};

function sandbox(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt hidden-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const write = (name, value) => fs.writeFileSync(path.join(cwd, name), value);
  const run = (args, input, expected) => {
    const r = spawnSync(process.execPath, [entry, ...args], {
      cwd, encoding: 'utf8', input: input ?? '', timeout: 10000, maxBuffer: 4 * 1024 * 1024
    });
    assert.ifError(r.error);
    assert.doesNotMatch(r.stdout + r.stderr, /hidden|example-(?:id|model|key|body)|\bat .+:\d+:\d+/i);
    assert.equal(r.status, expected, r.stderr || r.stdout);
    if (expected === 2) {
      assert.equal(r.stdout, '');
      assert.ok(r.stderr.trim());
    } else assert.equal(r.stderr, '');
    return r.stdout;
  };
  const price = table => write('hidden prices.json', '\ufeff' + JSON.stringify(table));
  price(rates);
  return { run, price, write };
}

const priced = ['--rates', 'hidden prices.json'];

test('file paths with spaces, implicit stdin and explicit stdin produce the same exact quote', t => {
  const { run, write } = sandbox(t);
  const data = '\ufeff' + JSON.stringify(chat);
  write('hidden data.json', data);
  const byFile = run(['hidden data.json', ...priced, '--json'], '', 0);
  assert.equal(byFile, run(['--json', ...priced], data, 0));
  assert.equal(byFile, run([...priced, '-', '--json'], data, 0));
  const result = JSON.parse(byFile);
  assert.equal(result.version, 1);
  assert.equal(result.complete, true);
  assert.equal(result.groups[0].estimate.total, '0.00026');
  const human = run(priced, data, 0);
  assert.match(human, /100 input.*20 output/);
  assert.match(human, /USD 0\.00026\b/);
});

test('missing prices never turn a partial cost into a complete estimate', t => {
  const { run, price } = sandbox(t);
  const data = JSON.stringify(chat);
  const unpriced = run([], data, 1);
  assert.match(unpriced, /missing rates.*regular.*read.*output/i);
  assert.doesNotMatch(unpriced, /USD \d/);
  price({ chat: { output: '6' } });
  const partial = run(priced, data, 1);
  assert.match(partial, /missing rates.*regular.*read/i);
  assert.doesNotMatch(partial, /USD \d/);
  const json = JSON.parse(run([...priced, '--json'], data, 1));
  assert.equal(json.complete, false);
  assert.equal(json.groups[0].estimate.total, null);
  assert.equal(json.groups[0].estimate.known, '0.00012');
});

test('JSONL preserves rejection positions and suppresses rejected text and identifiers', t => {
  const { run } = sandbox(t);
  const input = [JSON.stringify(chat), '', 'example-body-hidden', JSON.stringify(chat)].join('\r\n');
  const result = JSON.parse(run([...priced, '--json'], input, 1));
  assert.deepEqual(result.errors, [{ line: 3, code: 'invalidJSON' }, { line: 4, code: 'duplicateId' }]);
  assert.equal(result.complete, false);
  const human = run(priced, input, 1);
  assert.match(human, /3.*invalidJSON/);
  assert.match(human, /4.*duplicateId/);
  assert.match(human, /incomplete/i);
  assert.equal(JSON.parse(run(['--json'], '', 1)).errors[0].code, 'empty');
});

test('only an explicit assumption enables a missing write count and each format has its own rates', t => {
  const { run, price } = sandbox(t);
  price({ ...rates, responses: { regular: '2', output: '4' } });
  const input = JSON.stringify([chat, responses]);
  const review = run(priced, input, 1);
  assert.match(review, /2.*missingWrite/);
  assert.match(review, /--assume-no-writes/);
  const args = [...priced, '--assume-no-writes'];
  const human = run(args, input, 0);
  assert.match(human, /assumed.*2.*missingWrite/i);
  const report = JSON.parse(run([...args, '--json'], input, 0));
  assert.equal(report.groups.length, 2);
  assert.equal(report.groups.find(g => g.format === 'responses').estimate.total, '0.000028');
  assert.equal(report.groups.find(g => g.format === 'chat').estimate.total, '0.00026');
});

test('rejects invalid tables even for unused formats and never prints failed file paths', t => {
  const { run, price, write } = sandbox(t);
  const data = JSON.stringify(chat);
  for (const table of [[], null, { hidden: {} }, { chat: [] }, { messages: { output: 3 } },
    { responses: { hidden: '0' } }, { chat: { regular: 'example-key-hidden' } }]) {
    price(table);
    run(priced, data, 2);
  }
  write('hidden prices.json', '{example-body-hidden');
  run([...priced, '--json'], data, 2);
  run(['--rates', 'hidden-missing'], data, 2);
  run(['hidden-missing'], '', 2);
});

test('help and invalid arguments do not consume records or echo arguments', t => {
  const { run } = sandbox(t);
  const help = run(['--help'], 'example-body-hidden', 0);
  assert.match(help, /--assume-no-writes/);
  assert.match(help, /--rates/);
  assert.match(help, /--json/);
  for (const args of [['--hidden'], ['--rates'], ['--rates', '--json'], ['--json', '--json'],
    ['hidden-a', 'hidden-b'], ['--rates', '-'], ['--help', 'hidden']]) run(args, '', 2);
});

test('message cache tiers are independent and assumptions never hide missing reads or unknown lifetimes', t => {
  const { run, price } = sandbox(t);
  price({ messages: { regular: '1', read: '0.25', writeShort: '2', writeLong: '3', output: '4' } });
  const usage = {
    input_tokens: 10, cache_read_input_tokens: 4, cache_creation_input_tokens: 5, output_tokens: 1,
    cache_creation: { ephemeral_5m_input_tokens: 3, ephemeral_1h_input_tokens: 2 }
  };
  const record = { type: 'message', usage };
  const args = [...priced, '--assume-no-writes', '--json'];
  const report = JSON.parse(run(args, JSON.stringify(record), 0));
  assert.equal(report.groups[0].estimate.total, '0.000027');
  delete usage.cache_creation;
  const unknown = JSON.parse(run(args, JSON.stringify(record), 1)).groups[0];
  assert.deepEqual(unknown.review, [{ line: 1, flags: ['unknownTTL'] }]);
  delete usage.cache_read_input_tokens;
  delete usage.cache_creation_input_tokens;
  const flagged = JSON.parse(run(args, JSON.stringify(record), 1)).groups[0];
  assert.deepEqual(flagged.review, [{ line: 1, flags: ['missingRead', 'missingWrite'] }]);
  assert.deepEqual(flagged.assumed, []);
});

test('valid rate zero, malformed UTF-8 and byte limits have distinct outcomes', t => {
  const { run, price, write } = sandbox(t);
  price({ chat: { regular: '0', read: '0', output: '0' } });
  const data = JSON.stringify(chat);
  const atLimit = data.padEnd(2 * 1024 * 1024, ' ');
  assert.equal(JSON.parse(run([...priced, '--json'], atLimit, 0)).groups[0].estimate.total, '0');
  write('hidden big.json', atLimit + ' ');
  const large = JSON.parse(run(['hidden big.json', '--json'], '', 1));
  assert.deepEqual(large.errors, [{ line: 1, code: 'tooLarge' }]);
  run([], Buffer.from([0xff, 0xfe, 0]), 2);
});
