(function () {
  'use strict'
  const el = id => document.getElementById(id)
  const raw = el('raw')
  const samples = JSON.parse(el('examples').textContent)
  const formats = {chat:'Chat', responses:'Responses', messages:'Messages'}
  const lifetimes = {chat:[], responses:['30m','12h'], messages:['5m','1h']}
  const types = ['regular','read','writeShort','writeLong','writeUnknown','output']
  const selector = new URLSearchParams(location.search)
  const language = selector.get('lang') || navigator.language
  let lang = /^zh/i.test(language) ? 'zh' : 'en'
  let source = '', current = '', result = null, fault = '', reading = false, revision = 0
  const samplePrices = new Set()
  const fields = new Map()
  const pretty = number => BigInt(number).toLocaleString('en-US')
  const t = (key, param) => ReceiptText[lang][key].replace('{0}', param ?? '')
  const plural = (key,n) => t(lang === 'en' && n === 1 ? key+'One' : key,pretty(n))
  const join = () => lang === 'zh' ? '、' : ', '
  const btns = [...document.querySelectorAll('[data-example]')]
  function node(tag, cls, label) {
    const elem = document.createElement(tag)
    if (cls) elem.className = cls
    if (label !== undefined) elem.textContent = label
    return elem
  }
  function button(label, action, cls) {
    const item = node('button', cls, label)
    item.type = 'button'
    item.addEventListener('click', action)
    return item
  }
  function category(format, key) {
    const index = ['writeShort','writeLong'].indexOf(key)
    return t(key) + (index < 0 ? '' : ' · ' + lifetimes[format][index])
  }
  function setupRates() {
    for (const [format, rates] of Object.entries(samples.rates)) {
      const block = node('fieldset')
      const box = node('div','fields')
      block.append(node('legend','',formats[format]), box)
      for (const key of Object.keys(rates)) {
        const label = node('label')
        const caption = node('span')
        const input = node('input')
        const id = format + '-' + key
        input.type = 'text'
        input.id = id
        input.autocomplete = 'off'
        input.inputMode = 'decimal'
        input.placeholder = '—'
        input.spellcheck = false
        input.setAttribute('aria-describedby', 'issue')
        fields.set(id, {input, caption, block, format, key})
        label.append(caption,input)
        box.append(label)
        input.addEventListener('input', () => {
          samplePrices.delete(id)
          fault = ''
          if (result || raw.value.trim()) calculate(false)
          else render()
        })
      }
      el('rateFields').append(block)
    }
  }
  function setRates(useSample) {
    samplePrices.clear()
    for (const [id,{input,format,key}] of fields) {
      input.value = useSample ? samples.rates[format][key] : ''
      if (useSample) samplePrices.add(id)
      input.removeAttribute('aria-invalid')
    }
  }
  function getRates() {
    const rates = {}
    let invalid = false
    for (const {input,format,key} of fields.values()) {
      const value = input.value.trim()
      const bad = value.length > 36 || (value !== '' && !/^\d+(\.\d{1,8})?$/.test(value))
      input.setAttribute('aria-invalid',String(bad))
      if (bad) invalid = true
      if (value) (rates[format] ??= {})[key] = value
    }
    return invalid ? null : rates
  }
  function rateKind(format) {
    let entered = false
    for (const [id,field] of fields) {
      if (format && field.format !== format) continue
      if (samplePrices.has(id)) return 'fictional'
      if (field.input.value.trim()) entered = true
    }
    return entered ? 'custom' : 'noRates'
  }
  function translate() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = 'Token Receipt · ' + t('title')
    el('lang').textContent = lang === 'zh' ? 'EN' : '中文'
    el('lang').setAttribute('lang',lang === 'zh' ? 'en' : 'zh-CN')
    for (const item of document.querySelectorAll('[data-t]')) item.textContent = t(item.dataset.t)
    el('methodText').replaceChildren(...ReceiptText[lang].methods.map(text => node('p','',text)))
    raw.placeholder = t('placeholder')
    el('samples').setAttribute('aria-label', t('demos'))
    el('groups').setAttribute('aria-label', t('groups'))
    el('groups').setAttribute('role','group')
    for (const {caption,format,key} of fields.values()) caption.textContent = category(format,key)
    render()
  }
  function invalidate() {
    revision++
    reading = false
    source = ''
    current = ''
    result = null
    fault = ''
    el('assume').checked = false
    el('diagnostics').open = false
    // A paste or drop must never inherit a fictional price.
    if (samplePrices.size) setRates(false)
  }
  function selectSample(name, reveal) {
    invalidate()
    source = name
    raw.value = name === 'review' ? samples.review : JSON.stringify(samples[name], null, 2)
    raw.scrollTop = 0
    setRates(true)
    calculate(reveal)
  }
  function calculate(reveal) {
    if (reading) return
    const rates = getRates()
    fault = rates ? '' : 'badRate'
    result = rates ? ReceiptReport.build(raw.value,rates,{assumeNoWrites:el('assume').checked}) : null
    if (result && !result.groups.some(g => g.format === current)) current = result.groups[0]?.format || ''
    render()
    if (!rates) {
      el('settings').open = true
      if (reveal) el('rateFields').querySelector('[aria-invalid=true]')?.focus()
    } else if (reveal && !result.groups.length) {
      el('diagnostics').open = true
      el('problemCount').focus()
    } else if (reveal && matchMedia('(max-width: 880px)').matches) {
      document.querySelector('.preview').scrollIntoView({block:'start'})
      el('ticket').focus({preventScroll:true})
    }
  }
  function showDetails(id) {
    const area = el(id)
    area.open = true
    area.scrollIntoView({block:'start'})
    area.querySelector('summary').focus({preventScroll:true})
  }
  function diagnostics() {
    const items = []
    if (result) {
      for (const {line,code} of result.errors) items.push([line, t('rejectedTag') + ' · ' + t(code)])
      for (const group of result.groups) {
        for (const {line,flags} of group.review) items.push([line, formats[group.format] + ' · ' + flags.map(f=>t(f)).join(' ')])
        for (const {line} of group.assumed) items.push([line, formats[group.format] + ' · ' + t('assumptionTag')])
      }
    }
    el('diagnostics').hidden = !items.length
    el('problemCount').textContent = plural('problems',items.length)
    const out = el('problems')
    out.replaceChildren()
    for (const [line,why] of items.sort((a,b)=>a[0]-b[0]).slice(0,50)) {
      out.append(node('p','',t('line',pretty(line)) + ' · ' + why))
    }
    if (items.length > 50) out.append(node('p','',t('more',pretty(items.length-50))))
    el('diagnostics').open ||= !!items.length && !result.groups.length
  }
  function model(group) {
    const {format,usage:{counts:c},estimate} = group
    const flags = group.review.flatMap(item=>item.flags)
    const missing = flags.includes('missingRead') || flags.includes('missingWrite')
    const lower = missing && format === 'messages'
    const needs = estimate.missing.map(key=>category(format,key))
    const example = rateKind(format) === 'fictional'
    const rows = types.filter(key=>c[key] !== '0' || key === 'output' || key === 'regular').map(key => ({
      key, label:key === 'regular' && missing && !lower ? t('residual') : category(format,key),
      tokens:pretty(c[key]), share:c.total === '0' ? 0 : Number(c[key])/Number(c.total)
    }))
    let thought = pretty(c.reasoning) + ' ' + t('reason')
    if (!group.reasoningReported) thought = t('unreported')
    else if (group.reasoningReported !== group.records) thought += ' · ' + t('partialReason',pretty(group.reasoningReported))
    const notes = []
    if (!result.complete && result.groups.length > 1) notes.push(t('partial'))
    if (result.rejected) notes.push(t('rejected',pretty(result.rejected)))
    if (missing) notes.push(t(lower ? 'lowerNote' : 'residualNote'))
    if (group.review.length) notes.push(plural('review',group.review.length))
    if (group.assumed.length) notes.push(plural('assumed',group.assumed.length))
    if (needs.length) notes.push(t('missing',needs.join(join())))
    return {
      format:formats[format], stamp:t(source ? 'sample' : 'localData'),
      meta:t('records',pretty(group.records)) + ' · ' + t(rateKind(format)),
      count:pretty(c.total), unit:t(lower ? 'lower' : 'counted'),
      formula:pretty(c.input) + ' ' + t('formula',pretty(c.output)), rows,
      thought,
      twice:c.duplicateExtra === '0' || missing ? '' : pretty(c.duplicateTotal),
      title:t(example ? 'estimateSample' : 'estimate'),
      money:group.complete ? '$' + estimate.total : '', notes
    }
  }
  function costs(group, rows) {
    const panel = node('details','itemized')
    const table = node('table')
    const head = node('tr')
    for (const key of ['tier','perMillion','cost']) head.append(node('th','',t(key)))
    table.append(head)
    for (const {key,label} of rows) {
      const line = node('tr')
      line.append(node('th','',label),node('td','',group.estimate.rates[key] ?? '—'),
        node('td','',group.estimate.costs[key] ?? '—'))
      table.append(line)
    }
    panel.append(node('summary','',t('itemize')),table)
    return panel
  }
  function receipt(group) {
    const slip = el('slip')
    const data = model(group)
    el('slipType').textContent = data.format
    const numbers = node('div','numbers')
    numbers.append(node('strong','big' + (data.count.length > 9 ? ' long' : ''),data.count),node('span','',data.unit))
    slip.append(node('p','status',data.stamp + ' · ' + data.meta),numbers,node('div','formula',data.formula))
    const stack = node('div','stack')
    stack.setAttribute('aria-hidden','true')
    slip.append(stack)
    for (const row of data.rows) {
      if (row.share) {
        const block = node('i',row.key)
        block.style.flex = String(row.share)
        stack.append(block)
      }
      const line = node('div','pair')
      const label = node('span')
      label.append(node('i','square ' + row.key),row.label)
      line.append(label,node('b','',row.tokens))
      slip.append(line)
    }
    if (data.thought) slip.append(node('p','thought',data.thought))
    if (data.twice) {
      const avoid = node('p','avoid')
      avoid.append(t('counter'),node('del','',data.twice))
      slip.append(avoid)
    }
    const last = node('div','entry')
    if (data.money) {
      const item = node('div','pair')
      item.append(node('span','',data.title),node('b','money',data.money))
      last.append(item,costs(group,data.rows))
    }
    for (const note of data.notes) last.append(node('p','alert',note))
    if (group.estimate.missing.length) last.append(button(t('edit'),()=>showDetails('settings'),'jump'))
    if (group.review.length || result.rejected) last.append(button(t('recordsIssue'),()=>showDetails('diagnostics'),'jump'))
    slip.append(last,node('div','bar'),node('div','by','technology1521'))
    el('live').textContent = [data.format,data.count,data.unit,data.money,...data.notes].join(' ')
  }
  function render() {
    for (const b of btns) b.setAttribute('aria-pressed',String(source === b.dataset.example))
    el('source').textContent = t(reading ? 'reading' : source ? 'sample' : raw.value ? 'localData' : 'draft')
    el('rateStatus').textContent = t(fault === 'badRate' ? 'invalidRates' : rateKind(current))
    el('issue').hidden = !fault
    el('issue').textContent = fault ? t(fault) : ''
    const groups = result?.groups || []
    for (const {block,format} of fields.values()) block.hidden = !!groups.length && format !== current
    el('assumeLine').hidden = !el('assume').checked && !groups.some(g=>g.assumed.length ||
      g.review.some(record=>record.flags.length === 1 && record.flags[0] === 'missingWrite'))
    el('run').disabled = reading
    el('json').disabled = !result
    el('image').disabled = !groups.length
    el('scope').textContent = result ? t('private') : ''
    diagnostics()
    const rail = el('groups')
    rail.hidden = groups.length < 2
    rail.replaceChildren()
    for (const {format} of groups) {
      const b = button(formats[format],()=>{
        current = format
        render()
        rail.querySelector('[aria-pressed=true]').focus({preventScroll:true})
      })
      b.setAttribute('aria-pressed',String(current === format))
      rail.append(b)
    }
    el('slip').replaceChildren()
    el('slipType').textContent = ''
    el('slipType').hidden = !groups.length
    if (groups.length) receipt(groups.find(g=>g.format === current))
    else {
      const message = t(fault || (reading ? 'reading' : result ? 'noGroup' : raw.value ? 'pending' : 'ready'))
      el('slip').append(node('p','empty',message),node('div','bar'))
      el('live').textContent = message
    }
  }
  async function importFile(list) {
    const file = list[0]
    if (!file || list.length !== 1 || file.size > 2097152) {
      revision++
      reading = false
      fault = list.length === 1 && file?.size > 2097152 ? 'tooLarge' : 'fileError'
      result = null
      render()
      return
    }
    const id = ++revision
    reading = true
    fault = ''
    result = null
    render()
    try {
      const buffer = await file.arrayBuffer()
      if (id !== revision) return
      const value = new TextDecoder('utf-8',{fatal:true}).decode(buffer)
      invalidate()
      setRates(false)
      raw.value = value
      raw.scrollTop = 0
      calculate(true)
    } catch {
      if (id !== revision) return
      reading = false
      fault = 'fileError'
      render()
    }
  }
  function download(blob, name) {
    const a = node('a')
    const url = typeof blob === 'string' ? blob : URL.createObjectURL(blob)
    a.download = name
    a.href = url
    document.body.append(a)
    a.click()
    a.remove()
    if (typeof blob !== 'string') setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  function exportImage() {
    const group = result?.groups.find(g=>g.format === current)
    if (!group) return
    const d = model(group)
    const name = 'token-receipt-' + current + '.png'
    try {
      const png = ReceiptImage.paint(d, t('counter'))
      // Keep the browser's download action in the click handler.
      const url = png.toDataURL('image/png')
      if (!url.startsWith('data:image/png;base64,')) throw Error('png')
      download(url,name)
    } catch {
      fault = 'imageError'
      render()
    }
  }
  el('image').onclick = exportImage
  el('json').onclick = () => {
    if (result) download(new Blob([JSON.stringify(result,null,2)+'\n'],{type:'application/json'}),'token-receipt.json')
  }
  el('lang').onclick = () => { lang = lang === 'en' ? 'zh' : 'en'; translate() }
  el('choose').onclick = () => el('file').click()
  el('file').onchange = e => {
    if (e.target.files.length) importFile(e.target.files)
    e.target.value = ''
  }
  el('clear').onclick = () => {
    invalidate()
    setRates(false)
    raw.value = ''
    render()
    raw.focus()
  }
  el('run').onclick = () => calculate(true)
  el('assume').onchange = () => calculate(false)
  for (const id of ['blank','reset']) el(id).onclick = () => {
    setRates(id === 'reset')
    if (raw.value.trim()) calculate(false)
    else { fault = ''; render() }
  }
  for (const b of btns) b.onclick = () => selectSample(b.dataset.example,true)
  raw.addEventListener('input', e => {
    invalidate()
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') setRates(false)
    render()
  })
  raw.addEventListener('keydown',e=>{
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      calculate(true)
    }
  })
  const drop = el('drop')
  for (const name of ['dragover','dragleave','drop']) drop.addEventListener(name,e=>{
    if (!Array.from(e.dataTransfer.types).includes('Files')) return
    e.preventDefault()
    drop.classList.toggle('drag',name === 'dragover')
    if (name === 'drop') importFile(e.dataTransfer.files)
  })
  setupRates()
  el('ticket').tabIndex = -1
  translate()
  const example = selector.get('sample')
  selectSample(btns.some(b=>b.dataset.example === example) ? example : 'chat',false)
})()
