export interface ArtifactFile {
  path: string
  language: string
}

export interface ArtifactReadResult {
  path: string
  content: string
  language: string
}

export async function fetchArtifacts(conversationId: string): Promise<ArtifactFile[]> {
  const resp = await fetch(`/api/sandbox/${encodeURIComponent(conversationId)}/artifacts`)
  if (!resp.ok) throw new Error('Failed to fetch artifacts')
  const data = await resp.json()
  return data.files as ArtifactFile[]
}

export async function readArtifact(conversationId: string, path: string): Promise<ArtifactReadResult> {
  const resp = await fetch(`/api/sandbox/${encodeURIComponent(conversationId)}/artifacts/${encodeURIComponent(path)}`)
  if (!resp.ok) throw new Error('Failed to read artifact')
  return resp.json()
}

export function getDownloadUrl(conversationId: string, path: string): string {
  return `/api/sandbox/${encodeURIComponent(conversationId)}/artifacts/${encodeURIComponent(path)}`
}
