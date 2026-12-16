/* All returned strings come from fixed codes, numeric fields or this module. */
(function (root) {
  'use strict'
  const common = typeof module === 'object' && module.exports
  const {parse} = common ? require('./usage.js') : root.ReceiptUsage
  const {quote} = common ? require('./pricing.js') : root.ReceiptPricing
  const formats = Object.freeze(['chat', 'responses', 'messages'])
  function invalid(code) {
    throw Object.assign(new TypeError(code), {code, field:null})
  }
  function optionsMap(data) {
    return data !== null && typeof data === 'object' && !Array.isArray(data) &&
      [Object.prototype,null].includes(Object.getPrototypeOf(data))
  }
  function build(text, rates={}, options={}) {
    if (!optionsMap(options) || Object.keys(options).some(k=>k!=='assumeNoWrites') ||
        (Object.hasOwn(options,'assumeNoWrites') && typeof options.assumeNoWrites !== 'boolean')) invalid('INVALID_OPTIONS')
    if (!optionsMap(rates) || Object.keys(rates).some(k=>!formats.includes(k))) invalid('INVALID_RATES')
    for (const spec of Object.values(rates)) {
      if (!optionsMap(spec)) invalid('INVALID_RATES')
      // A typo in a rate table must be reported even if that format is absent.
      for (const v of Object.values(spec)) if (typeof v === 'string' && v.length > 36) invalid('INVALID_RATE')
      quote([], spec)
    }
    const {rows, errors} = parse(text)
    const groups=[]
    for (const format of formats) {
      const items=rows.filter(row=>row.format===format)
      if (!items.length) continue
      const table=Object.hasOwn(rates,format) ? rates[format] : {}
      const eligible=[], review=[], assumed=[]
      for (const row of items) {
        const {line,flags}=row
        if (!flags.length) {
          eligible.push(row)
          continue
        }
        // Never infer a missing read or assign a cache lifetime. The switch
        // only applies to an absent write count with no recorded writes.
        const noWrites=options.assumeNoWrites===true && flags.length===1 &&
          flags[0]==='missingWrite' && !row.writeShort && !row.writeLong && !row.writeUnknown
        if (noWrites) {
          eligible.push(row)
          assumed.push({line,flags})
        } else {
          review.push({line,flags})
        }
      }
      const estimate=quote(eligible,table)
      const reasoningReported = items.filter(row=>row.reasoning !== null).length
      groups.push({format,records:items.length,priceable:eligible.length,review,assumed,reasoningReported,
        usage:quote(items),estimate,complete:!review.length && estimate.total!==null})
    }
    return {version:1,records:rows.length,rejected:errors.length,errors,groups,
      complete:Boolean(groups.length) && !errors.length && groups.every(g=>g.complete)}
  }
  const api=Object.freeze({build})
  if (common) module.exports=api
  else root.ReceiptReport=api
})(globalThis)
