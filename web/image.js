/* A new canvas is drawn from the same public values as the receipt.
   Never capture the input area, the file picker or the page. */
globalThis.ReceiptImage = {
  paint(data, twiceLabel) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const ink = '#17261e', paper = '#faf7ec', accent = '#d6fb79', alert = '#963314'
    const colors = {regular:'#273c30', read:'#608b49', writeShort:'#b58113',
      writeLong:'#a36c53', writeUnknown:'#675876', output:'#df552f'}
    const ui = '"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif'
    const code = 'Consolas,"Liberation Mono",monospace'
    const left = 78, right = 822, width = right-left
    const font = (size, mono, bold) => (bold ? '700 ' : '500 ') + size + 'px ' + (mono ? code : ui)
    const notes = []
    ctx.font = font(24,false,true)
    for (const note of data.notes) {
      let current = ''
      for (const part of note.match(/[a-zA-Z0-9.,()]+|./gu) || []) {
        if (ctx.measureText(current + part).width > width - 20) {
          notes.push(current)
          current = ''
        }
        current += part
      }
      if (current.trim()) notes.push(current.trim())
    }
    let y = 80
    function row(label,size,{end=false, mono=false, bold=false, x, limit=width, color=ink}={}) {
      ctx.font = font(size,mono,bold)
      ctx.fillStyle = color
      ctx.textAlign = end ? 'right' : 'left'
      ctx.fillText(label,x ?? (end ? right : left),y,limit)
    }
    function dash() {
      ctx.fillStyle = '#869286'
      for (let x=left; x<right-8; x+=18) ctx.fillRect(x,y,10,2)
    }
    const lineSpace = data.rows.length * 49 + (data.thought ? 42 : 0) + (data.twice ? 58 : 0) +
      (data.money ? 78 : 0) + (notes.length ? 26 + notes.length * 34 : 0)
    canvas.width = 900
    canvas.height = 570 + lineSpace
    ctx.fillStyle = ink
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle = paper
    ctx.beginPath()
    ctx.moveTo(30,26)
    ctx.lineTo(870,26)
    const edge = canvas.height - 43
    ctx.lineTo(870,edge)
    for (let x=870; x>30; x-=24) {
      ctx.lineTo(x-12,edge+12)
      ctx.lineTo(x-24,edge)
    }
    ctx.closePath()
    ctx.fill()
    row('Token Receipt',39,{bold:true})
    row(data.format,26,{bold:true,mono:true,end:true})
    y+=24
    dash()
    y+=44
    row(data.stamp + ' · ' + data.meta,23,{bold:true,color:'#48584d'})
    y+=112
    row(data.count,110,{mono:true,bold:true,limit:490})
    ctx.fillStyle = accent
    const badge = data.unit
    ctx.font = font(25,false,true)
    const badgeWidth = Math.min(234,Math.ceil(ctx.measureText(badge).width)+40)
    ctx.fillRect(right-badgeWidth,y-55,badgeWidth,56)
    y-=18
    row(badge,25,{x:right-badgeWidth+20,limit:badgeWidth-40,bold:true})
    y+=18
    y+=48
    row(data.formula,29,{mono:true})
    y+=28
    let at = left
    const nonzero = data.rows.filter(r=>r.share)
    for (const r of nonzero) {
      const length = 4+(width-7*nonzero.length+3)*r.share
      ctx.fillStyle = colors[r.key]
      ctx.fillRect(at,y,length,21)
      at+=length+3
    }
    y+=34
    for (const r of data.rows) {
      y+=49
      ctx.fillStyle = colors[r.key]
      ctx.fillRect(left,y-22,21,21)
      row(r.label,29,{x:left+40,limit:363})
      row(r.tokens,34,{mono:true,end:true,bold:true,limit:325})
    }
    if (data.thought) {
      y+=42
      row(data.thought,23,{x:left+40,color:'#48584d',limit:width-40})
    }
    if (data.twice) {
      y+=58
      row(twiceLabel,27,{color:alert,bold:true,limit:340})
      row(data.twice,36,{color:alert,mono:true,end:true,bold:true,limit:370})
      ctx.fillRect(right-Math.min(370,ctx.measureText(data.twice).width),y-14,
        Math.min(370,ctx.measureText(data.twice).width),3)
    }
    y+=29
    dash()
    if (data.money) {
      y+=62
      row(data.title,29,{bold:true,limit:265})
      row(data.money,43,{mono:true,bold:true,end:true,limit:455})
      y+=16
    }
    if (notes.length) {
      y+=26
      for (const note of notes) {
        y+=34
        row(note,24,{color:alert,bold:true})
      }
    }
    y+=32
    ctx.fillStyle = ink
    for (let i=0; i<10; i++) {
      let x = 330 + 24*i
      for (const [offset,l] of [[0,4],[6,1],[10,3],[16,5]]) ctx.fillRect(x+offset,y,l,24)
    }
    y+=58
    ctx.textAlign = 'center'
    ctx.font = font(21,true,true)
    ctx.fillText('technology1521 / token-receipt',450,y,400)
    return canvas
  }
}
