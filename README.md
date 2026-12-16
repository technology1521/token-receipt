# Token Receipt

**[Try the 11,000 token example](https://technology1521.github.io/token-receipt/?lang=en)** · [中文](README.zh-CN.md) · [Offline HTML](https://github.com/technology1521/token-receipt/releases/latest/download/token-receipt.html) · [CLI examples](examples/README.md)

Turn a saved LLM usage record into a receipt. See what the input total includes, catch repeated counts and estimate text costs at your own rates. Runs in a browser or from the command line, with no API key or runtime packages.

[![A Chat example with 11,000 tokens. Adding cached and reasoning tokens twice gives 19,400.](docs/preview.png)](https://technology1521.github.io/token-receipt/?lang=en)

## Reproduce the count

The [Chat sample](examples/chat.json) has 10,000 input tokens, including 8,000 cache reads. Its 1,000 output tokens include 400 reasoning tokens. Add input and output once to get **11,000**. Adding both details again gives 19,400. The crossed-out number demonstrates an accounting mistake in a spreadsheet. It tells us nothing about what a provider charged.

| Component | Tokens | Fictional USD per million | Cost in USD |
| --- | ---: | ---: | ---: |
| Ordinary input | 2,000 | 2 | 0.004 |
| Cache read | 8,000 | 0.5 | 0.004 |
| Output | 1,000 | 6 | 0.006 |
| **Total** | **11,000** | | **0.014** |

Try [Responses](https://technology1521.github.io/token-receipt/?lang=en&sample=responses) and [Messages](https://technology1521.github.io/token-receipt/?lang=en&sample=messages). The sample input fields say 10,000 and 2,000 respectively. They describe the same amount of input.

| Saved format | Full input | Cache write breakdown when present |
| --- | --- | --- |
| [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `prompt_tokens` includes cache activity | An aggregate write count alone leaves lifetime unknown |
| [Responses](https://developers.openai.com/api/docs/guides/prompt-caching) | `input_tokens` includes cache activity | 30 min and 12 h on supported records |
| [Messages](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) | `input_tokens` + `cache_read_input_tokens` + `cache_creation_input_tokens` | 5 min and 1 h |

## Why can only five of seven rows be priced?

[Try the separate 15,000 token experiment](https://technology1521.github.io/notes/token-math/). Change one cache lifetime, then try treating a missing write count as zero. The subtotal grows from $0.155 for five records to $0.183 for six. One record still has no lifetime. The rates are fictional.

[Download the offline exercise](https://technology1521.github.io/data/token-math/token-math.zip) · [SHA-256](https://technology1521.github.io/data/token-math/SHA256SUMS.txt). Extract it and run `python compare.py` from that folder. With Node.js 22 or later, use `python compare.py --cli` to compare the decimal arithmetic against the bundled CLI.

## Use your own records

1. Open the [page](https://technology1521.github.io/token-receipt/) or save the [standalone file](https://github.com/technology1521/token-receipt/releases/latest/download/token-receipt.html) and open it locally. Start with just the usage fields. Leave out conversation text and credentials.
2. Drop one UTF-8 file or paste a final record, an array or JSONL. Press **Make receipt** or Ctrl / Cmd + Enter after editing. The limit is 2 MiB and 5,000 records. Keep the response type when bare counts would be ambiguous. For streams, extract the final record first.
3. Enter USD rates per million for one model and one plan per format. File imports clear the sample rates. Use the full price of each write tier. Leave unknown prices empty and enter zero for free usage. Inspect **Cost breakdown** for the arithmetic.
4. Save a PNG of the selected group or a JSON report for the batch. Both omit source text, file names, IDs and model names. Counts, costs and rates can still be sensitive. The tool processes records in the tab, makes no API calls and keeps no saved history.

[![Desktop example showing the local editor and paper receipt side by side](docs/example.png)](https://technology1521.github.io/token-receipt/?lang=en)

## Check a batch in the terminal

With Node.js 22 or later, run these commands from the source directory.

```sh
node cli.cjs examples/chat.json --rates examples/rates.json
node cli.cjs examples/review.jsonl --rates examples/rates.json --json
```

The second command deliberately exits 1. [Open the same four rows](https://technology1521.github.io/token-receipt/?lang=en&sample=review). The second ID repeats, the third row lacks cache reads and the fourth has more cache hits than input. Only row 1 can be priced.

- Exit **0** means the estimate is complete or help was requested. **1** means incomplete. **2** means an argument, rate file or I/O error. Omit the path to read stdin.
- In the [version 1 report](report.js), `usage.counts` includes all accepted records in that format. `estimate` covers only eligible records. Check `complete` on the report and each group before using a total. Review `errors`, `review` and `assumed`. Numbers in arrays use positions starting at 1. JSONL uses physical line numbers.
- The first valid record with an ID wins. Records without IDs are counted separately. A missing reasoning detail leaves output pricing unchanged. `reasoningReported` counts records with a breakdown.
- Missing reads, unknown write lifetimes and incomplete write counts hold back pricing. An absent optional Chat write count defaults to zero. Use `--assume-no-writes` only when you know an otherwise eligible record with no reported writes had zero writes. For Messages, missing cache counts leave a lower bound on input.

Rates are decimal strings with up to 8 fractional digits and 36 characters. Integer arithmetic preserves amounts as small as 0.00000000000001 USD. Text token estimates exclude tool fees, audio, service tiers, discounts and taxes. Compare against your own plan and usage definitions.

## Build and contribute

```sh
node build.cjs
node build.cjs --check
node --test test/*.test.cjs
```

The browser and CLI share [usage parsing](usage.js), [pricing](pricing.js) and [reporting](report.js). The optional [browser test](test/browser.cjs) uses Playwright and Chromium. Set `BROWSER_CHANNEL` to `chrome` or `msedge` to run against a locally installed browser with `node test/browser.cjs`.

[Report a reproducible mismatch](CONTRIBUTING.md) · [MIT](LICENSE) · [More offline tools](https://technology1521.github.io/)
