"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { runInNewContext } = require("node:vm");
const { readFileSync } = require("node:fs");
const { parse } = require("../usage.js");

const text = JSON.stringify;
const read = row => parse(text(row));
const chat = () => ({
  prompt_tokens: 1000, completion_tokens: 80, total_tokens: 1080,
  prompt_tokens_details: { cached_tokens: 400 },
  completion_tokens_details: { reasoning_tokens: 30 }
});
const response = () => ({
  input_tokens: 1000, output_tokens: 80, total_tokens: 1080,
  input_tokens_details: { cached_tokens: 400, cache_write_tokens: 200,
    cache_write_tokens_details: { ttl_30m_tokens: 110, ttl_12h_tokens: 90 } },
  output_tokens_details: { reasoning_tokens: 30 }
});
const message = () => ({
  input_tokens: 400, output_tokens: 80, cache_read_input_tokens: 400, cache_creation_input_tokens: 200,
  cache_creation: { ephemeral_5m_input_tokens: 110, ephemeral_1h_input_tokens: 90 },
  output_tokens_details: { thinking_tokens: 30 }
});
const checkError = (row, code) =>
  assert.deepEqual(read(row), { rows: [], errors: [{ line: 1, code }] }, code);

test("three denominators reconcile without adding cached or reasoning tokens twice", () => {
  const result = read([chat(), response(), message()]);
  const base = { input: 1000, read: 400, output: 80, reasoning: 30, writeUnknown: 0, flags: [] };
  assert.deepEqual(result, { rows: [
    { ...base, line: 1, format: "chat", regular: 600, writeShort: 0, writeLong: 0 },
    { ...base, line: 2, format: "responses", regular: 400, writeShort: 110, writeLong: 90 },
    { ...base, line: 3, format: "messages", regular: 400, writeShort: 110, writeLong: 90 }
  ], errors: [] });
});

test("full envelopes and a bare usage give identical results, without payload fields", () => {
  const input = [
    { object: "chat.completion", id: "hidden-chat", model: "hidden-model", choices: [
      { message: { content: "hidden-text" }, finish_reason: "stop" }], usage: chat() },
    { object: "response", status: "completed", id: "hidden-response", output: ["hidden-tool"], usage: response() },
    { type: "message", role: "assistant", id: "hidden-message", content: ["hidden-body"], stop_reason: "end_turn", usage: message() }
  ];
  assert.deepEqual(read(input), read([chat(), response(), message()]));
  assert.doesNotMatch(text(read(input)), /hidden/);
  assert.equal(parse("\uFEFF\r\n" + text(input[1], null, 2)).rows[0].line, 2);
});

