'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { quote } = require('../pricing.js');

// All usage and prices in this file are fictional.
const row = (overrides = {}) => ({
  line: 1, format: 'messages', input: 0, regular: 0, read: 0, writeShort: 0,
  writeLong: 0, writeUnknown: 0, output: 0, reasoning: 0, flags: [], ...overrides
});
const example = row({ input: 1000000, regular: 400000, read: 300000, writeShort: 150000,
  writeLong: 100000, writeUnknown: 50000, output: 250000, reasoning: 75000 });
const rates = { regular: '2', read: '0.5', writeShort: '3', writeLong: '4', writeUnknown: '5', output: '8' };

test('a million inputs are partitioned, reasoning is already in the output', () => {
  const receipt = quote([example], rates);
  assert.deepEqual(receipt, {
    format: 'messages', records: 1,
    counts: { input:'1000000', regular:'400000', read:'300000', writeShort:'150000',
      writeLong:'100000', writeUnknown:'50000', output:'250000', reasoning:'75000',
      total:'1250000', duplicateExtra:'675000', duplicateTotal:'1925000' },
    rates, costs: { regular:'0.8', read:'0.15', writeShort:'0.45', writeLong:'0.4',
      writeUnknown:'0.25', output:'2' },
    known:'4.05', total:'4.05', missing:[], inputCost:'2.05', regularInput:'2', difference:'-0.05'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(receipt)), receipt);
});

test('the quote can show savings and a sub-cent difference in the same currency', () => {
  const q = quote([row({format:'responses',input:2,regular:1,read:1})],
    { regular:' 002.00000000 ', read:'0.00000001' });
  assert.equal(q.rates.regular, '2');
  assert.equal(q.total, '0.00000200000001');
  assert.equal(q.regularInput, '0.000004');
  assert.equal(q.difference, '0.00000199999999');
});

test('sum the smallest possible billable units without per-row rounding', () => {
  const one = row({format:'chat', input:1, regular:1});
  const tiny = { regular:'0.00000001' };
  assert.equal(quote([one], tiny).total, '0.00000000000001');
  assert.equal(quote(Array(1000).fill(one), tiny).total, '0.00000000001');
  assert.equal(quote([one, one], {regular:'5000'}).total, '0.01');
  assert.equal(quote([one], {regular:'5000'}).total, '0.005');
});

test('aggregate large counts and rates without converting amounts to Number', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const huge = row({input:max, regular:max, output:max, reasoning:max});
  const q = quote([huge,huge], { regular:'1000000', output:'0' });
  assert.equal(q.counts.total,'36028797018963964');
  assert.equal(q.total,'18014398509481982');
  const n = '1000000000000000000000000000000';
  const big = quote([row({input:n, regular:n})], {regular:'1000000000000000.00000001'});
  assert.equal(big.total, '1000000000000000000000010000000000000000');
});

test('empty batch differs from one real zero row, including comparison totals', () => {
  const empty = quote([]);
  assert.equal(empty.records,0);
  assert.equal(empty.format,null);
  assert.equal(empty.known,'0');
  for (const key of ['total','inputCost','regularInput','difference']) assert.equal(empty[key],null);
  const zero = quote([row()]);
  assert.equal(zero.records,1);
  for (const key of ['total','inputCost','regularInput','difference']) assert.equal(zero[key],'0');
  assert.deepEqual(zero.missing,[]);
  assert.ok(Object.values(zero.rates).every(x => x === null));
  assert.ok(Object.values(zero.costs).every(x => x === '0'));
});

test('missing used rates are distinct from explicit zero and unused categories', () => {
  const q = quote([example], { regular:'2', read:' ', writeShort:null, writeLong:'0', output:'8' });
  assert.deepEqual(q.missing,['read','writeShort','writeUnknown']);
  assert.equal(q.known,'2.8');
  assert.equal(q.costs.writeLong,'0');
  assert.equal(q.costs.read,null);
  assert.equal(q.total,null);
  assert.equal(q.regularInput,'2');
  assert.equal(q.inputCost,null);
  assert.equal(q.difference,null);
  assert.equal(quote([example], Object.fromEntries(Object.keys(rates).map(k => [k,'0']))).total,'0');
});

