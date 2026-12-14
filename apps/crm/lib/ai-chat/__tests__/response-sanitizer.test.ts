import { inspectResponse, sanitizeAndInspect } from '../response-sanitizer'

describe('inspectResponse language check', () => {
  it('accepts an English reply to an English greeting', () => {
    expect(inspectResponse("Hi! I'm the virtual assistant of Pashkovsky Group. How can I help?", 'hi').leaked).toBe(false)
  })

  it('accepts a Hebrew reply to an English greeting', () => {
    expect(inspectResponse('שלום! במה אפשר לעזור?', 'hi').leaked).toBe(false)
  })

  it('accepts a Russian reply to a Russian message', () => {
    expect(inspectResponse('Здравствуйте! Чем могу помочь?', 'привет').leaked).toBe(false)
  })

  it('rejects an English reply when the customer wrote Hebrew', () => {
    // Short enough to miss the English-prose rule, so the script check is what rejects it.
    expect(inspectResponse('Hello! How can we help?', 'שלום')).toEqual({ leaked: true, reason: 'language_mismatch' })
    // A longer one is rejected as English prose.
    expect(inspectResponse('Hello! How can we help you today with a pergola?', 'שלום').leaked).toBe(true)
  })

  it('rejects a Hebrew reply when the customer wrote Russian', () => {
    const result = inspectResponse('שלום! במה אפשר לעזור?', 'привет')
    expect(result).toEqual({ leaked: true, reason: 'language_mismatch' })
  })

  it('does not run the language check without the customer message', () => {
    expect(inspectResponse('Hello! How can we help?').leaked).toBe(false)
  })

  it('still rejects empty replies and prompt-structure leaks', () => {
    expect(inspectResponse('   ', 'hi').reason).toBe('empty')
    expect(inspectResponse('1. **Acknowledge:** greet\n2. **Question:** ask city', 'שלום').leaked).toBe(true)
  })
})

describe('inspectResponse reasoning leaks', () => {
  // Real output from a live run: no colon after THOUGHT, reasoning glued to the Hebrew reply.
  const leaked =
    'THOUGHT\nThe user provided the city. The next step is to confirm the measurement ' +
    'and ask for contact details.מעולה. נציג שלנו יוכל להגיע לירושלים. באיזה מספר טלפון?'

  it('rejects a bare THOUGHT marker without a colon', () => {
    expect(inspectResponse(leaked, 'ירושלים')).toEqual({ leaked: true, reason: 'reasoning_marker' })
  })

  it('rejects English prose inside a reply to a Hebrew customer', () => {
    const result = inspectResponse(
      'The user has provided the city and the product type so far. מעולה, באיזה מספר טלפון?',
      'ירושלים',
    )
    expect(result).toEqual({ leaked: true, reason: 'english_prose' })
  })

  it('allows a brand name and a short English term inside a Hebrew reply', () => {
    expect(inspectResponse('אני העוזר של Pashkovsky Group. פרגולה PVC מתאימה?', 'שלום').leaked).toBe(false)
  })

  it('allows long English replies to an English customer', () => {
    expect(inspectResponse('Sure, here are a few of our classic pergolas from recent projects.', 'show me').leaked).toBe(false)
  })
})

describe('sanitizeAndInspect', () => {
  it('strips a THOUGHT block and checks the remainder against the customer language', () => {
    const result = sanitizeAndInspect('THOUGHT: plan\n\nשלום! במה אפשר לעזור?', 'שלום')
    expect(result.text).toBe('שלום! במה אפשר לעזור?')
    expect(result.leaked).toBe(false)
  })
})
