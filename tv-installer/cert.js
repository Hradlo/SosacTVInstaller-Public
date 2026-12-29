const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const forge = require('node-forge')
const Zip = require('jszip')
const {Signature, SamsungCertificateCreator} = require('tizen')

const digest = data => crypto.createHash('sha256').update(data).digest('hex')
const loginURL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y&redirect_uri=http://localhost:4794/signin/callback'

function login(open) {
  return new Promise((resolve,reject) => {
    const server = http.createServer(async (req,res) => {
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Content-Type','text/plain; charset=utf-8')
      try {
        assert(req.headers.host === 'localhost:4794' && req.url === '/signin/callback')
        assert(req.method === 'POST' && req.headers.origin === 'https://account.samsung.com')
        let body = ''
        for await (const chunk of req) {
          body += chunk
          assert(body.length < 65536)
        }
        const {access_token,userId,inputEmailID} = JSON.parse(new URLSearchParams(body).get('code'))
        assert(access_token && userId && inputEmailID?.includes('@'))
        res.end('Přihlášení dokončeno. Vraťte se do instalátoru Sosáče.')
        finish(null, {access_token,userId,email:inputEmailID})
      } catch {
        res.writeHead(400).end('Přihlášení se nepodařilo. Zkuste to znovu.')
      }
    })
    const timer = setTimeout(()=>finish(Error('timeout')), 300000)
    function finish(error, session) {
      clearTimeout(timer)
      server.close()
      if (error) reject(error)
      else resolve(session)
    }
    server.on('error',finish)
    server.listen(4794,'127.0.0.1',()=>open(loginURL).catch(finish))
  })
}

async function request(session, csr, kind, version=3) {
  const body = new FormData()
  body.set('access_token',session.access_token)
  body.set('user_id',session.userId)
  body.set('platform','VD')
  if (kind === 'distributor') {
    body.set('privilege_level','Public')
    body.set('developer_type','Individual')
  }
  body.set('csr',new Blob([csr],{type:'application/octet-stream'}),kind+'.csr')
  const response = await fetch(`https://svdca.samsungqbe.com/apis/v${version}/${kind}s`, {
    method:'POST', body, redirect:'error', signal:AbortSignal.timeout(40000)
  })
  assert(response.ok)
  return response.text()
}

function identity(key, pem, file) {
  const ca = fs.readFileSync(path.join(__dirname,file),'utf8')
  const certificate = new crypto.X509Certificate(pem)
  assert(certificate.verify(new crypto.X509Certificate(ca).publicKey))
  assert(certificate.checkPrivateKey(crypto.createPrivateKey(key)))
  return {key,pem,ca}
}

function valid(id) {
  const cert = new crypto.X509Certificate(id.pem)
  return Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now()
}

async function issue(session, duid, author) {
  const creator = new SamsungCertificateCreator()
  if (!author) {
    const a = creator._generateAuthorCert({name:'SosacTV'})
    author = identity(a.privateKey, await request(session,a.csr,'author'),'vd_tizen_dev_author_ca.cer')
  }
  const d = creator._generateDistributorCert({email:session.email},[duid])
  const xml = await request(session,d.csr,'distributor',1)
  assert(xml.trimStart().startsWith('<') && !xml.includes('PRIVATE KEY'))
  const distributor = identity(d.privateKey, await request(session,d.csr,'distributor'),'vd_tizen_dev_public2.crt')
  assert(new crypto.X509Certificate(distributor.pem).subjectAltName?.includes('deviceid='+duid))
  assert(valid(author) && valid(distributor))
  return {author,distributor,xml}
}

function signingKey({key,pem,ca}) {
  const {pki} = forge
  const safeBags = [pem,ca].map(value=>({type:pki.oids.certBag,cert:pki.certificateFromPem(value)}))
  safeBags.push({type:pki.oids.pkcs8ShroudedKeyBag,key:pki.privateKeyFromPem(key)})
  return {safeContents:[{safeBags}]}
}

async function sign(widget, profile) {
  const files = [...widget.files]
  await new Signature('AuthorSignature',files).sign(signingKey(profile.author))
  await new Signature('DistributorSignature',files).sign(signingKey(profile.distributor))
  const wgt = new Zip()
  for (const {uri,data} of files) wgt.file(decodeURIComponent(uri),data,{createFolders:false})
  return wgt.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
}
module.exports = {sign, issue, login, valid, digest}
