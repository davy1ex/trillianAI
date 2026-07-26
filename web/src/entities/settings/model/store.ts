import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Provider = 'lmstudio' | 'openrouter'
type ReasoningLevel = 'off' | 'low' | 'medium' | 'high' | 'on'

interface SettingsState {
  provider: Provider
  baseUrl: string
  modelName: string
  reasoningLevel: ReasoningLevel
  systemPrompt: string
  loaded: boolean
  setProvider: (p: Provider) => void
  setBaseUrl: (url: string) => void
  setModelName: (name: string) => void
  setReasoningLevel: (level: ReasoningLevel) => void
  setSystemPrompt: (prompt: string) => void
  loadFromApi: () => Promise<void>
  saveToApi: () => Promise<void>
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      provider: 'openrouter',
      baseUrl: 'http://localhost:1234',
      modelName: 'openai/gpt-4o-mini',
      reasoningLevel: 'on',
      systemPrompt: 'You are a helpful assistant.',
      loaded: false,

      setProvider: (provider) => set({ provider }),
      setBaseUrl: (baseUrl) => set({ baseUrl }),
      setModelName: (modelName) => set({ modelName }),
      setReasoningLevel: (reasoningLevel) => set({ reasoningLevel }),
      setSystemPrompt: (systemPrompt) => set({ systemPrompt }),

      loadFromApi: async () => {
        try {
          const res = await fetch('/api/settings')
          if (res.ok) {
            const data = await res.json()
            set({
              provider: data.provider ?? 'openrouter',
              baseUrl: data.baseUrl ?? 'http://localhost:1234',
              modelName: data.modelName ?? 'openai/gpt-4o-mini',
              reasoningLevel: data.reasoningLevel ?? 'on',
              systemPrompt: data.systemPrompt ?? 'You are a helpful assistant.',
              loaded: true,
            })
          }
        } catch {
          // fallback to persisted localStorage values
        }
      },

      saveToApi: async () => {
        const { provider, baseUrl, modelName, reasoningLevel, systemPrompt } = get()
        try {
          await fetch('/api/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider, baseUrl, modelName, reasoningLevel, systemPrompt }),
          })
        } catch {
          // silently fail — localStorage has the data
        }
      },
    }),
    { name: 'simpleagent-settings' },
  ),
)