test("missing cache details remain uncertain, zero is a real observation", () => {
  const small = { input_tokens: 12, output_tokens: 8 };
  checkError(small, "ambiguousFormat");
  const { rows, errors } = read([
    { object: "response", usage: small }, { type: "message", usage: small },
    { prompt_tokens: 12, completion_tokens: 8 },
    { ...small, input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 } },
    { ...small, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    { ...small, input_tokens_details: null, output_tokens_details: {reasoning_tokens: 0} }
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map(r => r.flags), [
    ["missingRead", "missingWrite"], ["missingRead", "missingWrite"], ["missingRead"],
    [], [], ["missingRead", "missingWrite"]
  ]);
  assert.deepEqual(rows.map(r => r.reasoning), [null, null, null, null, null, 0]);
  assert.equal(rows[4].regular, 12);
});

test("a partial or absent cache breakdown never guesses the missing lifetime", () => {
  const r = response(), m = message(), c = chat();
  delete r.input_tokens_details.cache_write_tokens_details.ttl_30m_tokens;
  delete m.cache_creation;
  c.prompt_tokens_details.cache_write_tokens = 20;
  const { rows, errors } = read([r, m, c]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map(row => [row.regular, row.writeShort, row.writeLong, row.writeUnknown, row.flags]), [
    [400, 0, 90, 110, ["unknownTTL"]], [400, 0, 0, 200, ["unknownTTL"]], [580, 0, 0, 20, ["unknownTTL"]]
  ]);
  delete r.input_tokens_details.cache_write_tokens;
  assert.deepEqual(read(r).rows[0].flags, ["missingWrite"]);
  const complete = message();
  delete complete.cache_creation_input_tokens;
  assert.equal(read(complete).rows[0].input, 1000);
  assert.deepEqual(read(complete).rows[0].flags, []);
});

test("whole-record failures preserve surrounding JSONL records, source lines and no raw content", () => {
  const data = [
    "\uFEFF", text(chat()), '{"hidden-broken', "", text({ error: "hidden-error" }), text(message()),
    text({ object: "response", usage: null }), text(response())
  ].join("\r\n");
  const result = parse(data);
  assert.deepEqual(result.rows.map(row => row.line), [2, 6, 8]);
  assert.deepEqual(result.errors, [{ line: 3, code: "invalidJSON" }, { line: 5, code: "notFinal" },
    {line: 7, code: "invalidRecord"}]);
  assert.doesNotMatch(text(result), /hidden|broken|SyntaxError/);
});

test("first valid ID wins within one input, failed rows and prior calls do not consume the ID", () => {
  const good = { id: "hidden", usage: chat() };
  const input = [{ id: "hidden", usage: { ...chat(), prompt_tokens: -1 } }, good, { ...good, usage: response() }, chat(), chat()];
  const result = read(input);
  assert.deepEqual(result.rows.map(r => r.line), [2,4,5]);
  assert.deepEqual(result.errors, [{line:1, code:"invalidCount"}, {line:3, code:"duplicateId"}]);
  assert.equal(read(good).rows.length, 1);
  assert.doesNotMatch(text(result), /hidden/);
  checkError({ id: "a", usage: { ...chat(), id: "b" } }, "invalidId");
  checkError({ id: " ", usage: chat() }, "invalidId");
});

test("reject intermediate events and unfinished wrappers even when they carry a usage snapshot", () => {
  for (const row of [
    { object: "chat.completion.chunk", usage: chat() }, { type: "message_delta", usage: message() },
    { type: "response.in_progress", usage: response() }, { type: "response.completed", response: { usage: response() } },
    { choices: [{ delta: { content: "hidden" } }], usage: chat() }
  ]) checkError(row, "streamEvent");
  for (const row of [
    { object: "response", status: "incomplete", usage: response() }, { type: "message", stop_reason: null, usage: message() },
    { object: "chat.completion", choices: [{ finish_reason: null }], usage: chat() }
  ]) checkError(row, "notFinal");
});

test("conflicting family evidence and misplaced usage fields are not silently converted", () => {
  for (const row of [
    { ...chat(), input_tokens: 450 }, { ...message(), input_tokens_details: { cached_tokens: 10 } },
    { object: "response", usage: message() }, { type: "message", usage: response() },
    { object: "chat.completion", usage: response() }, { output_tokens: 100, usage: chat() },
    { ...chat(), cached_tokens: 50 }, { ...response(), cache_read_input_tokens: 10 },
    { ...chat(), prompt_tokens_details: { cache_read_input_tokens: 0 } }
  ]) checkError(row, "formatConflict");
});

test("misplaced counts, unknown cache lifetimes and null write counts are not confirmed zeros", () => {
  checkError({ ...response(), input_tokens_details: { cached_tokens: 0, ttl_30m_tokens: 15 } }, "formatConflict");
  checkError({ ...chat(), completion_tokens_details: { cached_tokens: 0 } }, "formatConflict");
  checkError({ ...message(), cache_creation: { ephemeral_other_input_tokens: 4 } }, "invalidDetails");
  const c = chat();
  c.prompt_tokens_details.cache_write_tokens = null;
  assert.deepEqual(read(c).rows[0].flags, ["missingWrite"]);
  checkError({ choices: "not an array", usage: chat() }, "invalidRecord");
  checkError({ sequence_number: 1, usage: response() }, "streamEvent");
});

test("mixed input reconciles ordinary tokens, reads and both lifetime buckets across formats", () => {
  const fixtures = [];
  for (const ordinary of [0, 17]) for (const hits of [0, 43]) {
    for (const fast of [0, 101]) for (const slow of [0, 251]) {
      fixtures.push({
        input_tokens: ordinary + hits + fast + slow, output_tokens: 7,
        input_tokens_details: {
          cached_tokens: hits, cache_write_tokens: fast + slow,
          cache_write_tokens_details: { ttl_30m_tokens: fast, ttl_12h_tokens: slow }
        }
      }, {
        input_tokens: ordinary, output_tokens: 7, cache_read_input_tokens: hits,
        cache_creation_input_tokens: fast + slow,
        cache_creation: { ephemeral_5m_input_tokens: fast, ephemeral_1h_input_tokens: slow }
      });
    }
  }
  const { rows, errors } = read(fixtures);
  assert.deepEqual(errors, []);
  for (let i = 0; i < rows.length; i += 2) {
    const { line, format, ...a } = rows[i];
    const { line: otherLine, format: otherFormat, ...b } = rows[i + 1];
    assert.deepEqual(a,b);
    assert.equal(a.regular,fixtures[i+1].input_tokens);
    assert.equal(a.input,fixtures[i].input_tokens);
    assert.equal(a.input, a.regular + a.read + a.writeShort + a.writeLong + a.writeUnknown);
  }
});

test("missing, malformed, overlarge, fractional and string counts fail before use", () => {
  checkError({ prompt_tokens: 10 }, "missingCount");
  for (const invalid of ["10", true, null, 0.1, -1, [], 2 ** 53]) {
    checkError({ ...chat(), completion_tokens: invalid }, "invalidCount");
  }
  checkError({ ...response(), input_tokens_details: [] }, "invalidDetails");
  checkError({ ...message(), cache_creation: "hidden" }, "invalidDetails");
  checkError({ ...chat(), prompt_tokens_details: {cached_tokens: "0"} }, "invalidCount");
  checkError({ prompt_tokens:Number.MAX_SAFE_INTEGER, completion_tokens: 1 }, "overflow");
  checkError({ ...message(), input_tokens:Number.MAX_SAFE_INTEGER }, "overflow");
});

test("reject conflicting totals, cache underflow and reasoning beyond output", () => {
  checkError({ ...chat(), total_tokens: 999 }, "totalMismatch");
  checkError({ ...response(), input_tokens: 599 }, "cacheOverflow");
  checkError({ ...message(), cache_creation_input_tokens: 201 }, "writeMismatch");
  checkError({ ...message(), cache_creation: { ephemeral_1h_input_tokens: 201 } }, "writeMismatch");
  checkError({ ...response(), output_tokens_details: {reasoning_tokens: 81} }, "reasoningOverflow");
  checkError({ ...message(), output_tokens_details: {thinking_tokens: 81} }, "reasoningOverflow");
  const exact = read({ ...response(), output_tokens_details: {reasoning_tokens: 80} });
  assert.equal(exact.rows[0].reasoning, 80);
});

test("apply the byte and record ceilings to the entire import", () => {
  assert.equal(parse("  \n").errors[0].code, "empty");
  checkError([], "empty");
  checkError(null, "invalidRecord");
  const row = text({ prompt_tokens: 0, completion_tokens: 0 });
  assert.equal(parse(" ".repeat(2 * 1024 * 1024 - row.length) + row).rows.length, 1);
  assert.equal(parse("茶".repeat(700000)).errors[0].code, "tooLarge");
  assert.equal(parse((row + "\n").repeat(5000)).rows.length, 5000);
  assert.deepEqual(parse((row + "\n").repeat(5001)), { rows:[], errors:[{line:1, code:"tooMany"}] });
  checkError(Array(5001).fill(chat()), "tooMany");
});

test("the browser IIFE and CommonJS expose the same single pure parser", () => {
  const scope = {};
  runInNewContext(readFileSync(require.resolve("../usage.js"), "utf8"), scope);
  const input = text([chat(), message(), response(), null]);
  assert.deepEqual(Object.keys(scope.ReceiptUsage), ["parse"]);
  assert.equal(text(scope.ReceiptUsage.parse(input)), text(parse(input)));
});
