# Token Receipt · 用量小票

**[在线试算](https://technology1521.github.io/token-receipt/?lang=zh)** · [English](README.md) · [下载离线单文件](https://github.com/technology1521/token-receipt/releases/latest/download/token-receipt.html) · [命令行样例](examples/README.md)

把保存下来的模型用量记录变成一张小票。看清缓存命中和推理各算在哪里，按自己的单价估算文本费用。浏览器和命令行都能用，无需密钥或运行时依赖包。

[![这份 Chat 合成记录的总数是 11,000，重复累加才得到 19,400。](docs/preview-zh.png)](https://technology1521.github.io/token-receipt/?lang=zh)

## 11,000 怎么会算成 19,400？

[Chat 样例](examples/chat.json)有 10,000 个输入 token，其中 8,000 个命中缓存。1,000 个输出 token 里，有 400 个用于推理。输入加输出得到 **11,000**。如果表格又加上缓存和推理两项，就会多算 8,400。划掉的数字演示的是统计错误，无法据此推断服务商的实际扣款。

| 分项 | 用量 | 虚构单价（美元 / 百万） | 金额（美元） |
| --- | ---: | ---: | ---: |
| 普通输入 | 2,000 | 2 | 0.004 |
| 缓存读取 | 8,000 | 0.5 | 0.004 |
| 输出 | 1,000 | 6 | 0.006 |
| **合计** | **11,000** | | **0.014** |

再分别打开 [Responses](https://technology1521.github.io/token-receipt/?lang=zh&sample=responses) 和 [Messages](https://technology1521.github.io/token-receipt/?lang=zh&sample=messages)。同样是 10,000 个输入 token，一份记录的输入字段写 10,000，另一份只写 2,000。关键在于是否包含缓存。

| 保存的格式 | 输入总量 | 已报告的写入如何拆分 |
| --- | --- | --- |
| [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `prompt_tokens` 已含缓存 | 只提供正的写入总数时，时长未知 |
| [Responses](https://developers.openai.com/api/docs/guides/prompt-caching) | `input_tokens` 已含缓存 | 支持写入明细时分 30 分钟与 12 小时 |
| [Messages](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) | `input_tokens` 加缓存读取量与写入量 | 5 分钟与 1 小时 |

## 七条记录，为什么只能给五条估价？

[换一组 15,000 个 token 的记录试试](https://technology1521.github.io/zh/notes/token-math/)。先切换缓存时长，再把缺失的写入数假设为零。按练习中的虚构费率，五条记录小计 0.155 美元，六条记录小计 0.183 美元。剩下一条缺写入时长。

[下载离线练习包](https://technology1521.github.io/data/token-math/token-math.zip) · [SHA-256](https://technology1521.github.io/data/token-math/SHA256SUMS.txt)。解压后在包内运行 `python compare.py` 独立复算。装有 Node.js 22 或以上版本时，用 `python compare.py --cli` 和随包提供的命令行工具核对。

## 用自己的记录试算

1. 打开[网页](https://technology1521.github.io/token-receipt/?lang=zh)或[离线 HTML](https://github.com/technology1521/token-receipt/releases/latest/download/token-receipt.html)。只保留用量相关字段，去掉对话正文和凭据。
2. 拖入一个 UTF-8 文件或粘贴最终响应、usage 对象、数组或 JSONL。编辑后按“生成小票”或 Ctrl / Cmd + Enter。上限为 2 MiB 和 5,000 条。格式有歧义时保留响应类型。流式记录请先提取最终响应。
3. 每种格式只放同一文本模型、同一套餐的数据。导入文件会清空样例单价。分档填写每百万 token 的完整美元单价，未知留空，免费填 0。展开“查看分项费用”核对算法。
4. PNG 保存当前格式，JSON 包含全部分组及行号诊断。两者均去掉原文、文件名、ID 和模型名。用量、费用和折扣价本身也可能敏感，分享前请核对。页面在当前标签页计算，不调用 API，不保存历史。

[![浏览器中的中文用量编辑器和计算小票](docs/example-zh.png)](https://technology1521.github.io/token-receipt/?lang=zh)

## 用命令行检查一批记录

在源码目录用 Node.js 22 或更新版本运行。

```sh
node cli.cjs examples/chat.json --rates examples/rates.json
node cli.cjs examples/review.jsonl --rates examples/rates.json --json
```

第二条命令会有意返回 1。[在网页打开相同的四行数据](https://technology1521.github.io/token-receipt/?lang=zh&sample=review)。第 2 行 ID 重复，第 3 行缺少缓存读取量，第 4 行缓存命中超过输入量。只有第 1 行能估价。

- 退出码 **0** 表示估算完整或显示帮助，**1** 表示结果不完整，**2** 表示参数、费率表或读写出错。省略输入路径可读标准输入。
- [报告第 1 版](report.js)中的 `usage.counts` 统计该格式下所有可读记录，`estimate` 只对可计价记录求和。读取总额前，请检查整批和各组的 `complete`，再查看 `errors`、`review`、`assumed`。数组使用从 1 开始的序号，JSONL 保留原始行号。
- 同一 ID 只计首条有效记录。没有 ID 的记录逐条计算。缺少推理明细不影响输出总价。字段 `reasoningReported` 表示报告了推理明细的记录数。
- 读取量缺失、写入时长不明或写入量不完整时暂停该条估价。Chat 省略可选写入量时按零处理。其他格式只有在你确认未写入、记录仅缺写入量且无已知写入时，才可用 `--assume-no-writes`。Messages 缺缓存量时只能算出输入下限。

费率表使用十进制字符串，最多 8 位小数、总长 36 个字符。程序按整数精确累加，最小金额为 0.00000000000001 美元。工具费、音频、服务等级、折扣及税费需要对照实际套餐另算。

## 构建和参与

```sh
node build.cjs
node build.cjs --check
node --test test/*.test.cjs
```

网页和命令行共用[解析](usage.js)、[计价](pricing.js)和[报告](report.js)模块。可选的[网页测试](test/browser.cjs)使用 Playwright 和 Chromium。也可设置环境变量 `BROWSER_CHANNEL` 为 `chrome` 或 `msedge`，用本机浏览器运行 `node test/browser.cjs`。

[用虚构样例反馈差异](CONTRIBUTING.md) · [MIT 许可](LICENSE) · [更多离线工具](https://technology1521.github.io/zh/)
