import fs from 'fs'
import path from 'path'
import os from 'os'
import { Skill } from './types'

const SKILLS_DIR_NAME = 'skills'
const SKILL_FILE = 'SKILL.md'

let skillsCache: Skill[] | null = null

function userSkillsDir(): string {
  return path.join(os.homedir(), '.trillian', SKILLS_DIR_NAME)
}

function findSkillDirs(root: string): string[] {
  try {
    if (!fs.existsSync(root)) return []
    const entries = fs.readdirSync(root, { withFileTypes: true })
    const dirs: string[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const skillPath = path.join(root, entry.name, SKILL_FILE)
      if (fs.existsSync(skillPath)) {
        dirs.push(path.join(root, entry.name))
      }
    }
    return dirs
  } catch {
    return []
  }
}

function parseSkillMd(filePath: string, scope: Skill['scope']): Skill | null {
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
    if (!frontmatterMatch) return null

    const yamlBlock = frontmatterMatch[1]
    const body = frontmatterMatch[2].trim()

    const nameMatch = yamlBlock.match(/^name:\s*(.+)$/m)
    const descMatch = yamlBlock.match(/^description:\s*(.+)$/m)
    if (!nameMatch || !descMatch) return null

    const name = nameMatch[1].trim()
    const description = descMatch[1].trim()
    if (!name || !description) return null

    return { name, description, body, scope, path: path.dirname(filePath) }
  } catch {
    return null
  }
}

export function scanSkills(): Skill[] {
  if (skillsCache) return skillsCache

  const skills: Skill[] = []

  const userDir = userSkillsDir()
  for (const dir of findSkillDirs(userDir)) {
    const skill = parseSkillMd(path.join(dir, SKILL_FILE), 'user')
    if (skill) skills.push(skill)
  }

  skillsCache = skills
  return skills
}

export function clearCache(): void {
  skillsCache = null
}

export function getSkills(): Skill[] {
  return scanSkills()
}

export function getSkill(name: string): Skill | undefined {
  return getSkills().find(s => s.name === name)
}

export function buildSystemPrompt(base: string, _cid: string): string {
  const skills = getSkills()
  if (skills.length === 0) return base

  const lines = ['\n\n## Available Skills']

  for (const s of skills) {
    lines.push(`\n### ${s.name}\n${s.description}`)
  }

  lines.push(`\nTo use a skill, call the skill_load tool with the skill name. The tool will return the skill's full instructions which you must then follow.`)

  return base + lines.join('\n')
}