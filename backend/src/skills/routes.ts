import { Router } from 'express'
import { getSkills, getSkill } from './manager'

const router = Router()

router.get('/', (_req, res) => {
  const skills = getSkills().map(s => ({
    name: s.name,
    description: s.description,
    scope: s.scope,
  }))
  res.json({ skills })
})

router.get('/:name', (req, res) => {
  const skill = getSkill(req.params.name)
  if (!skill) {
    return res.status(404).json({ error: `Skill "${req.params.name}" not found` })
  }
  res.json({
    name: skill.name,
    description: skill.description,
    body: skill.body,
    scope: skill.scope,
  })
})

export { router as skillRoutes }