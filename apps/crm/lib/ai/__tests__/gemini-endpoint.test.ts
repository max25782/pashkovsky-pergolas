import { geminiGenerateUrl, geminiProvider } from '../gemini-endpoint'

describe('gemini endpoint', () => {
  const previous = process.env.GEMINI_PROVIDER

  afterEach(() => {
    if (previous === undefined) delete process.env.GEMINI_PROVIDER
    else process.env.GEMINI_PROVIDER = previous
  })

  it('keeps AI Studio when the provider is unset or unknown', () => {
    delete process.env.GEMINI_PROVIDER
    expect(geminiProvider()).toBe('ai_studio')
    expect(geminiGenerateUrl('gemini-2.5-flash', 'k1')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=k1',
    )
    process.env.GEMINI_PROVIDER = 'something-else'
    expect(geminiProvider()).toBe('ai_studio')
  })

  it('picks Vertex from an AQ. key when the provider env is missing, and lets the env override', () => {
    delete process.env.GEMINI_PROVIDER
    expect(geminiProvider('AQ.Ab8example')).toBe('vertex')
    expect(geminiGenerateUrl('gemini-2.5-flash', 'AQ.Ab8example')).toContain('https://aiplatform.googleapis.com/')
    expect(geminiGenerateUrl('gemini-2.5-flash', 'AIzaExample')).toContain('generativelanguage.googleapis.com')
    process.env.GEMINI_PROVIDER = 'ai_studio'
    expect(geminiProvider('AQ.Ab8example')).toBe('ai_studio')
  })

  it('uses the global Vertex express endpoint without project or region', () => {
    process.env.GEMINI_PROVIDER = ' Vertex '
    expect(geminiProvider()).toBe('vertex')
    const url = geminiGenerateUrl('gemini-2.5-flash', 'k 1')
    expect(url).toBe(
      'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent?key=k%201',
    )
    expect(url).not.toContain('projects/')
    expect(url).not.toContain('locations/')
  })
})
