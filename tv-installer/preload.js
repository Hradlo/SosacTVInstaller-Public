const {contextBridge,ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('installer',{
  logo:()=>ipcRenderer.invoke('logo'),
  version:()=>ipcRenderer.invoke('version'),
  ips:()=>ipcRenderer.invoke('ips'),
  action:(cmd,ip)=>ipcRenderer.invoke('action',cmd,ip),
  progress:fn=>ipcRenderer.on('progress',(_,text)=>fn(text))
})
