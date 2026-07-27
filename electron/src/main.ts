import { app, BrowserWindow, nativeImage } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import path from 'path'
import fs from 'fs'

let backendProcess: ChildProcess | null = null

const isDev = !app.isPackaged

function getBackendConfig() {
  return {
    cwd: isDev
      ? path.join(__dirname, '..', '..', '..', 'backend')
      : path.join(process.resourcesPath, 'backend'),
    script: isDev
      ? path.join(__dirname, '..', '..', '..', 'backend', 'src', 'index.ts')
      : path.join(process.resourcesPath, 'backend', 'dist', 'index.js'),
  }
}

function waitForHealth(): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = 30000
    const start = Date.now()
    const poll = setInterval(() => {
      if (Date.now() - start > timeout) {
        clearInterval(poll)
        reject(new Error('Backend health check timeout'))
        return
      }
      fetch('http://localhost:3001/api/health')
        .then(r => r.ok && (clearInterval(poll), resolve()))
        .catch(() => {})
    }, 500)
  })
}

function spawnBackend(): Promise<void> {
  return new Promise((resolve, reject) => {
    const config = getBackendConfig()
    const envPath = path.join(config.cwd, '.env')

    if (!fs.existsSync(envPath)) {
      fs.writeFileSync(envPath, [
        '# Trillian configuration',
        '# Get your API key at https://openrouter.ai/',
        'OPENROUTER_API_KEY=',
      ].join('\n') + '\n')
    }

    const runtime = 'node'
    const args = [config.script]

    backendProcess = spawn(runtime, args, {
      cwd: config.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    backendProcess.stdout?.on('data', (d: Buffer) => console.log(`[backend] ${d.toString().trim()}`))
    backendProcess.stderr?.on('data', (d: Buffer) => console.error(`[backend] ${d.toString().trim()}`))
    backendProcess.on('error', reject)

    waitForHealth().then(resolve).catch(reject)
  })
}

function getIconPath() {
  return isDev
    ? path.join(__dirname, '..', '..', '..', 'web', 'public', 'icon.png')
    : path.join(process.resourcesPath, 'web', 'icon.png')
}

function createWindow() {
  const iconPath = getIconPath()

  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    icon: nativeImage.createFromPath(iconPath),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (isDev) {
    const devUrl = process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173'
    win.loadURL(devUrl)
    win.webContents.openDevTools()
  } else {
    win.loadFile(path.join(process.resourcesPath, 'web', 'index.html'))
  }
}

app.whenReady().then(async () => {
  try {
    if (isDev) {
      await waitForHealth()
    } else {
      await spawnBackend()
    }

    const iconPath = getIconPath()
    if (fs.existsSync(iconPath)) {
      const icon = nativeImage.createFromPath(iconPath)
      if (process.platform === 'darwin' && !icon.isEmpty()) {
        app.dock.setIcon(icon)
      }
    }

    createWindow()
  } catch (err) {
    console.error('Failed to start:', err)
    app.quit()
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  if (backendProcess && !backendProcess.killed) {
    backendProcess.kill()
  }
})
