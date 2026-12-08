import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAiAsker } from '../server/utils/llm'

function reply(status: number, body: object) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const okBody = {
  model: 'gpt-6-luna-2026-11-01',
  status: 'completed',
  usage: { input_tokens: 900, output_tokens: 150 },
  output: [{ type: 'message', content: [{ type: 'output_text', text: '{"summary":"ok"}' }] }],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('openAiAsker', () => {
  it('passes a whole number of milliseconds to the timeout and returns the text', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.signal).toBeInstanceOf(AbortSignal)
      return reply(200, okBody)
    })
    vi.stubGlobal('fetch', fetchMock)
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    const answer = await openAiAsker('test-key')('gpt-6-luna', 'rules', 'facts', {})

    expect(answer.error).toBeUndefined()
    expect(answer.text).toBe('{"summary":"ok"}')
    expect(answer.model).toBe('gpt-6-luna-2026-11-01')
    expect(answer.inputTokens).toBe(900)
    const delay = timeout.mock.calls[0]![0]
    expect(Number.isInteger(delay)).toBe(true)
    timeout.mockRestore()
  })

  it('explains a refused key in plain words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(401, {})))
    const answer = await openAiAsker('test-key')('gpt-6-luna', 'rules', 'facts', {})
    expect(answer.text).toBeNull()
    expect(answer.error).toBe('the API key was not accepted')
  })

  it('reports a network failure without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    const answer = await openAiAsker('test-key')('gpt-6-luna', 'rules', 'facts', {})
    expect(answer.text).toBeNull()
    expect(answer.error).toBe('could not reach the AI service')
  })
})
