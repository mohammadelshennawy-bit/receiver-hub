// ما تراه الواجهة من البرنامج: رقم الإصدار، وخبر جاهزية التحديث، وطلب تثبيته. لا شيء غير ذلك.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('receiverHub', {
  version: ipcRenderer.sendSync('app-version'),
  onUpdate: (cb) => {
    ipcRenderer.on('update-ready', (_e, version) => cb(version));
    void ipcRenderer.invoke('update-state').then((version) => { if (version) cb(version); });
  },
  install: () => ipcRenderer.send('update-install'),
});
