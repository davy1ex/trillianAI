import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { OPENROUTER_DEFAULT_MODELS } from '../../provider/model/store'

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

      setProvider: (provider) =>
        set((state) => {
          const modelName = provider === 'openrouter' && !OPENROUTER_DEFAULT_MODELS.includes(state.modelName)
            ? OPENROUTER_DEFAULT_MODELS[0]
            : state.modelName
          return { provider, modelName }
        }),
      setBaseUrl: (baseUrl) => set({ baseUrl }),
      setModelName: (modelName) => set({ modelName }),
      setReasoningLevel: (reasoningLevel) => set({ reasoningLevel }),
      setSystemPrompt: (systemPrompt) => set({ systemPrompt }),

      loadFromApi: async () => {
        const { provider, modelName } = get()
        const fixedModel = provider === 'openrouter' && !OPENROUTER_DEFAULT_MODELS.includes(modelName)
          ? OPENROUTER_DEFAULT_MODELS[0]
          : modelName
        if (fixedModel !== modelName) set({ modelName: fixedModel })
        try {
          const res = await fetch('/api/settings')
          if (res.ok) {
            const data = await res.json()
            const apiProvider = data.provider ?? 'openrouter'
            const apiModel = data.modelName ?? 'openai/gpt-4o-mini'
            set({
              provider: apiProvider,
              baseUrl: data.baseUrl ?? 'http://localhost:1234',
              modelName: apiProvider === 'openrouter' && !OPENROUTER_DEFAULT_MODELS.includes(apiModel)
                ? OPENROUTER_DEFAULT_MODELS[0]
                : apiModel,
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
    { name: 'Trillian-settings' },
  ),
)
