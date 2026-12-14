interface SentBody {
  systemInstruction: { parts: Array<{ text: string }> }
  contents: Array<{ role: string; parts: Array<{ text?: string }> }>
}

function geminiReply(text: string, finishReason = 'STOP') {
  return {
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }),
  }
}

describe('generateSalesReply', () => {
  const fetchMock = jest.fn()

  beforeEach(() => {
    jest.resetModules()
    fetchMock.mockReset()
    process.env.GEMINI_API_KEY = 'test-key'
    process.env.GEMINI_PROVIDER = 'ai_studio'
    global.fetch = fetchMock as unknown as typeof fetch
  })

  async function load() {
    return import('../gemini-client')
  }

  it('sends only the real conversation as turns and puts examples in the system instruction', async () => {
    fetchMock.mockResolvedValueOnce(geminiReply('שלום! אני העוזר הווירטואלי של Pashkovsky Group. במה אפשר לעזור?'))
    const { generateSalesReply } = await load()

    await generateSalesReply({ history: [], userMessage: 'hi', logPrefix: '[test]' })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as SentBody
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'hi' }] }])
    const system = body.systemInstruction.parts[0].text
    expect(system).toContain('[IMAGE:placeholder]')
    expect(system).toContain('EXAMPLES — TONE ONLY')
  })

  it('keeps a short, complete reply instead of replacing it with the fallback', async () => {
    fetchMock.mockResolvedValueOnce(geminiReply('כן, בטח.'))
    const { generateSalesReply } = await load()

    const reply = await generateSalesReply({ history: [], userMessage: 'אפשר לראות דוגמאות?', logPrefix: '[test]' })

    expect(reply).toEqual({ text: 'כן, בטח.', usedFallback: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('answers an English greeting in English', async () => {
    fetchMock.mockResolvedValueOnce(geminiReply('Hi! What can I help you with — a pergola, railings or a fence?'))
    const { generateSalesReply } = await load()

    const reply = await generateSalesReply({ history: [], userMessage: 'hi', logPrefix: '[test]' })

    expect(reply.usedFallback).toBe(false)
    expect(reply.text.startsWith('Hi!')).toBe(true)
  })

  it('retries when Gemini ran out of tokens mid-reply', async () => {
    fetchMock
      .mockResolvedValueOnce(geminiReply('שלום! אנחנו מתמחים בפרגולות ו', 'MAX_TOKENS'))
      .mockResolvedValueOnce(geminiReply('שלום! במה אפשר לעזור?'))
    const { generateSalesReply } = await load()

    const reply = await generateSalesReply({ history: [], userMessage: 'שלום', logPrefix: '[test]' })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(reply).toEqual({ text: 'שלום! במה אפשר לעזור?', usedFallback: false })
  })
})
