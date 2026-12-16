# Token Receipt CLI · 命令行示例

Run each command separately from the project root. These records are synthetic. [rates.json](rates.json) uses fictional USD prices per million tokens.
在项目根目录逐条运行命令。记录均为虚构数据，[费率表](rates.json)中的示例单价以美元每百万 token 计。

```sh
node cli.cjs examples/chat.json --rates examples/rates.json
node cli.cjs examples/responses.json --rates examples/rates.json
node cli.cjs examples/messages.json --rates examples/rates.json
```

| File / 文件 | Regular / 普通输入 | Cache reads / 缓存读取 | Short + long writes / 短期与长期写入 | Output / 输出 | USD / 美元 | Exit / 退出码 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [chat.json](chat.json) | 2,000 | 8,000 | 0 + 0 | 1,000 | 0.014 | 0 |
| [responses.json](responses.json) | 2,000 | 6,000 | 1,500 + 500 | 1,000 | 0.01875 | 0 |
| [messages.json](messages.json) | 2,000 | 6,000 | 1,500 + 500 | 1,000 | 0.01875 | 0 |

Each example has 11,000 tokens. In the chat example, 8,000 cached tokens are part of the 10,000 input tokens. The 400 reasoning tokens already count toward the 1,000 output tokens. The estimate is `(2000 × 2 + 8000 × 0.5 + 1000 × 6) / 1000000 = 0.014`.

三个样例各有 11,000 个 token。聊天样例的 10,000 个输入里已有 8,000 个缓存命中，1,000 个输出里已有 400 个推理 token。另两个样例的输入字段含义不同。Responses 从 10,000 中扣除读取和写入才得到普通输入，Messages 直接给出 2,000 个普通输入。

In the responses example, subtract reads and writes from 10,000 to get ordinary input. The messages example already gives 2,000 ordinary input tokens. Both use the same rate calculation.

```text
(2000 × 2 + 6000 × 0.5 + 1500 × 2.5 + 500 × 4 + 1000 × 6) / 1000000 = 0.01875
```

**Missing prices / 缺少费率**

```sh
node cli.cjs examples/chat.json --json
```

Exit 1. In `groups[0].estimate`, `missing` lists `regular`, `read` and `output`. The estimate has `total: null`. A known subtotal of `"0"` means no costs could be priced here. Supply the missing rates to calculate the amount.

退出码为 1。该组缺少普通输入、缓存读取和输出费率，`total` 为 null。此处 `known` 为 `"0"`，表示尚无可计价的金额。补齐费率后才能判断费用。

**Reading a partial result / 识别部分结果**

```sh
node cli.cjs examples/review.jsonl --rates examples/rates.json --json
```

[review.jsonl](review.jsonl) exits 1 with two accepted and two rejected records. Only line 1 can be priced. Both the group and the report have `complete: false`. Its `estimate.total` of `"0.002848"` covers line 1 alone.

退出码为 1。两条记录通过解析，两条被拒绝。组和报告的 `complete` 都为 false，`0.002848` 美元仅对应第 1 行。

| Line / 行 | Result / 结果 | What to check / 核对方法 |
| ---: | --- | --- |
| 1 | Eligible / 可计价 | 1,024 regular + 1,024 reads + 48 output / 普通输入、缓存读取、输出 |
| 2 | `duplicateId` | The ID repeats line 1. Check for duplicate imports. / 与第 1 行重复，核对是否导入两次。 |
| 3 | `missingRead` | Verify the missing cache read count. / 核实缺失的缓存读取数。 |
| 4 | `cacheOverflow` | 12 cached tokens exceed 10 input tokens. / 12 个缓存命中超过 10 个输入。 |

`--assume-no-writes` cannot fill in missing reads. For an example of exit 2, deliberately pass a usage record as the rate table. The CLI reports invalid rates on stderr and produces no receipt.

`--assume-no-writes` 无法补齐读取数。下面故意把用量文件当作费率表。程序向标准错误输出费率表错误，退出码为 2，不生成小票。

```sh
node cli.cjs examples/chat.json --rates examples/chat.json
```

[Report a problem with synthetic data / 用虚构记录反馈问题](../CONTRIBUTING.md)
