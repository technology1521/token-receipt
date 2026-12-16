'use strict'
// Optional UI test. Use an installed Chromium browser with Playwright.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {spawnSync} = require('node:child_process')
const {chromium} = require('playwright')
const root = path.resolve(__dirname,'..')
const channel = process.env.BROWSER_CHANNEL
const entry = pathToFileURL(path.join(root,'docs/index.html')).href
const sample = file => readFileSync(path.join(root,'examples',file),'utf8')
const formats = ['chat','responses','messages','review']
let saved = 0

async function run() {
  const browser = await chromium.launch({channel,headless:true})
  const failures = []
  try {
    const ctx = await browser.newContext({locale:'en-US',offline:true})
    const page = await ctx.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror',error=>failures.push(error.message))
    page.on('request',request=>{
      if (!request.url().startsWith('file:')) failures.push('unexpected network request')
    })
    await page.addInitScript(() => {
      Object.defineProperty(navigator,'clipboard',{value:undefined})
      window.drawn = []
      const fill = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (text,...args) {
        window.drawn.push(String(text))
        return fill.call(this,text,...args)
      }
    })
    const text = selector=>page.locator(selector).innerText()
    const fill = (selector,value)=>page.locator(selector).fill(value)
    const click = selector=>page.locator(selector).click()
    const file = (data,filename='synthetic-private.json')=>page.setInputFiles('#file',{
      name:filename,mimeType:'application/json',buffer:Buffer.from(data)
    })
    async function download(kind) {
      const [d] = await Promise.all([page.waitForEvent('download'),click('#'+kind)]).catch(async error=>{
        console.error('download',saved+1,kind,await text('#issue'),failures)
        throw error
      })
      assert.match(d.suggestedFilename(),/^token-receipt(?:-(chat|responses|messages))?\.(json|png)$/)
      const data = readFileSync(await d.path())
      await d.delete()
      assert.equal(data.includes('synthetic-private'),false)
      saved++
      if (kind === 'json') return JSON.parse(data.toString())
      assert.equal(data.toString('hex',0,8),'89504e470d0a1a0a')
      assert.equal(data.readUInt32BE(16),900)
      const labels = await page.evaluate(()=>window.drawn.splice(0))
      assert.equal(labels.join('|').includes('synthetic-private'),false)
      return labels
    }
    async function fits(width,position) {
      const overflow = await page.evaluate(()=>[document.documentElement,...document.querySelectorAll(
        '#ticket,.pair,.numbers,.tabline,fieldset,table,header'
      )].filter(n=>n.clientWidth && n.scrollWidth > n.clientWidth+1).map(n=>n.className||n.tagName))
      assert.deepEqual(overflow,[],width+' '+position+' '+overflow)
    }
    for (const [width,lang] of [[1366,'en'],[375,'zh'],[320,'en'],[900,'zh']]) {
      await page.setViewportSize({width,height:820})
      await page.goto(entry+'?lang='+lang)
      assert.equal(await page.locator('html').getAttribute('lang'),lang==='zh'?'zh-CN':'en')
      for (const format of formats) {
        await click('[data-example='+format+']')
        const json = await download('json')
        const name = 'examples/'+format+(format==='review'?'.jsonl':'.json')
        const cli = spawnSync(process.execPath,['cli.cjs',name,'--rates','examples/rates.json','--json'],
          {cwd:root,encoding:'utf8'})
        assert.equal(cli.status,format==='review'?1:0)
        assert.deepEqual(json,JSON.parse(cli.stdout))
        const labels = await download('image')
        if (format==='review') {
          assert.equal(json.rejected,2)
          assert.equal(json.groups[0].priceable,1)
          assert.equal(await page.locator('.money').count(),0)
          assert.equal(labels.some(l=>l.includes('0.002848')),false)
        } else {
          assert.equal(await text('#slip .big'),'11,000')
          assert.equal(await text('#slip del'),format==='messages'?'19,000':'19,400')
          assert.equal(await text('.money'),format==='chat'?'$0.014':'$0.01875')
          assert.ok(labels.includes(await text('.money')))
          await click('.itemized summary')
        }
        await fits(width,format)
      }
    }
    await page.goto(entry+'?lang=zh&sample=messages')
    assert.match(await text('#slip'),/未报告推理/)
    await click('#lang')
    assert.match(await text('#slip'),/unavailable/)
    const privateData = Object.assign(JSON.parse(sample('chat.json')),{
      id:'synthetic-private-id',model:'synthetic-private-model',content:'synthetic-private-content'
    })
    const mixed = [privateData, JSON.parse(sample('messages.json')), JSON.parse(sample('responses.json'))]
    await file(JSON.stringify(mixed))
    await page.locator('#groups button').first().waitFor()
    assert.equal(await page.locator('#groups button').count(),3)
    assert.equal(await page.locator('.money').count(),0)
    assert.equal(await page.inputValue('#chat-regular'),'')
    assert.match(await text('.status'),/YOUR DATA/)
    assert.equal((await download('json')).complete,false)
    await click('#settings summary')
    await click('#reset')
    assert.match(await text('.status'),/Fictional/)
    for (const [i,fmt] of formats.slice(0,3).entries()) {
      await page.locator('#groups button').nth(i).click()
      assert.equal((await text('#slipType')).toLowerCase(),fmt)
      assert.equal(await page.locator('#'+fmt+'-regular').isVisible(),true)
      assert.equal(await text('.money'),i===0?'$0.014':'$0.01875')
      await download('image')
    }
    await click('#blank')
    await fill('#raw',JSON.stringify({prompt_tokens:1,prompt_tokens_details:{cached_tokens:0},completion_tokens:0}))
    await page.press('#raw','Control+Enter')
    assert.equal(await page.locator('.money').count(),0)
    await fill('#chat-regular','0')
    assert.equal(await text('.money'),'$0')
    await fill('#chat-regular','0.00000001')
    assert.equal(await text('.money'),'$0.00000000000001')
    await fill('#chat-regular','0.000000001')
    assert.equal(await page.isDisabled('#image'),true)
    assert.equal(await page.isDisabled('#json'),true)
    await fill('#chat-regular','1')
    await file(JSON.stringify({object:'response',usage:{input_tokens:10,output_tokens:1,input_tokens_details:{cached_tokens:2}}}))
    await page.locator('#assume').waitFor()
    await click('#reset')
    assert.equal(await page.locator('.money').count(),0)
    await click('#assume')
    const assumed = await download('json')
    assert.equal(assumed.complete,true)
    assert.equal(assumed.groups[0].assumed.length,1)
    assert.match(await text('#slip'),/Assumed/)
    assert.match((await download('image')).join(' '),/Assumed/)
    const dropped = await page.evaluateHandle(value=>{
      const dt = new DataTransfer()
      dt.items.add(new File([value],'synthetic-private-drop.jsonl',{type:'application/json'}))
      return dt
    },sample('review.jsonl'))
    await page.dispatchEvent('#drop','drop',{dataTransfer:dropped})
    await page.locator('#diagnostics').waitFor()
    assert.equal(await page.isChecked('#assume'),false)
    assert.equal((await download('json')).rejected,2)
    assert.equal(await page.inputValue('#chat-read'),'')
    await click('#clear')
    await file(Buffer.from([255,254,255]))
    await page.waitForSelector('#issue')
    assert.equal(await page.isDisabled('#image'),true)
    await file(Buffer.alloc(2097153,32))
    assert.match(await text('#issue'),/2 MiB/)
    await click('#clear')
    await fill('#raw','{')
    await click('#run')
    assert.equal(await page.locator('#diagnostics').getAttribute('open'),'')
    assert.equal((await download('json')).errors[0].code,'invalidJSON')
    await click('[data-example=chat]')
    await fill('#raw',JSON.stringify(privateData))
    assert.ok(await page.isDisabled('#json'))
    await click('#run')
    assert.equal(await page.inputValue('#chat-read'),'')
    await page.setViewportSize({width:320,height:640})
    await click('#run')
    assert.ok((await page.locator('#ticket').boundingBox()).y < 140)
    await click('#clear')
    assert.equal(await page.inputValue('#raw'),'')
    assert.equal(await page.isDisabled('#json'),true)
    assert.equal(await page.evaluate(()=>localStorage.length + sessionStorage.length),0)
    assert.deepEqual(failures,[])
    console.log(channel||'chromium', browser.version(),'16 sample runs,',saved,'downloads, mixed formats, imports, rates, assumptions and edits verified offline')
  } finally {
    await browser.close()
  }
}
run().catch(e=>{console.error(e); process.exitCode=1})
