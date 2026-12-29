const udp = require('node:dgram')
const os = require('node:os')
const {local} = require('./tv')

const ips = () => Object.values(os.networkInterfaces()).flat().map(i=>i.address).filter(local)
const targets = ['urn:schemas-upnp-org:device:MediaRenderer:1','urn:samsung.com:service:MultiScreenService:1',
  'urn:samsung.com:device:ScreenMirroring:1','urn:dial-multiscreen-org:service:dial:1']

function isTV(data) {
  const text = data.toString('latin1')
  const service = /^st:[ \t]*([^\r\n]+)/im.exec(text)?.[1].trim().toLowerCase()
  return /^HTTP\/1\.[01] 200\b/i.test(text) && targets.some(t=>t.toLowerCase()===service) &&
    /^(?:server|st|usn):.*samsung/im.test(text)
}

function search(address, found) {
  return new Promise((resolve,reject)=>{
    const socket = udp.createSocket('udp4')
    const timer = setTimeout(finish,4800)
    let done = false, retry
    function finish(error) {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(retry)
      try { socket.close() } catch {}
      if (error) reject(error)
      else resolve()
    }
    socket.on('error',finish)
    socket.on('message',(data,peer)=>{
      if (local(peer.address) && isTV(data)) found.add(peer.address)
    })
    function send() {
      try {
        for (const target of targets) {
          const query = `M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${target}\r\n\r\n`
          socket.send(query,1900,'239.255.255.250')
        }
      } catch (error) { finish(error) }
    }
    socket.bind(0,address,()=>{
      try {
        socket.setMulticastInterface(address)
        socket.setMulticastTTL(1)
        retry = setTimeout(send,2000)
        send()
      } catch (error) { finish(error) }
    })
  })
}

async function discover() {
  const found = new Set()
  const results = await Promise.allSettled(ips().map(ip=>search(ip,found)))
  if (!found.size && !results.some(r=>r.status==='fulfilled')) throw Error('network')
  return [...found].sort()
}
module.exports = {ips, discover, isTV}
