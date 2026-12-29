const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const fs = require('node:fs')
const forge = require('node-forge')
const Zip = require('jszip')
const {sign,login} = require('./cert')
const {connect,packet,local} = require('./tv')
const {widget} = require('./widget')
const {isTV,discover} = require('./discovery')

function testWidget() {
  const zip = new Zip()
  zip.file('config.xml',`<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" version="1.0.9">
    <tizen:application id="Example123.Test" package="Example123"/>
    <tizen:profile name="tv"/><content src="index.html"/><name>Test</name>
  </widget>`)
  zip.file('index.html','<!doctype html><title>Test</title>')
  return zip
}

test('Samsung discovery filters unrelated responses',()=>{
  const response = server=>Buffer.from(`HTTP/1.1 200 OK\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\nSERVER: ${server}\r\n\r\n`)
  assert(isTV(response('Samsung TV')))
  assert(!isTV(response('Other')))
  assert(isTV(Buffer.from('HTTP/1.1 200 OK\r\nst: urn:samsung.com:device:screenmirroring:1\r\n')))
  assert(isTV(Buffer.from('HTTP/1.1 200 OK\r\nST: urn:dial-multiscreen-org:service:dial:1\r\nSERVER: Samsung-Linux\r\n')))
  assert(!isTV(Buffer.from('HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\nSERVER: Samsung\r\n')))
})

test('discovery recovers from missed first replies, deduplicates and ignores public addresses',async t=>{
  const {EventEmitter}=require('node:events')
  const socket = new EventEmitter()
  let rounds = 0
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(require('node:os'),'networkInterfaces',()=>({wifi:[{address:'192.168.1.25'}]}))
  t.mock.method(require('node:dgram'),'createSocket',()=>Object.assign(socket,{
    bind(port,ip,ready){ready()},setMulticastInterface(){},setMulticastTTL(){},close(){},
    send(query){
      if (query.includes('MediaRenderer')) rounds++
      if (rounds===2) for(const address of ['192.168.1.42','192.0.2.1']) {
        socket.emit('message',Buffer.from('HTTP/1.1 200 OK\r\nST: urn:samsung.com:device:ScreenMirroring:1\r\n'),{address})
      }
    }
  }))
  const result = discover()
  t.mock.timers.tick(5000)
  assert.deepEqual(await result,['192.168.1.42'])
  assert.equal(rounds,2)
})

test('custom WGT: read package ID, remove signatures and reject invalid IDs',async()=>{
  const zip = testWidget()
  const xml = await zip.file('config.xml').async('string')
  zip.file('signature1.xml','old').file('author-signature.xml','old')
  const build = id=>zip.file('config.xml',xml.replaceAll('Example123',id)).generateAsync({type:'nodebuffer'}).then(widget)
  const app = await build('Example123')
  assert.equal(app.id,'Example123')
  assert(!app.files.some(f=>f.uri.includes('signature')))
  await assert.rejects(build('invalid id'))
  await assert.rejects(widget(Buffer.from('invalid')))
})

test('only local IPv4 addresses',()=>{
  assert(local('192.168.1.42'))
  for (const ip of ['example.com','127.0.0.1','172.32.0.1','192.168.1.500','8.8.8.8']) assert(!local(ip))
})

test('loopback login with simulated Samsung POST',async()=>{
  const result = await login(async url=>{
    assert.equal(new URL(url).hostname,'account.samsung.com')
    const body = new URLSearchParams({code:JSON.stringify({userId:'test',inputEmailID:'a@example.org',access_token:'dummy'})})
    for (const [origin,code] of [['https://example.org',400],['https://account.samsung.com',200]]) {
      const response = await fetch('http://localhost:4794/signin/callback',{method:'POST',headers:{origin},body})
      assert.equal(response.status,code)
    }
  })
  assert.equal(result.userId,'test')
})

test('sign a widget with temporary test identities',async()=>{
  const bytes = await testWidget().generateAsync({type:'nodebuffer'})
  const {pki} = forge
  const keys = pki.rsa.generateKeyPair(2048)
  const cert = pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.setSubject([{name:'commonName',value:'Example'}])
  cert.setIssuer(cert.subject.attributes)
  cert.sign(keys.privateKey,forge.md.sha256.create())
  const id = {key:pki.privateKeyToPem(keys.privateKey),pem:pki.certificateToPem(cert)}
  const wgt = await sign(await widget(bytes),{
    author:{...id,ca:fs.readFileSync('vd_tizen_dev_author_ca.cer','utf8')},
    distributor:{...id,ca:fs.readFileSync('vd_tizen_dev_public2.crt','utf8')}
  })
  const zip = await Zip.loadAsync(wgt)
  assert.match(await zip.file('author-signature.xml').async('string'),/URI="config.xml"/)
  assert.match(await zip.file('signature1.xml').async('string'),/URI="author-signature.xml"/)
  assert.match(await zip.file('config.xml').async('string'),/version="1.0.9"/)
})

test('simulated TV: DUID, two transfers and install',async t=>{
  const files = []
  const server = net.createServer(socket=>{
    let data = Buffer.alloc(0)
    socket.on('data',chunk=>{
      data = Buffer.concat([data,chunk])
      while (data.length>=24 && data.length>=24+data.readUInt32LE(12)) {
        const type = data.toString('ascii',0,4), id = data.readUInt32LE(4)
        const body = data.subarray(24,24+data.readUInt32LE(12))
        data = data.subarray(24+body.length)
        const reply = (cmd,bytes)=>socket.write(packet(cmd,77,id,bytes))
        if (type==='CNXN') reply('CNXN',Buffer.from('device::\0'))
        if (type==='OPEN') {
          reply('OKAY')
          if (body.toString().startsWith('shell:')) {
            reply('WRTE',Buffer.from(body.includes('getduid')?'1.0#abcd123456':'install completed'))
            socket.write(packet('CLSE',0,id))
          }
        }
        if (type==='WRTE') {
          reply('OKAY')
          const op = body.toString('ascii',0,4)
          if (op==='SEND') files.push({path:body.subarray(8).toString(),size:0})
          if (op==='DATA') files.at(-1).size += body.length-8
          if (op==='DONE') reply('WRTE',Buffer.from('OKAY\0\0\0\0'))
          if (op==='QUIT') socket.write(packet('CLSE',0,id))
        }
      }
    })
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const dial = net.createConnection
  t.mock.method(net,'createConnection',()=>dial(server.address().port,'127.0.0.1'))
  const tv = await connect('192.168.1.25')
  t.after(tv.close)
  assert.equal(tv.duid,'1.0#abcd123456')
  await tv.install('<xml/>',Buffer.alloc(5000),'Example123')
  assert.match(files[0].path,/device-profile.xml/)
  assert.match(files[1].path,/Example123.wgt/)
  assert.equal(files[1].size,5000)
})
