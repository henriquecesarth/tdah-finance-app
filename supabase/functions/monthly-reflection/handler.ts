const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions'
const MODEL = 'llama-3.1-8b-instant'
const SYSTEM_PROMPT = 'Você é um guia financeiro acolhedor para pessoas com TDAH. Com base no resumo mensal fornecido, responda somente com um parágrafo em português brasileiro de exatamente 3 frases. Celebre progresso, proponha no máximo uma sugestão leve e nunca use culpa, julgamento ou alarmismo.'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' }

type HandlerDependencies = {
  fetchGroq?: typeof fetch
  getApiKey?: () => string | undefined
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders })
}

function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status)
}

export function createMonthlyReflectionHandler(
  dependencies: HandlerDependencies = {},
): (request: Request) => Promise<Response> {
  const fetchGroq = dependencies.fetchGroq ?? fetch
  const getApiKey = dependencies.getApiKey ?? (() => Deno.env.get('GROQ_API_KEY'))

  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders })
    }
    if (request.method !== 'POST') {
      return errorResponse(405, 'method_not_allowed', 'Use POST para gerar a reflexão.')
    }

    let payload: unknown
    try {
      payload = await request.json()
    } catch {
      return errorResponse(400, 'invalid_request', 'Envie um corpo JSON válido com o relatório.')
    }

    const report = typeof payload === 'object' && payload !== null
      ? (payload as { report?: unknown }).report
      : undefined
    if (typeof report !== 'object' || report === null || Array.isArray(report)) {
      return errorResponse(400, 'invalid_request', 'O relatório mensal é obrigatório.')
    }

    const apiKey = getApiKey()
    if (!apiKey) {
      return errorResponse(
        500,
        'provider_not_configured',
        'O serviço de reflexão não está configurado.',
      )
    }

    let providerResponse: Response
    try {
      providerResponse = await fetchGroq(GROQ_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.7,
          max_tokens: 180,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: JSON.stringify(report) },
          ],
        }),
      })
    } catch {
      return errorResponse(
        502,
        'provider_unavailable',
        'Não consegui gerar a reflexão agora. Tente novamente.',
      )
    }

    if (!providerResponse.ok) {
      return errorResponse(
        502,
        'provider_unavailable',
        'Não consegui gerar a reflexão agora. Tente novamente.',
      )
    }

    let providerPayload: unknown
    try {
      providerPayload = await providerResponse.json()
    } catch {
      return errorResponse(
        502,
        'invalid_model_response',
        'A reflexão retornou uma resposta inválida.',
      )
    }

    const reflection =
      typeof providerPayload === 'object'
      && providerPayload !== null
      && Array.isArray((providerPayload as { choices?: unknown }).choices)
      ? (
          providerPayload as {
            choices: Array<{ message?: { content?: unknown } }>
          }
        ).choices[0]?.message?.content
      : undefined

    if (typeof reflection !== 'string' || !reflection.trim()) {
      return errorResponse(
        502,
        'invalid_model_response',
        'A reflexão retornou uma resposta inválida.',
      )
    }

    return jsonResponse({ reflection: reflection.trim() }, 200)
  }
}
