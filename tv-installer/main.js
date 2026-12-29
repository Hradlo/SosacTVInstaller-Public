const {app, BrowserWindow, ipcMain, safeStorage, shell, dialog} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const {discover,ips} = require('./discovery')
const {widget,limit} = require('./widget')
const {promisify} = require('node:util')
const {setTimeout:delay} = require('node:timers/promises')
const execFile = promisify(require('node:child_process').execFile)
const {local,connect} = require('./tv')
const {sign,issue,login,valid,digest} = require('./cert')
let selected, chosen, busy = false

function openLogin(url) {
  return process.platform === 'darwin' ? execFile('/usr/bin/open',['-a','Safari',url]) : shell.openExternal(url)
}

async function action(event, command, ip) {
  if (busy) return
  busy = true
  let tv, message
  function stage(text,error) {
    message = error
    event.sender.send('progress',text)
  }
  try {
    if (command === 'choose') {
      const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{
        title:'Vyberte aplikaci pro Tizen TV',buttonLabel:'Vybrat',properties:['openFile'],
        filters:[{name:'Tizen TV',extensions:['zip','wgt']}]
      })
      if (result.canceled) return {cancelled:true}
      const filename = result.filePaths[0]
      chosen = null
      stage('Kontroluji obsah balíčku…','Vyberte platný ZIP nebo WGT pro Tizen TV s config.xml v kořeni (max. 32 MB).')
      if (!/\.(zip|wgt)$/i.test(filename) || fs.statSync(filename).size>limit) throw Error()
      const bytes = await fs.promises.readFile(filename)
      const verified = digest(bytes)==='2f815e1b9b641c460c3f6799a39987fca0ed93a14084a36d27ea77ed9fec5b06'
      chosen = await widget(bytes)
      return {label:`${chosen.name} · ${chosen.id}`,version:chosen.version,filename:path.basename(filename),verified}
    }
    if (command === 'find' || command === 'check') {
      selected = null
      const lastTV = path.join(app.getPath('userData'),'last-tv.json')
      let previous
      if (command === 'find') {
        stage('Hledám Samsung TV v místní síti…','Zkontrolujte připojení počítače a povolte instalátoru přístup k místní síti.')
        let devices
        try { devices = await discover() } catch { devices = null }
        if (devices?.length) {
          if (devices.length !== 1) return {devices}
          ip = devices[0]
        } else {
          try { previous = JSON.parse(fs.readFileSync(lastTV,'utf8')) } catch {}
          if (!local(previous?.ip)) {
            if (!devices) throw Error()
            return {devices}
          }
          ip = previous.ip
        }
      }
      if (!local(ip)) return {error:'Zadejte místní IP adresu televize, například 192.168.1.25.'}
      const label = previous ? 'Zkouším poslední ověřenou TV' : command==='find' ? 'TV nalezena, ověřuji připojení' : 'Připojuji se k TV'
      const failure = `${command==='find' && !previous ? 'TV nalezena, ale připojení selhalo' : 'Připojení k TV selhalo'} (${ip}). V Developer Mode ověřte Host PC IP: ${ips().join(' / ')}. Poté TV restartujte.`
      stage(`${label} (${ip})…`,failure)
      try { tv = await connect(ip) } catch {
        stage(`TV ${ip} zatím neodpověděla. Opakuji připojení…`,failure)
        await delay(800)
        try { tv = await connect(ip) } catch { return {error:failure,ip} }
      }
      if (previous && digest(tv.duid)!==previous.hash) return {error:'Na poslední adrese je jiná TV. Ověřte její IP ručně.'}
      const file = path.join(app.getPath('userData'),digest(tv.duid)+'.profile')
      try { fs.writeFileSync(lastTV,JSON.stringify({ip,hash:digest(tv.duid)}),{mode:0o600}) } catch {}
      selected = {ip,duid:tv.duid,file}
      return {ip,device:`${ip}  ·  DUID …${tv.duid.slice(-6)}`,known:fs.existsSync(file)}
    }
    if (command !== 'install' || !selected || selected.ip !== ip) return {error:'Nejdřív ověřte televizi.'}
    if (!chosen) return {error:'Vyberte aplikaci.'}
    const {duid,file} = selected
    selected = null
    stage('Kontroluji uložený podpis…','Profil nelze otevřít. Zkontrolujte přístup ke Klíčence nebo účtu Windows.')
    if (!safeStorage.isEncryptionAvailable()) throw Error()
    let profile = fs.existsSync(file) ? JSON.parse(safeStorage.decryptString(fs.readFileSync(file))) : null
    if (profile && !valid(profile.author)) return {error:'Certifikát autora vypršel. Před aktualizací je nutné obnovit původní podpis.'}
    if (!profile || !valid(profile.distributor)) {
      stage('Přihlaste se v prohlížeči k Samsungu…','Přihlášení se nezdařilo. Zavřete ostatní správce certifikátů a zkuste to znovu.')
      const session = await login(openLogin)
      stage('Žádám Samsung o certifikát pro tuto TV…','Samsung nevydal platný certifikát. Ověřte připojení a registraci účtu Samsung Developers.')
      profile = await issue(session,duid,profile?.author)
      stage('Ukládám podpis…','Profil se nepodařilo bezpečně uložit. Instalace se zastavila.')
      const tmp = file+'.tmp'
      fs.writeFileSync(tmp,safeStorage.encryptString(JSON.stringify(profile)),{mode:0o600})
      fs.renameSync(tmp,file)
    }
    stage('Podepisuji vybranou aplikaci…','Balíček nelze podepsat.')
    const wgt = await sign(chosen,profile)
    stage('Znovu ověřuji televizi…','TV není dostupná nebo se její DUID změnilo. Zkontrolujte IP adresu.')
    tv = await connect(ip)
    if (tv.duid !== duid) throw Error()
    stage('Nahrávám aplikaci do TV…','TV nepotvrdila instalaci. Zkontrolujte Aplikace na TV a původní podpis. Nic neodinstalovávejte.')
    await tv.install(profile.xml,wgt,chosen.id)
    return {done:true}
  } catch { return {error:message || 'Operaci nelze dokončit.'} }
  finally { tv?.close(); busy = false }
}

if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(()=>{
  const win = new BrowserWindow({width:700,height:790,minWidth:530,minHeight:630,autoHideMenuBar:true,backgroundColor:'#0f121a',
    webPreferences:{preload:path.join(__dirname,'preload.js'),sandbox:true,contextIsolation:true}})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  ipcMain.handle('ips',ips)
  ipcMain.handle('version',()=>app.getVersion())
  ipcMain.handle('logo',()=>fs.readFileSync(app.isPackaged ? path.join(process.resourcesPath,'icon.png') : path.join(__dirname,'../src/icon.png')).toString('base64'))
  ipcMain.handle('action',action)
  win.loadFile('index.html')
})
app.on('window-all-closed',()=>app.quit())
