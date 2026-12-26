const { app, BrowserWindow, dialog } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const DESKTOP_ORIGIN = 'http://127.0.0.1:41737'
const WEB_DEV_URL = 'http://127.0.0.1:5173'
const contentRoot = path.join(__dirname, '..', 'dist')
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

let desktopServer
let mainWindow

function startDesktopServer() {
  return new Promise((resolve, reject) => {
    desktopServer = http.createServer((request, response) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405).end()
        return
      }

      let pathname
      try {
        pathname = decodeURIComponent(new URL(request.url, DESKTOP_ORIGIN).pathname)
      } catch {
        response.writeHead(400).end()
        return
      }

      const requestedFile = path.resolve(contentRoot, `.${pathname}`)
      const isInsideDist = requestedFile === contentRoot || requestedFile.startsWith(`${contentRoot}${path.sep}`)
      if (!isInsideDist) {
        response.writeHead(403).end()
        return
      }

      const filePath = path.extname(requestedFile) ? requestedFile : path.join(contentRoot, 'index.html')
      fs.readFile(filePath, (error, content) => {
        if (error) {
          response.writeHead(404).end('Not found')
          return
        }
        response.writeHead(200, {
          'Cache-Control': filePath.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
          'Content-Type': mimeTypes[path.extname(filePath)] ?? 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
        })
        response.end(request.method === 'HEAD' ? undefined : content)
      })
    })

    desktopServer.once('error', reject)
    desktopServer.listen(41737, '127.0.0.1', () => {
      desktopServer.removeListener('error', reject)
      resolve(DESKTOP_ORIGIN)
    })
  })
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 860,
    minHeight: 640,
    backgroundColor: '#F3F9FD',
    title: '2026: Our Year in Motion',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, destination) => {
    const allowedOrigin = app.isPackaged ? DESKTOP_ORIGIN : WEB_DEV_URL
    if (new URL(destination).origin !== allowedOrigin) event.preventDefault()
  })

  const startUrl = app.isPackaged ? await startDesktopServer() : WEB_DEV_URL
  await mainWindow.loadURL(`${startUrl}/?desktop=1`)
  mainWindow.on('closed', () => { mainWindow = null })
}

app.whenReady().then(async () => {
  try {
    await createMainWindow()
  } catch (error) {
    dialog.showErrorBox('Could not start 2026: Our Year in Motion', error.message)
    app.quit()
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  desktopServer?.close()
})
