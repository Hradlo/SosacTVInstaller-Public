const net = require('node:net')
const assert = require('node:assert/strict')
const {validId} = require('./widget')

function local(ip) {
  return net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
}

// SDB uses the original ADB framing, with Tizen-specific service names.
function packet(command, a, b, body = Buffer.alloc(0)) {
  const h = Buffer.alloc(24)
  h.write(command)
  h.writeUInt32LE(a, 4)
  h.writeUInt32LE(b, 8)
  h.writeUInt32LE(body.length, 12)
  h.writeUInt32LE(body.reduce((sum, byte) => sum + byte, 0) >>> 0, 16)
  h.writeUInt32LE(~h.readUInt32LE() >>> 0, 20)
  return Buffer.concat([h, body])
}

function record(type, value, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32LE(value, 4)
  return Buffer.concat([header, data])
}

async function connect(ip) {
  assert(local(ip))
  const socket = net.createConnection(26101, ip)
  socket.setTimeout(8000, () => socket.destroy(new Error('timeout')))
  const chunks = socket[Symbol.asyncIterator]()
  let pending = Buffer.alloc(0), serial = 0
  async function take(size) {
    while (pending.length < size) {
      const {done, value} = await chunks.next()
      assert(!done)
      pending = Buffer.concat([pending, value])
    }
    const data = pending.subarray(0, size)
    pending = pending.subarray(size)
    return data
  }
  async function read() {
    const h = await take(24)
    const size = h.readUInt32LE(12)
    assert(size <= 65536 && (~h.readUInt32LE() >>> 0) === h.readUInt32LE(20))
    const data = await take(size)
    assert(data.reduce((s,n) => s+n,0) === h.readUInt32LE(16))
    return {type:h.toString('ascii',0,4), id:h.readUInt32LE(4), target:h.readUInt32LE(8), data}
  }
  const send = (...args) => socket.write(packet(...args))
  async function service(name, writes = []) {
    const id = ++serial
    send('OPEN', id, 0, Buffer.from(name+'\0'))
    let response = Buffer.alloc(0), remote
    let next = 0
    for (let count=0; count<writes.length+10000; count++) {
      const msg = await read()
      assert(msg.target === id)
      remote ??= msg.id
      // Tizen 5.5 sends CLSE with a zero sender ID even after a successful read.
      assert(msg.id === remote || (msg.type === 'CLSE' && msg.id === 0))
      if (msg.type === 'CLSE') {
        send('CLSE', id, remote)
        return response
      }
      if (msg.type === 'OKAY') {
        if (next < writes.length) send('WRTE', id, remote, writes[next++])
      } else {
        assert(msg.type === 'WRTE')
        response = Buffer.concat([response, msg.data])
        assert(response.length <= 65536)
        send('OKAY', id, remote)
        if (name === 'sync:' && response.length >= 8) {
          assert(response.toString('ascii',0,4) === 'OKAY' && next===writes.length)
          send('WRTE', id, remote, record('QUIT',0))
        }
      }
    }
    throw Error('SDB')
  }
  async function push(file, bytes) {
    const path = Buffer.from(`/home/owner/share/tmp/sdk_tools/${file},33188`)
    const writes = [record('SEND',path.length,path)]
    for (let i=0; i<bytes.length; i+=1400) {
      const part = bytes.subarray(i,i+1400)
      writes.push(record('DATA', part.length, part))
    }
    writes.push(record('DONE', Math.floor(Date.now()/1000)))
    const result = await service('sync:', writes)
    assert(result.length === 8 && result.toString('ascii',0,4) === 'OKAY')
  }
  const close = () => socket.destroy()
  try {
    send('CNXN',0x01000000,4096,Buffer.from('host::\0'))
    const hello = await read()
    assert(hello.type === 'CNXN')
    const duid = (await service('shell:0 getduid')).toString().trim()
    assert(/^(?:\d\.\d#)?[A-Za-z0-9]{10,64}$/.test(duid))
    socket.setTimeout(60000)
    return {duid, close, async install(profile, wgt, id) {
      assert(validId(id))
      await push('device-profile.xml', Buffer.from(profile))
      await push(`${id}.wgt`, wgt)
      const result = (await service(`shell:0 vd_appinstall ${id} /home/owner/share/tmp/sdk_tools/${id}.wgt`)).toString()
      assert(/install completed|installation (?:was )?successful|install.*\[ok\]/i.test(result) && !/failed|failure/i.test(result))
    }}
  } catch (e) { close(); throw e }
}
module.exports = {connect, local, packet}
