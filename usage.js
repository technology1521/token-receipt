// Normalize saved final usage records. Never copy a response or identifier to the result.
(function (root) {
  "use strict";

  const MAX_BYTES = 2 * 1024 * 1024;
  const MAX_RECORDS = 5000;
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const any = (value, keys) => keys.some(key => owns(value, key));
  const chatKeys = ["prompt_tokens", "completion_tokens", "prompt_tokens_details", "completion_tokens_details"];
  const commonKeys = ["input_tokens", "output_tokens", "input_tokens_details", "output_tokens_details"];
  const messageKeys = ["cache_read_input_tokens", "cache_creation_input_tokens", "cache_creation"];
  const stats = [...chatKeys, ...commonKeys, ...messageKeys, "total_tokens"];
  const misplaced = ["cached_tokens", "cache_write_tokens", "cache_write_tokens_details",
    "ttl_30m_tokens", "ttl_12h_tokens", "ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens",
    "reasoning_tokens", "thinking_tokens"];

  class RecordError {
    constructor(code) { this.code = code; }
  }
  function reject(code) { throw new RecordError(code); }

  function count(source, key, required = false) {
    if (!owns(source, key)) {
      if (required) reject("missingCount");
      return null;
    }
    const value = source[key];
    if (value === null && !required) return null;
    if (!Number.isSafeInteger(value) || value < 0) reject("invalidCount");
    return value === 0 ? 0 : value;
  }

  function details(source, key) {
    const value = source[key];
    if (value == null) return {};
    if (!object(value)) reject("invalidDetails");
    return value;
  }

  function add(a, b) {
    const value = a + b;
    if (!Number.isSafeInteger(value)) reject("overflow");
    return value;
  }

  function checkEnvelope(row) {
    if (!object(row)) reject("invalidRecord");
    const kind = row.type;
    if (row.object === "chat.completion.chunk" || row.stream === true || owns(row, "delta") ||
        owns(row, "sequence_number") ||
        (typeof kind === "string" && /^(?:response\.|message_|content_block_|ping$)/.test(kind)) ||
        (Array.isArray(row.choices) && row.choices.some(c => object(c) && owns(c, "delta")))) {
      reject("streamEvent");
    }
    if (row.error != null || kind === "error" || (owns(row, "status") && row.status !== "completed") ||
        (owns(row, "stop_reason") && row.stop_reason == null) ||
        (Array.isArray(row.choices) && row.choices.some(c => object(c) &&
          owns(c, "finish_reason") && c.finish_reason == null))) reject("notFinal");
    if ((owns(row, "choices") && !Array.isArray(row.choices)) ||
        (owns(row, "object") && !["chat.completion", "response"].includes(row.object)) ||
        (owns(row, "type") && kind !== "message")) reject("invalidRecord");
  }

  function identify(row, usage, out) {
    const chat = row.object === "chat.completion" || owns(row, "choices") || any(usage, chatKeys);
    const responses = row.object === "response" || owns(usage, "input_tokens_details") ||
      owns(out, "reasoning_tokens");
    const messages = row.type === "message" || any(usage, messageKeys) || owns(out, "thinking_tokens");
    if (Number(chat) + Number(responses) + Number(messages) > 1 || (chat && any(usage, commonKeys)) ||
        any(usage, misplaced)) reject("formatConflict");
    if (chat) return "chat";
    if (messages) return "messages";
    if (responses) return "responses";
    // Bare input/output counts can mean inclusive or ordinary input.
    if (any(usage, commonKeys)) reject("ambiguousFormat");
    reject("invalidRecord");
  }

  function writes(source, messages, flags) {
    const total = count(source, messages ? "cache_creation_input_tokens" : "cache_write_tokens");
    const split = details(source, messages ? "cache_creation" : "cache_write_tokens_details");
    const shortKey = messages ? "ephemeral_5m_input_tokens" : "ttl_30m_tokens";
    const longKey = messages ? "ephemeral_1h_input_tokens" : "ttl_12h_tokens";
    const short = count(split, shortKey);
    const long = count(split, longKey);
    const known = add(short ?? 0, long ?? 0);
    const full = short !== null && long !== null;
    if (any(split, messages ? ["ttl_30m_tokens", "ttl_12h_tokens"] :
      ["ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens"])) reject("formatConflict");
    if (Object.keys(split).some(key => key !== shortKey && key !== longKey)) reject("invalidDetails");
    if (total !== null && (known > total || (full && known !== total))) reject("writeMismatch");
    if (total === null && !full) flags.push("missingWrite");
    const unknown = (total ?? known) - known;
    if (unknown) flags.push("unknownTTL");
    return { writeShort: short ?? 0, writeLong: long ?? 0, writeUnknown: unknown };
  }

  function normalize(row, usage, line) {
    const out = details(usage, "output_tokens_details");
    const format = identify(row, usage, out);
    const chat = format === "chat";
    const messages = format === "messages";
    const base = count(usage, chat ? "prompt_tokens" : "input_tokens", true);
    const output = count(usage, chat ? "completion_tokens" : "output_tokens", true);
    const inputDetails = messages ? usage : details(usage, chat ? "prompt_tokens_details" : "input_tokens_details");
    const outputDetails = chat ? details(usage, "completion_tokens_details") : out;
    if ((!messages && any(inputDetails, [...messageKeys, "ttl_30m_tokens", "ttl_12h_tokens",
        "ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens", "thinking_tokens", "reasoning_tokens"])) ||
        any(outputDetails, [...messageKeys, "cached_tokens", "cache_write_tokens", "cache_write_tokens_details"]) || (chat &&
        (owns(inputDetails, "cache_write_tokens_details") || owns(outputDetails, "thinking_tokens")))) {
      reject("formatConflict");
    }
    const reasoning = count(outputDetails, messages ? "thinking_tokens" : "reasoning_tokens");
    if (reasoning !== null && reasoning > output) reject("reasoningOverflow");
    const flags = [];
    const cached = count(inputDetails, messages ? "cache_read_input_tokens" : "cached_tokens");
    if (cached === null) flags.push("missingRead");
    const read = cached ?? 0;
    let writeShort = 0, writeLong = 0, writeUnknown = 0;
    if (chat) {
      // Chat has an optional aggregate write count, without lifetime buckets.
      writeUnknown = count(inputDetails, "cache_write_tokens") ?? 0;
      if (inputDetails.cache_write_tokens === null) flags.push("missingWrite");
      if (writeUnknown) flags.push("unknownTTL");
    } else {
      ({ writeShort, writeLong, writeUnknown } = writes(inputDetails, messages, flags));
    }
    const cache = add(add(read, writeUnknown), add(writeShort, writeLong));
    if (!messages && cache > base) reject("cacheOverflow");
    const input = messages ? add(base, cache) : base;
    const regular = input - cache;
    const total = add(input, output);
    if (owns(usage, "total_tokens") && count(usage, "total_tokens", true) !== total) reject("totalMismatch");
    return { line, format, input, regular, read, writeShort, writeLong, writeUnknown, output, reasoning, flags };
  }

  function exceedsLimit(text) {
    if (text.length > MAX_BYTES) return true;
    let bytes = 0;
    for (const char of text) {
      const value = char.codePointAt(0);
      bytes += value < 128 ? 1 : value < 2048 ? 2 : value < 65536 ? 3 : 4;
      if (bytes > MAX_BYTES) return true;
    }
    return false;
  }

  function parse(text) {
    const rows = [], errors = [], seen = new Set();
    const failure = code => ({ rows: [], errors: [{ line: 1, code }] });
    if (typeof text !== "string") return failure("invalidRecord");
    if (exceedsLimit(text)) return failure("tooLarge");
    const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const start = source.search(/\S/);
    if (start < 0) return failure("empty");

    function accept(row, line) {
      try {
        checkEnvelope(row);
        const usage = owns(row, "usage") ? row.usage : row;
        if (!object(usage)) reject("invalidRecord");
        if (usage !== row && (any(row, stats) || any(row, misplaced) || owns(usage, "usage"))) reject("formatConflict");
        if (usage !== row && any(usage, ["object", "type", "choices", "delta", "status", "stream"])) reject("formatConflict");
        const id = owns(row, "id") ? row.id : usage.id;
        if (id !== undefined) {
          if (typeof id !== "string" || !id.trim() || (owns(usage, "id") && id !== usage.id)) reject("invalidId");
          if (seen.has(id)) reject("duplicateId");
        }
        const item = normalize(row, usage, line);
        if (id !== undefined) seen.add(id);
        rows.push(item);
      } catch (error) {
        errors.push({ line, code: error instanceof RecordError ? error.code : "invalidRecord" });
      }
    }

    let value;
    try {
      value = JSON.parse(source);
    } catch {
      // A malformed array cannot be split safely into separate JSONL entries.
      if (source[start] === "[") return failure("invalidJSON");
    }
    if (Array.isArray(value)) {
      if (!value.length) return failure("empty");
      if (value.length > MAX_RECORDS) return failure("tooMany");
      value.forEach((row, index) => accept(row, index + 1));
    } else if (value !== undefined) {
      let line = 1;
      for (let i = 0; i < start; i++) if (source[i] === "\n") line++;
      accept(value, line);
    } else {
      let line = 1, offset = 0, last;
      do {
        last = source.indexOf("\n", offset);
        const raw = source.slice(offset, last < 0 ? source.length : last);
        if (raw.trim()) {
          if (rows.length + errors.length >= MAX_RECORDS) return failure("tooMany");
          try { accept(JSON.parse(raw), line); }
          catch { errors.push({ line, code: "invalidJSON" }); }
        }
        offset = last + 1;
        line++;
      } while (last >= 0);
    }
    return { rows, errors };
  }

  const api = { parse };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ReceiptUsage = api;
})(globalThis);
