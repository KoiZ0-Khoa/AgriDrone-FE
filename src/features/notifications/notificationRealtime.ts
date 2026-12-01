import { ApiError, openApiEventStream } from '../../api/client'
import { parseSurveyChange, type SurveyChange } from '../surveys/surveyRealtime'

const initialRetryDelay = 1_000
const maxRetryDelay = 30_000

type WebChangeHandlers = {
  connected: () => void
  notificationsChanged: () => void
  surveyChanged: (change: SurveyChange) => void
}

async function readEvents(stream: ReadableStream<Uint8Array>, signal: AbortSignal, onEvent: (type: string, data: string) => void) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let eventType = ''
  let data: string[] = []

  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done || signal.aborted) return

      const lines = (pending + decoder.decode(value, { stream: true })).split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line === '') {
          if (data.length) onEvent(eventType, data.join('\n'))
          eventType = ''
          data = []
        } else if (line.startsWith('event:')) {
          eventType = line.slice('event:'.length).replace(/^ /, '')
        } else if (line.startsWith('data:') || line === 'data') {
          data.push(line.slice('data:'.length).replace(/^ /, ''))
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

export function watchWebChanges(token: string, handlers: WebChangeHandlers) {
  const controller = new AbortController()
  const { signal } = controller
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryDelay = initialRetryDelay

  async function connect() {
    try {
      const stream = await openApiEventStream('/api/notifications/stream', token, signal)
      if (!stream || signal.aborted) return

      // Reconcile changes committed before this connection was established.
      handlers.connected()
      await readEvents(stream, signal, (type, data) => {
        retryDelay = initialRetryDelay
        if (type === 'notifications.changed') handlers.notificationsChanged()
        if (type === 'survey.changed') {
          const change = parseSurveyChange(data)
          if (change) handlers.surveyChanged(change)
        }
      })
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) return
    }

    if (signal.aborted) return
    retry = setTimeout(() => { void connect() }, retryDelay)
    retryDelay = Math.min(retryDelay * 2, maxRetryDelay)
  }

  void connect()
  return () => {
    controller.abort()
    clearTimeout(retry)
  }
}