test('missing output price does not hide a complete input comparison', () => {
  const q = quote([row({input:1, read:1, output:1})], {regular:'2',read:'1'});
  assert.deepEqual(q.missing,['output']);
  assert.equal(q.total,null);
  assert.equal(q.inputCost,'0.000001');
  assert.equal(q.difference,'0.000001');
  const cached = quote([row({input:1,read:1})], {read:'1'});
  assert.equal(cached.total,'0.000001');
  assert.equal(cached.regularInput,null);
  assert.equal(cached.difference,null);
  assert.deepEqual(cached.missing,[]);
});

test('invalid and mixed rows fail before opposite differences can cancel out', () => {
  for (const rows of [null,{},'x']) assert.throws(()=>quote(rows),{code:'INVALID_ROWS'});
  for (const bad of [null,[],{},row({format:'other'}),false]) {
    assert.throws(()=>quote([bad]),{code:'INVALID_ROW'});
  }
  assert.throws(()=>quote([example,row({format:'chat'})]),{code:'MIXED_FORMATS'});
  assert.throws(()=>quote([row({input:1}),row({regular:1})]),{code:'INCONSISTENT_COUNTS',field:'input'});
  assert.throws(()=>quote([row({reasoning:1}),row({output:1})]),{code:'INCONSISTENT_COUNTS',field:'reasoning'});
});

test('negative, unsafe, absent and inexact counts are refused', () => {
  for (const value of [-1,0.5,NaN,Infinity,2**53,undefined,null,'-2','1e2','1.0','',true,[],{}]) {
    assert.throws(()=>quote([row({output:value})]),{code:'INVALID_COUNT',field:'output'});
  }
  const incomplete=row();
  delete incomplete.writeUnknown;
  assert.throws(()=>quote([incomplete]),{code:'INVALID_COUNT',field:'writeUnknown'});
});

test('validate every supplied price even when that tier has no usage', () => {
  for (const value of ['0.000000001','-1','50%','2.','+2','1,000','2e6','0x10',2,0,[],{},true]) {
    assert.throws(()=>quote([row()],{read:value}),{code:'INVALID_RATE',field:'read'});
  }
  for (const bad of [null,[],false,new Date(),{unknown:'1'}]) {
    assert.throws(()=>quote([row()],bad),{code:'INVALID_RATES'});
  }
});

test('diagnostics, receipts and browser globals exclude private parser metadata', () => {
  const raw = 'fictional-private-placeholder';
  const sample = Object.freeze(row({flags:[raw], line:23, extra:raw}));
  const list = Object.freeze([sample]);
  const q = quote(list,Object.freeze({}));
  assert.ok(!JSON.stringify(q).includes(raw));
  for(const run of [()=>quote([row({format:raw})]),()=>quote([row({read:raw})]),
    ()=>quote([row()],{[raw]:'3'}),()=>quote([row()],{regular:raw})]) {
    assert.throws(run,error=>error instanceof TypeError && ![error.message,JSON.stringify(error)].join('').includes(raw));
  }
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../pricing.js'),'utf8'),context);
  assert.deepEqual(Object.keys(context),['ReceiptPricing']);
  assert.deepEqual(JSON.parse(JSON.stringify(context.ReceiptPricing.quote([example],rates))),quote([example],rates));
});

test('unreported reasoning keeps full output pricing and counts only reported subsets', () => {
  const one = row({output:7, reasoning:null});
  const two = row({output:5, reasoning:2});
  const q = quote([one,two], {output:'1'});
  assert.equal(q.total, '0.000012');
  assert.equal(q.counts.output, '12');
  assert.equal(q.counts.reasoning, '2');
  assert.equal(q.counts.duplicateExtra, '2');
  assert.equal(q.counts.duplicateTotal, '14');
});

test('all three parsed formats produce the same bill with equivalent input partitions', () => {
  const { parse } = require('../usage.js');
  const samples = [
    {prompt_tokens:10, completion_tokens:7, prompt_tokens_details:{cached_tokens:4}},
    {object:'response', usage:{input_tokens:10, output_tokens:7,
      input_tokens_details:{cached_tokens:4, cache_write_tokens:0}}},
    {type:'message', usage:{input_tokens:6, cache_read_input_tokens:4,
      cache_creation_input_tokens:0, output_tokens:7}}
  ];
  for (const sample of samples) {
    const {rows,errors} = parse(JSON.stringify(sample));
    assert.deepEqual(errors,[]);
    const q = quote(rows,{regular:'2', read:'0.5', output:'3'});
    assert.equal(q.total,'0.000035');
    assert.equal(q.regularInput,'0.00002');
    assert.equal(q.difference,'0.000006');
    assert.equal(q.counts.total,'17');
  }
});
