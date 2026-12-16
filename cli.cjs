#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { build } = require('./report.js');

const help = [
  'Token Receipt - estimate costs from saved final usage records.',
  'Usage: node cli.cjs [INPUT|-] [--rates FILE] [--assume-no-writes] [--json]',
  '       node cli.cjs --help',
  '',
  'Read a UTF-8 JSON object, array or JSONL. Omit INPUT or use - for stdin.',
  '--rates FILE       JSON by format, with decimal strings in USD per million tokens.',
  '                   Example: {"chat":{"regular":"2","read":"0.5","output":"6"}}',
  '--assume-no-writes Treat an absent write count as zero only when no writes',
  '                   are recorded and no other details need review.',
  '--json             Emit the versioned receipt, including line numbers and codes.',
  '',
  'Exit 0 for a complete estimate or help, 1 for an incomplete receipt,',
  '2 for invalid arguments, unreadable input, invalid rates or output failure.'
].join('\n');

function parseArgs(args) {
  const opts = { input: null, rates: null, json: false, assumeNoWrites: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json' && !opts.json) opts.json = true;
    else if (arg === '--assume-no-writes' && !opts.assumeNoWrites) opts.assumeNoWrites = true;
    else if (arg === '--rates' && !opts.rates && args[i + 1] && !args[i + 1].startsWith('-')) {
      opts.rates = args[++i];
    } else if (opts.input === null && arg && (arg === '-' || !arg.startsWith('-'))) {
      opts.input = arg;
    } else return null;
  }
  return opts;
}

async function readInput(file) {
  const stream = !file || file === '-' ? process.stdin : fs.createReadStream(file);
  const chunks = [];
  let bytes = 0;
  for await (const part of stream) {
    chunks.push(part);
    bytes += part.length;
    // Stop here and let the shared parser report tooLarge, even on a long pipe.
    if (bytes > 2 * 1024 * 1024) return Buffer.concat(chunks).toString('utf8');
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
}

function formatReceipt(report) {
  const lines = [
    'Token Receipt - ' + (report.complete ? 'complete estimate' : 'incomplete estimate'),
    'Accepted: ' + report.records + '  Rejected: ' + report.rejected
  ];
  for (const { line, code } of report.errors) lines.push('Rejected ' + line + ': ' + code);
  for (const group of report.groups) {
    const { counts } = group.usage;
    lines.push('', group.format + ' - ' + group.records + ' records',
      '  Tokens: ' + counts.input + ' input, ' + counts.output + ' output',
      '  Cache: ' + counts.read + ' read, ' + counts.writeShort + ' short writes, ' +
        counts.writeLong + ' long writes, ' + counts.writeUnknown + ' writes of unknown lifetime',
      '  Eligible for pricing: ' + group.priceable + '/' + group.records);
    for (const { line, flags } of group.review) {
      lines.push('  Review ' + line + ': ' + flags.join(', '));
    }
    for (const { line, flags } of group.assumed) {
      lines.push('  Assumed zero writes for ' + line + ': ' + flags.join(', '));
    }
    if (group.estimate.missing.length) {
      lines.push('  Missing rates (--rates): ' + group.estimate.missing.join(', '));
    }
    if (group.complete) lines.push('  Group estimate: USD ' + group.estimate.total);
    else lines.push('  Group estimate unavailable until review and pricing are complete.');
  }
  if (report.groups.some(g => g.review.some(item => item.flags.length === 1 && item.flags[0] === 'missingWrite'))) {
    lines.push('', 'Check missing write counts. Use --assume-no-writes only if zero is correct.');
  }
  return lines.join('\n');
}

// File errors and JSON parser messages may contain private input. Use fixed diagnostics.
function fail(message) {
  process.exitCode = 2;
  process.stderr.write('Token Receipt: ' + message + '\n');
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(help + '\n');
    return;
  }
  const opts = parseArgs(args);
  if (!opts) return fail('Invalid arguments. Use --help for usage.');
  let rates = {};
  if (opts.rates) {
    try {
      rates = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(opts.rates)));
    } catch {
      return fail('Cannot read the rate table as UTF-8 JSON.');
    }
    // Validate the entire table before waiting for stdin, even for unused formats.
    build('', rates);
  }
  let text;
  try {
    text = await readInput(opts.input);
  } catch {
    return fail('Cannot read the usage input as UTF-8.');
  }
  const report = build(text, rates, { assumeNoWrites: opts.assumeNoWrites });
  process.exitCode = report.complete ? 0 : 1;
  process.stdout.write((opts.json ? JSON.stringify(report) : formatReceipt(report)) + '\n');
}

process.stderr.on('error', () => { process.exitCode = 2; });
process.stdout.on('error', () => fail('Could not write the receipt.'));
main(process.argv.slice(2)).catch(error => {
  if (error.code === 'INVALID_RATE' || error.code === 'INVALID_RATES') {
    fail('Invalid rate table. Use format keys and decimal strings. See --help.');
  } else fail('Could not create the receipt.');
});
