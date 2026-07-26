import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSettingsStore } from '../../entities/settings'
import { PROVIDER_LABELS, OPENROUTER_DEFAULT_MODELS } from '../../entities/provider/model/store'
import styles from './ui.module.css'

const sections = ['Model', 'System'] as const

export const SettingsPage = () => {
  const navigate = useNavigate()
  const provider = useSettingsStore((s) => s.provider)
  const baseUrl = useSettingsStore((s) => s.baseUrl)
  const modelName = useSettingsStore((s) => s.modelName)
  const reasoningLevel = useSettingsStore((s) => s.reasoningLevel)
  const systemPrompt = useSettingsStore((s) => s.systemPrompt)
  const setProvider = useSettingsStore((s) => s.setProvider)
  const setBaseUrl = useSettingsStore((s) => s.setBaseUrl)
  const setModelName = useSettingsStore((s) => s.setModelName)
  const setReasoningLevel = useSettingsStore((s) => s.setReasoningLevel)
  const setSystemPrompt = useSettingsStore((s) => s.setSystemPrompt)
  const saveToApi = useSettingsStore((s) => s.saveToApi)

  useEffect(() => {
    saveToApi()
  }, [provider, baseUrl, modelName, reasoningLevel, systemPrompt, saveToApi])

  return (
    <div className={styles.page}>
      <aside className={styles.sidebar}>
        <div className={styles.logo} onClick={() => navigate('/')}>Trillian</div>
        <nav className={styles.nav}>
          {sections.map((section) => (
            <a key={section} href={`#${section.toLowerCase()}`} className={styles.navItem}>
              {section}
            </a>
          ))}
        </nav>
      </aside>
      <main className={styles.content}>
        <button className={styles.backButton} onClick={() => navigate('/')} type="button">
          ← Back to Chat
        </button>
        <section id="model" className={styles.section}>
          <h2 className={styles.sectionTitle}>Model</h2>
          <div className={styles.field}>
            <label className={styles.label}>Provider</label>
            <select
              className={styles.select}
              value={provider}
              onChange={(e) => setProvider(e.target.value as any)}
            >
              <option value="lmstudio">{PROVIDER_LABELS.lmstudio}</option>
              <option value="openrouter">{PROVIDER_LABELS.openrouter}</option>
            </select>
          </div>
          {provider === 'lmstudio' && (
            <>
              <div className={styles.field}>
                <label className={styles.label}>Base URL</label>
                <input
                  className={styles.input}
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://localhost:1234"
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Model name</label>
                <input
                  className={styles.input}
                  type="text"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="qwen/qwen3-4b-2507"
                />
              </div>
            </>
          )}
          {provider === 'openrouter' && (
            <div className={styles.field}>
              <label className={styles.label}>Model name</label>
              <select
                className={styles.select}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
              >
                {OPENROUTER_DEFAULT_MODELS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          )}
          <div className={styles.field}>
            <label className={styles.label}>Reasoning</label>
            <select
              className={styles.select}
              value={reasoningLevel}
              onChange={(e) => setReasoningLevel(e.target.value as any)}
            >
              <option value="off">Off</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="on">On</option>
            </select>
          </div>
        </section>

        <section id="system" className={styles.section}>
          <h2 className={styles.sectionTitle}>System</h2>
          <div className={styles.field}>
            <label className={styles.label}>System prompt</label>
            <textarea
              className={styles.textarea}
              rows={6}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="You are a helpful assistant."
            />
          </div>
        </section>

      </main>
    </div>
  )
}
