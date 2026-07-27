import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

const TRILLIAN_DIR = process.env.TRILLIAN_DIR || path.join(os.homedir(), '.trillian')
const MAX_FILE_SIZE = parseInt(process.env.TRILLIAN_MAX_FILE_SIZE || '1048576', 10)

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot',
  '.zip', '.tar', '.gz', '.bz2',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx',
  '.mp3', '.mp4', '.avi', '.mov',
  '.exe', '.dll', '.so', '.dylib',
  '.o', '.a', '.lib',
])

function getSessionDir(conversationId: string): string {
  return path.join(TRILLIAN_DIR, 'sessions', conversationId)
}

export function getArtifactsDir(conversationId: string): string {
  return path.join(getSessionDir(conversationId), 'artifacts')
}

export function ensureDir(conversationId: string): void {
  const dir = getArtifactsDir(conversationId)
  fs.mkdirSync(dir, { recursive: true })
}

export function destroySession(conversationId: string): void {
  const sessionDir = getSessionDir(conversationId)
  if (fs.existsSync(sessionDir)) {
    fs.rmSync(sessionDir, { recursive: true, force: true })
  }
}

function resolveSafe(conversationId: string, fileName: string): string {
  ensureDir(conversationId)
  const artifactsDir = getArtifactsDir(conversationId)
  const resolved = path.resolve(artifactsDir, fileName)
  if (path.relative(artifactsDir, resolved).startsWith('..')) {
    throw new Error('Path traversal denied')
  }
  return resolved
}

function detectLanguage(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase()
  const langMap: Record<string, string> = {
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.py': 'python',
    '.rb': 'ruby',
    '.rs': 'rust',
    '.go': 'go',
    '.java': 'java',
    '.c': 'c',
    '.cpp': 'cpp',
    '.h': 'c',
    '.hpp': 'cpp',
    '.css': 'css',
    '.scss': 'scss',
    '.html': 'html',
    '.htm': 'html',
    '.json': 'json',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.md': 'markdown',
    '.sql': 'sql',
    '.sh': 'bash',
    '.bash': 'bash',
    '.zsh': 'bash',
    '.env': 'dotenv',
    '.txt': 'text',
    '.xml': 'xml',
    '.toml': 'toml',
    '.ini': 'ini',
    '.cfg': 'ini',
    '.conf': 'ini',
    '.dockerfile': 'dockerfile',
    '.gitignore': 'gitignore',
    '.editorconfig': 'editorconfig',
  }
  return langMap[ext] || 'text'
}

function isBinaryContent(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 8192)
  for (let i = 0; i < sampleLen; i++) {
    const byte = buffer[i]
    if (byte === 0) return true
  }
  return false
}

export type FileEntry = { path: string; language: string }

export function listFiles(conversationId: string): FileEntry[] {
  const dir = getArtifactsDir(conversationId)
  if (!fs.existsSync(dir)) return []
  const names = fs.readdirSync(dir)
  return names
    .filter(name => {
      const full = path.join(dir, name)
      return fs.statSync(full).isFile()
    })
    .map(name => ({
      path: name,
      language: detectLanguage(name),
    }))
}

export function readFile(conversationId: string, fileName: string): { path: string; content: string; language: string } {
  const filePath = resolveSafe(conversationId, fileName)
  if (!fs.existsSync(filePath)) {
    throw new Error('File not found')
  }
  const content = fs.readFileSync(filePath, 'utf-8')
  return { path: fileName, content, language: detectLanguage(fileName) }
}

export function writeFile(conversationId: string, fileName: string, content: string): { path: string; size: number } {
  if (!path.extname(fileName)) {
    fileName += '.md'
  }
  if (Buffer.byteLength(content, 'utf-8') > MAX_FILE_SIZE) {
    throw new Error(`File too large (max ${MAX_FILE_SIZE} bytes)`)
  }
  const ext = path.extname(fileName).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext)) {
    throw new Error('Binary files are not supported')
  }
  const filePath = resolveSafe(conversationId, fileName)
  fs.writeFileSync(filePath, content, 'utf-8')
  return { path: fileName, size: Buffer.byteLength(content, 'utf-8') }
}

export function editFile(
  conversationId: string,
  fileName: string,
  oldString: string,
  newString: string,
): { path: string; changes: number } {
  const filePath = resolveSafe(conversationId, fileName)
  if (!fs.existsSync(filePath)) {
    throw new Error('File not found')
  }
  const content = fs.readFileSync(filePath, 'utf-8')
  const idx = content.indexOf(oldString)
  if (idx === -1) {
    throw new Error('oldString not found in file')
  }
  const updated = content.replace(oldString, newString)
  fs.writeFileSync(filePath, updated, 'utf-8')
  return { path: fileName, changes: 1 }
}

export function deleteFile(conversationId: string, fileName: string): void {
  const filePath = resolveSafe(conversationId, fileName)
  if (!fs.existsSync(filePath)) {
    throw new Error('File not found')
  }
  fs.unlinkSync(filePath)
}
