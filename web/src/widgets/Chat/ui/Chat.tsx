import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useMessageStore } from '../../../entities/message'
import { useConversationStore } from '../../../entities/conversation'
import { useSettingsStore } from '../../../entities/settings'
import { sendChatMessageSSE } from '../../../shared/api/chat'
import { createConversation, updateConversationTitle } from '../../../shared/api/conversations'
import { fetchMessages } from '../../../shared/api/messages'
import { ChatPrompt } from '../../../widgets/ChatPrompt'
import { Markdown } from '../../../shared/ui/Markdown'
import type { Message } from '../../../entities/message'
import { ToolCallBlock } from './ToolCallBlock'
import { PlanBlock } from './PlanBlock'
import styles from './Chat.module.css'

function slugFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim()
  const maxLen = 42
  if (cleaned.length <= maxLen) return cleaned
  return cleaned.slice(0, maxLen).trimEnd() + '…'
}

function ReasoningBlock({ message, isStreaming }: { message: Message; isStreaming: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  const prevStreaming = useRef(isStreaming)

  useEffect(() => {
    if (isStreaming && !prevStreaming.current) {
      setIsOpen(true)
    }
    if (!isStreaming && prevStreaming.current) {
      const timer = setTimeout(() => setIsOpen(false), 1500)
      return () => clearTimeout(timer)
    }
    prevStreaming.current = isStreaming
  }, [isStreaming])

  return (
    <div className={styles.reasoning}>
      <button
        className={styles.reasoningToggle}
        onClick={() => setIsOpen((v) => !v)}
        type="button"
      >
        <span className={styles.reasoningIcon}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
          </svg>
        </span>
        <span className={styles.reasoningLabel}>
          {isStreaming ? 'Thinking' : 'Reasoned'}
        </span>
        <svg
          className={`${styles.reasoningChevron} ${isOpen ? styles.reasoningChevronOpen : ''}`}
          width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {isOpen && (
        <div className={styles.reasoningContent}>
          <Markdown>{message.reasoning ?? ''}</Markdown>
        </div>
      )}
    </div>
  )
}

function MessageBubble({ message, isStreaming, thinkingPhase, activeSkill }: { message: Message; isStreaming: boolean; thinkingPhase: string | null; activeSkill: { name: string; description: string } | null }) {
  return (
    <div className={`${styles.message} ${message.role === 'user' ? styles.user : styles.assistant}`}>
      {message.role === 'assistant' && activeSkill && (
        <div className={styles.skillBadge}>🧠 {activeSkill.name}<span className={styles.skillDesc}>{activeSkill.description}</span></div>
      )}
      {message.role === 'assistant' && (message.toolCalls ?? []).map(tc => (
        <ToolCallBlock key={tc.id || `${tc.tool}-${tc.path}`} toolCall={tc} />
      ))}
      {message.role === 'assistant' && message.reasoning && (
        <ReasoningBlock message={message} isStreaming={isStreaming} />
      )}
      {message.role === 'assistant' && message.plan && (
        <PlanBlock tasks={message.plan} />
      )}
      <div className={styles.bubble}>
        <div className={styles.content}>
          {message.role === 'assistant' ? (
            message.content ? <Markdown>{message.content}</Markdown> : null
          ) : (
            message.content
          )}
          {isStreaming && message.role === 'assistant' && !message.content && thinkingPhase && (
            <span className={styles.thinkingStatus}>{PHASE_LABELS[thinkingPhase] || `⏳ ${thinkingPhase}...`}</span>
          )}
          {isStreaming && message.role === 'assistant' && (
            <span className={styles.cursor} />
          )}
        </div>
      </div>
    </div>
  )
}

const PHASE_LABELS: Record<string, string> = {
  loading: '⏳ Загружаем...',
  deciding: '🤔 Анализируем запрос...',
  planning: '📋 Составляем план...',
}

export const Chat = () => {
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [thinkingPhase, setThinkingPhase] = useState<string | null>(null)
  const [activeSkill, setActiveSkill] = useState<{ name: string; description: string } | null>(null)
  const abortRef = useRef<(() => void) | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const autoScrollRef = useRef(true)
  const fileBuffersRef = useRef<Record<string, string>>({})

  const conversations = useConversationStore((s) => s.conversations)
  const activeConversationId = useConversationStore((s) => s.activeConversationId)
  const addConversation = useConversationStore((s) => s.addConversation)
  const renameConversation = useConversationStore((s) => s.renameConversation)
  const setStreamingConversation = useConversationStore((s) => s.setStreamingConversation)

  const messagesByConversation = useMessageStore((s) => s.messagesByConversation)
  const setMessages = useMessageStore((s) => s.setMessages)
  const addMessage = useMessageStore((s) => s.addMessage)
  const appendChunk = useMessageStore((s) => s.appendChunk)
  const setToolCall = useMessageStore((s) => s.setToolCall)
  const updateToolCallStatus = useMessageStore((s) => s.updateToolCallStatus)
  const setPlan = useMessageStore((s) => s.setPlan)
  const updatePlanTask = useMessageStore((s) => s.updatePlanTask)
  const provider = useSettingsStore((s) => s.provider)
  const reasoningLevel = useSettingsStore((s) => s.reasoningLevel)
  const systemPrompt = useSettingsStore((s) => s.systemPrompt)
  const baseUrl = useSettingsStore((s) => s.baseUrl)
  const modelName = useSettingsStore((s) => s.modelName)

  const messages = useMemo(
    () => (activeConversationId ? (messagesByConversation[activeConversationId] ?? []) : []),
    [messagesByConversation, activeConversationId],
  )

  const refreshMessages = useCallback(() => {
    if (!activeConversationId) return
    fetchMessages(activeConversationId).then((msgs) => {
      if (msgs.length > 0) {
        setMessages(activeConversationId, msgs)
      }
    }).catch(() => {})
  }, [activeConversationId, setMessages])

  useEffect(() => {
    refreshMessages()
  }, [refreshMessages])

  // Poll for fresh messages when SSE is disconnected but tool-call was pending
  useEffect(() => {
    if (isStreaming) return
    if (messages.length === 0) return
    const last = messages[messages.length - 1]
    if (last.role !== 'assistant' || !last.toolCalls || last.toolCalls.length === 0) return
    if (last.content.length > 0) return
    if (last.toolCalls.every(t => t.status === 'done')) return
    const interval = setInterval(refreshMessages, 2500)
    return () => clearInterval(interval)
  }, [isStreaming, messages, refreshMessages])

  const handleScroll = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const threshold = 40
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold
    autoScrollRef.current = atBottom
  }, [])

  useEffect(() => {
    if (listRef.current && autoScrollRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages])

  const stopStreaming = useCallback(() => {
    abortRef.current?.()
    abortRef.current = null
    setIsStreaming(false)
    setStreamingConversation(null)
  }, [setStreamingConversation])

  useEffect(() => {
    const sid = useConversationStore.getState().streamingConversationId
    if (sid && sid === activeConversationId) {
      setIsStreaming(true)
    }
  }, [])

  const handleSend = useCallback(() => {
    const text = input.trim()
    if (!text || isStreaming) return
    setInput('')

    const send = (cid: string) => {
      autoScrollRef.current = true
      addMessage(cid, 'user', text)
      addMessage(cid, 'assistant', '')
      setActiveSkill(null)
      setIsStreaming(true)
      setStreamingConversation(cid)

      const conv = useConversationStore.getState().conversations.find((c) => c.id === cid)
      if (conv && conv.title === 'Новый чат') {
        const title = slugFromPrompt(text)
        updateConversationTitle(cid, title)
        renameConversation(cid, title)
      }

      abortRef.current = sendChatMessageSSE(
        text,
        cid,
        {
          onContent: (content) => { setThinkingPhase(null); appendChunk(cid, content) },
          onThinking: (data) => {
            setThinkingPhase(data.phase)
            if (data.turn && data.turn > 1) {
              const msgs = useMessageStore.getState().messagesByConversation[cid]
              const last = msgs?.[msgs.length - 1]
              if (last && last.role === 'assistant' && last.toolCalls.length > 0 && last.toolCalls.every(t => t.status === 'done')) {
                addMessage(cid, 'assistant', '')
              }
            }
          },
          onPlan: (data) => { setThinkingPhase(null); setPlan(cid, data.tasks.map(t => ({ description: t.description, status: t.status as 'pending' | 'completed' | 'cancelled' }))) },
          onPlanUpdate: (data) => updatePlanTask(cid, data.completedTaskIndex, data.status as 'completed' | 'cancelled'),
          onReasoning: (reasoning) => appendChunk(cid, '', reasoning),
          onToolCall: (toolCall) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0 && last.toolCalls.every(t => t.status === 'done')) {
              addMessage(cid, 'assistant', '')
            }
            setToolCall(cid, toolCall)
          },
          onToolResult: (toolCall) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) {
              setToolCall(cid, toolCall)
            } else {
              updateToolCallStatus(cid, toolCall.status)
            }
          },
          onFileOp: (data) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) {
              setToolCall(cid, { ...data, status: 'done' })
            }
          },
          onFileContent: (data) => {
            const key = `${data.tool}:${data.path}`
            fileBuffersRef.current[key] = (fileBuffersRef.current[key] ?? '') + data.content
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) {
              setToolCall(cid, { id: data.id, content: fileBuffersRef.current[key], status: 'inferencing' })
            }
            if (data.done) {
              delete fileBuffersRef.current[key]
            }
          },
          onSearchingDone: (data) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) setToolCall(cid, { results: data.results, status: 'scraping' })
          },
          onScrapingStart: (data) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) setToolCall(cid, { status: 'scraping', urls: data.urls })
          },
          onScrapingDone: (data) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) setToolCall(cid, { status: 'rag', scrapedPages: data.results })
          },
          onRagStart: (_data) => {
            updateToolCallStatus(cid, 'rag')
          },
          onRagDone: (data) => {
            const msgs = useMessageStore.getState().messagesByConversation[cid]
            const last = msgs?.[msgs.length - 1]
            if (last?.toolCalls.length > 0) setToolCall(cid, { status: 'inferencing', totalChunks: data.totalChunks, keptChunks: data.keptChunks, method: data.method })
          },
          onSkillActivated: (data) => setActiveSkill(data),
          onDone: () => {
            setThinkingPhase(null)
            setIsStreaming(false)
            setActiveSkill(null)
            setStreamingConversation(null)
          },
          onError: () => {
            setThinkingPhase(null)
            setIsStreaming(false)
            setActiveSkill(null)
            setStreamingConversation(null)
          },
        },
        reasoningLevel,
        baseUrl,
        modelName,
        systemPrompt,
        provider,
      )
    }

    if (activeConversationId) {
      send(activeConversationId)
    } else {
      createConversation('Новый чат').then((conv) => {
        addConversation(conv)
        send(conv.id)
      })
    }
  }, [input, activeConversationId, isStreaming, conversations, addMessage, appendChunk, addConversation, renameConversation, provider, reasoningLevel, systemPrompt, baseUrl, modelName])

  return (
    <div className={styles.container}>
      {messages.length === 0 ? (
        <div className={styles.emptyState}>Новый чат. Напишите что-нибудь...</div>
      ) : (
        <div ref={listRef} className={styles.messageList} onScroll={handleScroll}>
          {messages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} isStreaming={isStreaming && msg === messages[messages.length - 1]} thinkingPhase={isStreaming && msg === messages[messages.length - 1] ? thinkingPhase : null} activeSkill={isStreaming && msg === messages[messages.length - 1] ? activeSkill : null} />
          ))}
        </div>
      )}
      <ChatPrompt
        input={input}
        onInputChange={setInput}
        isStreaming={isStreaming}
        onSend={handleSend}
        onStop={stopStreaming}
      />
    </div>
  )
}