'use strict'
const {readFileSync,writeFileSync,mkdirSync} = require('node:fs')
const {join} = require('node:path')
const read=name=>readFileSync(join(__dirname,name),'utf8').replace(/\r\n?/g,'\n').trimEnd()
const samples=Object.fromEntries(['chat','responses','messages','rates'].map(name=>[name,JSON.parse(read('examples/'+name+'.json'))]))
samples.review=read('examples/review.jsonl')
const inputs={STYLE:'web/style.css',USAGE:'usage.js',PRICING:'pricing.js',REPORT:'report.js',TEXT:'web/text.js',IMAGE:'web/image.js',UI:'web/ui.js'}
const html=read('web/page.html').replace(/\/\*([A-Z]+)\*\//g,(_,part)=>{
  if(part==='SAMPLES')return JSON.stringify(samples).replace(/</g,'\\u003c')
  const value=read(inputs[part])
  if(/<\/(?:script|style)\s*>/i.test(value))throw Error('Unexpected closing tag')
  return '\n'+value+'\n'
})+'\n'
const file='docs/index.html'
if(process.argv.includes('--check')){
  if(readFileSync(join(__dirname,file),'utf8')!==html)throw Error('Rebuild with node build.cjs')
}else{
  mkdirSync(join(__dirname,'docs'),{recursive:true})
  writeFileSync(join(__dirname,file),html)
}
console.log(file,Buffer.byteLength(html),'bytes')
