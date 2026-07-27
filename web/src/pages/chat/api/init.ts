import { fetchConversations } from '../../../shared/api/conversations'
import { useConversationStore } from '../../../entities/conversation'
import { useSettingsStore } from '../../../entities/settings'

export async function initializePage(): Promise<void> {
  try {
    const convos = await fetchConversations()
    useConversationStore.getState().setConversations(convos)
    const currentActive = useConversationStore.getState().activeConversationId
    if (!currentActive && convos.length > 0) {
      useConversationStore.getState().setActiveConversation(convos[0].id)
    }
  } catch {
    // ignore
  }

  useSettingsStore.getState().loadFromApi()
}
