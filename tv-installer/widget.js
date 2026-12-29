const Zip = require('jszip')
const assert = require('node:assert/strict')
const {DOMParser} = require('@xmldom/xmldom')

const limit = 32*1024*1024
const validId = id=>/^[a-zA-Z0-9]{10}$/.test(id)

async function widget(bytes) {
  assert(bytes.length <= limit)
  const zip = await Zip.loadAsync(bytes)
  const entries = Object.values(zip.files).filter(f=>!f.dir)
  assert(entries.length<=3000)
  const files = []
  let total = 0
  for (const entry of entries) {
    const name = entry.name
    assert(name === entry.unsafeOriginalName && !/[\\:\x00-\x1f]/.test(name))
    assert(!name.split('/').some(s=>!s || s==='.' || s==='..'))
    if (/^(author-signature|signature\d+)\.xml$/i.test(name)) continue
    const chunks = []
    await new Promise((resolve,reject)=>{
      const stream = entry.internalStream('nodebuffer')
      stream.on('data',chunk=>{
        total += chunk.length
        if (total > 64*1024*1024) {
          stream.pause()
          return reject(Error('size'))
        }
        chunks.push(chunk)
      }).on('end',resolve).on('error',reject).resume()
    })
    files.push({uri:name.split('/').map(encodeURIComponent).join('/'),data:Buffer.concat(chunks)})
  }
  const config = files.find(f=>f.uri==='config.xml')?.data
  assert(config && config.length<=256*1024)
  const xml = config.toString()
  assert(!/<!DOCTYPE|<!ENTITY/i.test(xml))
  const doc = new DOMParser({errorHandler:()=>{throw Error('XML')}}).parseFromString(xml,'application/xml')
  const root = doc.documentElement
  assert(root.localName==='widget' && root.namespaceURI==='http://www.w3.org/ns/widgets')
  const elements = tag=>Array.from(root.childNodes).filter(n=>n.localName===tag)
  const apps = elements('application')
  assert(apps.length===1 && apps[0].namespaceURI==='http://tizen.org/ns/widgets')
  const id = apps[0].getAttribute('package')
  assert(validId(id) && apps[0].getAttribute('id').startsWith(id+'.'))
  assert(elements('profile').some(n=>/^tv(-samsung)?$/.test(n.getAttribute('name'))))
  const src = elements('content')[0]?.getAttribute('src') || 'index.html'
  assert(zip.file(src) && !/^(?:author-signature|signature\d+)\.xml$/i.test(src))
  const version = root.getAttribute('version')
  assert(/^\d+\.\d+(\.\d+)?$/.test(version))
  const name = elements('name')[0]?.textContent.trim().slice(0,80) || id
  return {files,id,name,version}
}
module.exports = {widget,limit,validId}
