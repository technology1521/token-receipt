/* Exact USD quotes for a single usage format. No provider rates are assumed. */
(function (root) {
  'use strict';

  const tiers = ['regular', 'read', 'writeShort', 'writeLong', 'writeUnknown', 'output'];
  const fields = ['input', ...tiers, 'reasoning'];
  const formats = ['chat', 'responses', 'messages'];
  const ratePlaces = 8;
  // Each rate is USD per million tokens. Its fixed-point numerator times a
  // token count is therefore an exact number of 10^-14 USD units.
  const usdPlaces = ratePlaces + 6;

  function fail(code, field = null) {
    throw Object.assign(new TypeError(code), { code, field });
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.prototype.toString.call(value) === '[object Object]';
  }

  function count(value, field) {
    if (Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    fail('INVALID_COUNT', field);
  }

  function rate(value, field) {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') fail('INVALID_RATE', field);
    const text = value.trim();
    if (text === '') return null;
    const parts = /^(\d+)(?:\.(\d{1,8}))?$/.exec(text);
    if (!parts) fail('INVALID_RATE', field);
    return BigInt(parts[1] + (parts[2] || '').padEnd(ratePlaces, '0'));
  }

  function decimal(value, places = usdPlaces) {
    if (value === null) return null;
    const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
    const tail = digits.slice(-places).replace(/0+$/, '');
    return (value < 0n ? '-' : '') + digits.slice(0, -places) + (tail ? '.' + tail : '');
  }

  function subtotal(tokens, price) {
    return tokens === 0n ? 0n : price === null ? null : tokens * price;
  }

  function quote(rows, rates = {}) {
    if (!Array.isArray(rows)) fail('INVALID_ROWS');
    if (!isRecord(rates) || Object.keys(rates).some(key => !tiers.includes(key))) fail('INVALID_RATES');
    const prices = {};
    for (const key of tiers) {
      prices[key] = rate(Object.hasOwn(rates, key) ? rates[key] : undefined, key);
    }

    let format = null;
    const sums = Object.fromEntries(fields.map(key => [key, 0n]));
    for (const row of rows) {
      if (!isRecord(row) || !Object.hasOwn(row, 'format') || !formats.includes(row.format)) {
        fail('INVALID_ROW');
      }
      if (format !== null && row.format !== format) fail('MIXED_FORMATS');
      format = row.format;
      const n = {};
      for (const key of fields) {
        if (!Object.hasOwn(row, key)) fail('INVALID_COUNT', key);
        // A null reasoning breakdown leaves output pricing unchanged. Only
        // reported subsets contribute to the illustrative duplicate count.
        const value = row[key];
        n[key] = key === 'reasoning' && value === null ? 0n : count(value, key);
        sums[key] += n[key];
      }
      // Check each row before an opposite error in another row can cancel it.
      if (n.input !== n.regular + n.read + n.writeShort + n.writeLong + n.writeUnknown) {
        fail('INCONSISTENT_COUNTS', 'input');
      }
      if (n.reasoning > n.output) fail('INCONSISTENT_COUNTS', 'reasoning');
    }

    // This double-counting scenario is illustrative, never a billing adjustment.
    sums.total = sums.input + sums.output;
    sums.duplicateExtra = sums.input - sums.regular + sums.reasoning;
    sums.duplicateTotal = sums.total + sums.duplicateExtra;
    const counts = Object.fromEntries(Object.entries(sums).map(([key, n]) => [key, n.toString()]));
    const normalized = {};
    const costs = {};
    const missing = [];
    let known = 0n;
    let inputCost = rows.length ? 0n : null;
    for (const key of tiers) {
      const cost = subtotal(sums[key], prices[key]);
      normalized[key] = decimal(prices[key], ratePlaces);
      costs[key] = decimal(cost);
      if (cost === null) missing.push(key);
      else known += cost;
      if (key !== 'output' && inputCost !== null) inputCost = cost === null ? null : inputCost + cost;
    }
    const regularInput = rows.length ? subtotal(sums.input, prices.regular) : null;
    const difference = regularInput === null || inputCost === null ? null : regularInput - inputCost;
    return {
      format, records: rows.length, counts, rates: normalized, costs,
      known: decimal(known), total: rows.length && !missing.length ? decimal(known) : null,
      missing, inputCost: decimal(inputCost), regularInput: decimal(regularInput),
      difference: decimal(difference)
    };
  }

  const api = Object.freeze({ quote });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ReceiptPricing = api;
})(globalThis);
