const $ = id=>document.getElementById(id)
const hint = $('file').textContent
const firstInstall = $('info').textContent
let target, chosen
installer.version().then(version=>$('version').textContent=`Verze instalátoru ${version}`)
installer.logo().then(data=>$('logo').src='data:image/png;base64,'+data)
async function showComputerIPs() {
  const ips = await installer.ips()
  $('ips').textContent = ips.join(' / ') || 'Připojte počítač k místní síti a zopakujte hledání.'
}
showComputerIPs()
function statusText(text,error=false) {
  $('status').className = error ? 'error' : ''
  $('status').textContent = text
}
installer.progress(statusText)
function manual(show) {
  $('fallback').hidden = !show
  $('manual').setAttribute('aria-expanded',String(show))
  if (show) $('ip').focus()
}
function resetTV() {
  target = null
  $('device').textContent = ''
  $('info').textContent = firstInstall
  $('info').className = ''
  $('install').disabled = true
  statusText('')
}
function list(devices) {
  $('devices').replaceChildren()
  for (const ip of devices) {
    const b = document.createElement('button')
    b.textContent = `Samsung · ${ip}`
    b.onclick = ()=>run('check',ip)
    $('devices').append(b)
  }
}
async function run(command,ip) {
  const picking = command==='choose'
  if (!picking && command!=='install') resetTV()
  if (command==='find') {
    list([])
    manual(false)
    $('ip').value = ''
    showComputerIPs()
  }
  document.querySelectorAll('button,input').forEach(el=>el.disabled=true)
  try {
    const result = await installer.action(command,ip)
    if (result.cancelled) return
    if (command==='install') {
      resetTV()
      return statusText(result.done?'Hotovo. Aplikaci najdete na TV v nabídce Aplikace.':result.error,!result.done)
    }
    if (picking) {
      chosen = result.label
      $('tvVersion').textContent = chosen ? `Verze aplikace pro TV: ${result.version}` : ''
      $('file').textContent = chosen ? `${result.filename} · ${chosen}` : hint
      $('file').classList.toggle('selected',!!chosen)
      $('trust').textContent = !chosen ? '' : result.verified ? 'Ověřené vydání Sosáče.' :
        'Původ souboru není ověřen. Podepište jen důvěryhodnou aplikaci. Případné staré podpisy budou v kopii nahrazeny.'
      return statusText(result.error || '',!!result.error)
    }
    if (result.error) {
      if (result.ip) $('ip').value = result.ip
      manual(true)
      return statusText(result.error,true)
    }
    if (result.devices) {
      list(result.devices)
      if (!result.devices.length) manual(true)
      return statusText(result.devices.length?'Vyberte televizi ze seznamu.':'TV se neohlásila. Zkontrolujte, že jsou obě zařízení ve stejné síti, a povolte instalátoru přístup k místní síti. Můžete také zadat IP ručně.',!result.devices.length)
    }
    target = result.ip
    $('ip').value = target
    manual(false)
    $('device').textContent = `Ověřeno · ${result.device}`
    $('info').className = result.known ? 'known' : 'warning'
    $('info').textContent = result.known ?
      'Pro tuto TV je v počítači uložený podpis. Instalátor ho zkontroluje a použije. Při obnově certifikátu se může znovu otevřít přihlášení k Samsungu.' :
      `Pro tuto TV zde není uložený podpis. Pokud aktualizujete, vraťte se k původnímu počítači a profilu. ${firstInstall}`
    statusText('')
  } catch {
    resetTV()
    statusText('Operaci nelze dokončit. Zkuste to znovu.',true)
  } finally {
    document.querySelectorAll('button,input').forEach(el=>el.disabled=false)
    $('install').disabled = !(target && chosen)
  }
}
$('manual').onclick = ()=>manual($('fallback').hidden)
$('ip').oninput = resetTV
document.querySelector('form').onsubmit = e=>{e.preventDefault();run('check',$('ip').value.trim())}
for (const command of ['find','choose']) $(command).onclick = ()=>run(command)
$('install').onclick = ()=>run('install',target)
