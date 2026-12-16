# Contributing to Token Receipt · 参与贡献

Use a [synthetic example](examples/README.md) to reproduce the problem before opening a GitHub issue. English and Chinese reports are welcome.

请先用[虚构样例](examples/README.md)复现，再到仓库的 Issues 反馈。可用中文或英文。

- Give the example name, command or browser steps, and Node.js or browser version. / 写明样例名、命令或网页操作，以及 Node.js 或浏览器版本。
- Include the expected and observed counts or amount. For an incomplete receipt, add the line number, code and exit status. / 写明预期与实际的计数或金额。小票不完整时，附上行号、提示代码和退出码。

For example, line 3 of [review.jsonl](examples/review.jsonl) has `missingRead`. With the [sample rates](examples/rates.json), only line 1 can be priced. The expected exit status is 1. If your result differs, describe that difference.

例如，[复核样例](examples/review.jsonl)第 3 行缺少缓存读取数，标记为 `missingRead`。使用[示例费率](examples/rates.json)时只有第 1 行可计价，预期退出码为 1。若结果不同，说明差异即可。

Keep real prompts, replies, keys, IDs, model names and file paths private. Receipts can reveal usage volumes and negotiated rates. Share invented counts and prices only.

请勿公开真实提示词、回复、密钥、标识符、模型名或文件路径。小票也可能透露用量和协议价格，请只分享虚构的数字和费率。

For a fix, add a small regression case, explain what changed and run the tests from the project root.

提交修复时，请加入一个最小回归用例，说明修复前后的表现，并在项目根目录运行测试。

```sh
node --test test/*.test.cjs
```
