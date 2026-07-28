export type SkillScope = 'user' | 'project' | 'bundled'

export interface SkillMeta {
  name: string
  description: string
}

export interface Skill {
  name: string
  description: string
  body: string
  scope: SkillScope
  path: string
}