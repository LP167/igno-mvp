// IGNO workstation AI API on Supabase Edge Functions.
// Port of kalappoazayaka/igno server.ts (routes, prompts, schemas unchanged).
// Changes: Deno env, CORS limited to IGNO origins, per-IP and global daily caps.
// Secrets: GEMINI_API_KEY (or ANTHROPIC_API_KEY). Optional: IGNO_IP_DAILY_LIMIT, IGNO_GLOBAL_DAILY_LIMIT, IGNO_ALLOWED_ORIGINS.
import express from 'npm:express@5.1.0'
import { GoogleGenAI, Type, type Schema } from 'npm:@google/genai@1.28.0'

const FUNCTION_NAME = 'igno-api'
const ALLOWED_ORIGINS = (Deno.env.get('IGNO_ALLOWED_ORIGINS') ||
  'https://kalappoazayaka.github.io,https://lp167.github.io,http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map((s) => s.trim()).filter(Boolean)
const IP_DAILY_LIMIT = Number(Deno.env.get('IGNO_IP_DAILY_LIMIT') || 80)
const GLOBAL_DAILY_LIMIT = Number(Deno.env.get('IGNO_GLOBAL_DAILY_LIMIT') || 1500)
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''

const app = express()

// Requests arrive as /igno-api/api/...; strip the function prefix so the original routes match.
app.use((req: any, _res: any, next: any) => {
  if (req.url.startsWith('/' + FUNCTION_NAME)) req.url = req.url.slice(FUNCTION_NAME.length + 1) || '/'
  next()
})

app.use((req: any, res: any, next: any) => {
  const origin = req.headers.origin as string | undefined
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, apikey, x-client-info')
    res.setHeader('Access-Control-Max-Age', '86400')
  }
  if (req.method === 'OPTIONS') return res.status(origin && ALLOWED_ORIGINS.includes(origin) ? 204 : 403).end()
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return res.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: '허용되지 않은 출처입니다.' } })
  }
  next()
})

app.use(express.json({ limit: '8mb' }))

function clientIp(req: any): string {
  const xff = String(req.headers['x-forwarded-for'] || '')
  return xff.split(',')[0].trim() || String(req.headers['x-real-ip'] || '') || 'unknown'
}

// Counts one AI call. Fails open if the usage table is unreachable, so a DB hiccup does not block the demo.
async function takeQuota(ip: string): Promise<{ ok: boolean; reason?: string }> {
  if (!SUPABASE_URL || !SERVICE_KEY) return { ok: true }
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/igno_ai_take', {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: SERVICE_KEY, authorization: 'Bearer ' + SERVICE_KEY },
      body: JSON.stringify({ p_ip: ip, p_ip_limit: IP_DAILY_LIMIT, p_global_limit: GLOBAL_DAILY_LIMIT }),
    })
    if (!r.ok) return { ok: true }
    const v = await r.json()
    return v === 'ok' ? { ok: true } : { ok: false, reason: String(v) }
  } catch {
    return { ok: true }
  }
}

app.use(async (req: any, res: any, next: any) => {
  if (req.method !== 'POST') return next()
  const q = await takeQuota(clientIp(req))
  if (q.ok) return next()
  const msg = q.reason === 'global_limit'
    ? '오늘 전체 AI 사용량이 한도에 도달했습니다. 내일 다시 시도해 주세요.'
    : '오늘 이 기기의 AI 사용 횟수가 한도에 도달했습니다. 내일 다시 시도해 주세요.'
  return res.status(429).json({ error: { code: 'RATE_LIMITED', message: msg, detail: q.reason } })
})

const api = express.Router()
app.use(api)

const GEMINI_PRIMARY_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-4-hydrogen'
const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite'
const CLAUDE_MODELS = [
  ...(Deno.env.get('CLAUDE_MODEL') ? [Deno.env.get('CLAUDE_MODEL')] : []),
  'claude-sonnet-4-5',
  'claude-sonnet-4-20250514',
  'claude-3-5-sonnet-latest',
  'claude-3-5-haiku-latest',
]

type ServerAiProvider = 'gemini' | 'claude'


function getGeminiApiKey(): string {
  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim() || ''
  if (!apiKey || apiKey === 'your_gemini_api_key_here') return ''
  return apiKey
}

function getClaudeApiKey(): string {
  const apiKey = (Deno.env.get('ANTHROPIC_API_KEY') || Deno.env.get('CLAUDE_API_KEY'))?.trim() || ''
  if (!apiKey || apiKey === 'your_anthropic_api_key_here') return ''
  return apiKey
}

function getActiveServerProvider(): ServerAiProvider | null {
  const preferred = Deno.env.get('AI_PROVIDER')?.trim().toLowerCase()
  const hasGemini = Boolean(getGeminiApiKey())
  const hasClaude = Boolean(getClaudeApiKey())

  if (preferred === 'claude' && hasClaude) return 'claude'
  if (preferred === 'gemini' && hasGemini) return 'gemini'
  if (hasGemini) return 'gemini'
  if (hasClaude) return 'claude'
  return null
}

async function generateGeminiStructuredJson<T>(
  apiKey: string,
  contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'],
  systemInstruction: string,
  responseSchema: Schema,
): Promise<{ data: T; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey })

  const callModel = async (model: string) => {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
        temperature: 0.45,
      },
    })
    const text = response.text
    if (!text) {
      throw new Error('AI 팀장 응답 본문이 비어 있습니다.')
    }
    return { data: JSON.parse(text) as T, modelUsed: model }
  }

  try {
    return await callModel(GEMINI_PRIMARY_MODEL)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    const lower = message.toLowerCase()
    const isModelUnavailable =
      GEMINI_PRIMARY_MODEL !== GEMINI_FALLBACK_MODEL &&
      (message.includes('400') ||
        message.includes('403') ||
        message.includes('404') ||
        message.includes('503') ||
        lower.includes('not found') ||
        lower.includes('not supported') ||
        lower.includes('unavailable') ||
        lower.includes('high demand') ||
        lower.includes('overloaded') ||
        lower.includes('invalid') ||
        lower.includes('permission'))

    if (isModelUnavailable) {
      console.warn(
        `[IGNO API] Model "${GEMINI_PRIMARY_MODEL}" unavailable on current key; retrying with "${GEMINI_FALLBACK_MODEL}".`,
      )
      return await callModel(GEMINI_FALLBACK_MODEL)
    }
    throw err
  }
}

async function generateClaudeStructuredJson<T>(
  apiKey: string,
  promptText: string,
  systemInstruction: string,
  toolName: string,
  toolDescription: string,
  inputSchema: Record<string, unknown>,
  attachedImage?: { base64?: string; mimeType?: string } | null,
): Promise<{ data: T; modelUsed: string }> {
  const contentBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  > = [{ type: 'text', text: promptText }]

  if (attachedImage?.base64 && attachedImage?.mimeType) {
    contentBlocks.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: attachedImage.mimeType,
        data: attachedImage.base64,
      },
    })
  }

  let lastError: Error | null = null

  for (const model of CLAUDE_MODELS) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0.45,
        system: systemInstruction,
        messages: [{ role: 'user', content: contentBlocks }],
        tools: [
          {
            name: toolName,
            description: toolDescription,
            input_schema: inputSchema,
          },
        ],
        tool_choice: { type: 'tool', name: toolName },
      }),
    })

    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const errType = String(payload?.error?.type || '')
      const errMsg = String(payload?.error?.message || `HTTP ${response.status}`)
      lastError = new Error(`${errType || response.status}: ${errMsg}`)

      const shouldTryNextModel =
        response.status === 404 ||
        response.status === 503 ||
        response.status === 529 ||
        errType === 'not_found_error' ||
        errType === 'overloaded_error'

      if (shouldTryNextModel) {
        console.warn(`[IGNO API] Claude model "${model}" unavailable; trying next fallback.`)
        continue
      }
      throw lastError
    }

    const blocks = Array.isArray(payload?.content) ? payload.content : []
    const toolUse = blocks.find(
      (b: { type?: string; name?: string; input?: unknown }) => b.type === 'tool_use' && b.name === toolName,
    )
    if (!toolUse?.input) {
      throw new Error('Claude AI 팀장 응답 본문이 비어 있습니다.')
    }
    return { data: toolUse.input as T, modelUsed: model }
  }

  throw lastError ?? new Error('사용 가능한 Claude 모델 응답을 받지 못했습니다.')
}

function sendApiError(res: any, status: number, code: string, message: string, detail?: string) {
  res.status(status).json({
    error: {
      code,
      message,
      detail,
    },
  })
}

api.get('/api/health', (_req, res) => {
  const geminiConfigured = Boolean(getGeminiApiKey())
  const claudeConfigured = Boolean(getClaudeApiKey())
  const provider = getActiveServerProvider() ?? 'gemini'
  res.json({
    ok: true,
    provider,
    geminiConfigured,
    claudeConfigured,
    aiConfigured: geminiConfigured || claudeConfigured,
    primaryModel: provider === 'claude' ? CLAUDE_MODELS[0] : GEMINI_PRIMARY_MODEL,
  })
})

const reviewGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    verdict: {
      type: Type.STRING,
      enum: ['PASS', 'REVISE'],
      description: 'PASS if the designer work meets practical workplace standards, REVISE if concrete revisions are required before sign-off.',
    },
    headline: {
      type: Type.STRING,
      description: 'Short, punchy Korean workplace review headline (max 42 chars).',
    },
    summary: {
      type: Type.STRING,
      description: '2-3 natural Korean sentences from the Team Lead evaluating the decision, rationale, and visual draft.',
    },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 specific strengths observed in the candidate submission.',
    },
    improvements: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 concrete, actionable senior-designer revision instructions or next-level polish tips.',
    },
    visualCritique: {
      type: Type.STRING,
      description: 'Detailed visual critique (hierarchy, contrast, spacing, typography, layout) if an image was uploaded; otherwise empty string.',
    },
    nextAction: {
      type: Type.STRING,
      description: 'One clear sentence telling the candidate what to do next (revise specific point or move to next slot).',
    },
    scores: {
      type: Type.OBJECT,
      properties: {
        problemDefinition: { type: Type.INTEGER, description: '0-100 score for problem definition & constraint awareness' },
        visualCraft: { type: Type.INTEGER, description: '0-100 score for visual craft & system consistency' },
        designRationale: { type: Type.INTEGER, description: '0-100 score for logical design rationale & trade-offs' },
        communication: { type: Type.INTEGER, description: '0-100 score for clarity of workplace communication & handoff' },
      },
      required: ['problemDefinition', 'visualCraft', 'designRationale', 'communication'],
    },
  },
  required: ['verdict', 'headline', 'summary', 'strengths', 'improvements', 'visualCritique', 'nextAction', 'scores'],
}

const reviewJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'REVISE'] },
    headline: { type: 'string' },
    summary: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    improvements: { type: 'array', items: { type: 'string' } },
    visualCritique: { type: 'string' },
    nextAction: { type: 'string' },
    scores: {
      type: 'object',
      properties: {
        problemDefinition: { type: 'integer' },
        visualCraft: { type: 'integer' },
        designRationale: { type: 'integer' },
        communication: { type: 'integer' },
      },
      required: ['problemDefinition', 'visualCraft', 'designRationale', 'communication'],
    },
  },
  required: ['verdict', 'headline', 'summary', 'strengths', 'improvements', 'visualCritique', 'nextAction', 'scores'],
}

api.post('/api/review-task', async (req, res) => {
  const provider = getActiveServerProvider()
  if (!provider) {
    return sendApiError(
      res,
      503,
      'AI_KEY_MISSING',
      '서버에 GEMINI_API_KEY 또는 ANTHROPIC_API_KEY가 설정되어 있지 않습니다. Supabase Edge Function 비밀값에 키를 등록해 주세요.',
    )
  }

  try {
    const {
      candidateName,
      trackTitle,
      leadName,
      leadTitle,
      task,
      attempt,
      selectedOptions,
      checkedConstraints,
      rationale,
      deliverableNotes,
      previousReview,
      attachedImage,
    } = req.body

    if (!task?.id || !rationale || typeof rationale !== 'string') {
      return sendApiError(res, 400, 'INVALID_PAYLOAD', '과제 정보와 디자인 의도(Rationale)가 필요합니다.')
    }

    const systemInstruction = `당신은 한국 IT/디자인 현업의 시니어 팀장(${leadName}, ${leadTitle})입니다.
신입 지원자 "${candidateName}" 사원이 "${trackTitle}" 모의근무 중 제출한 과제를 실제 현업 디자인 리뷰처럼 냉철하면서도 성장 지향적으로 평가합니다.

평가 원칙:
1. 모든 응답은 자연스럽고 정제된 한국어 실무 어조(존댓말, 군더더기 없는 팀장 화법)로 작성합니다.
2. 지원자가 선택한 의사결정, 제약조건 체크 여부, 디자인 의도 서술의 논리성과 구체성을 꼼꼼히 평가합니다.
3. 시안 이미지가 첨부된 경우, 실제 이미지 속 정보 위계, 여백, 대비(WCAG), 타이포그래피, 브랜드/UI 정합성을 구체적으로 비평해 visualCritique에 작성하세요. 이미지가 없다면 visualCritique는 빈 문자열("")로 두고, 텍스트 기반 시각 전략에 맞춰 visualCraft 점수를 현실적으로 산정합니다.
4. 판정 기준:
   - 서술이 지나치게 짧거나(추상적·일반론 위주), 핵심 제약조건·돌발 이슈의 트레이드오프를 누락했거나, 실무 설득력이 부족하면 반드시 "REVISE"를 부여하고 무엇을 고쳐서 재제출해야 하는지 구체적으로 지시하세요.
   - 문제 정의·의사결정 근거·실무 적용 가능성이 탄탄하거나, 이전 REVISE 피드백을 성실히 반영해 개선되었다면 "PASS"를 부여하세요.
5. 점수는 과장하지 말고 55~96 범위에서 근거 있게 부여하세요.`

    const promptText = [
      `[과제 정보]`,
      `- 시각/단계: ${task.timeSlot} · ${task.shortLabel}`,
      `- 제목: ${task.subject}`,
      `- 핵심 브리프: ${task.summary}`,
      `- 제약조건 목록: ${(task.constraints || []).join(' / ')}`,
      `- 제출 차수: ${attempt}차 제출`,
      ``,
      `[지원자 제출 내용]`,
      `- 선택한 실무 의사결정: ${(selectedOptions || []).map((o: { code: string; title: string }) => `[${o.code}] ${o.title}`).join(', ') || '미선택'}`,
      `- 자가 점검 완료 항목: ${(checkedConstraints || []).length}/${(task.constraints || []).length}개`,
      `- 디자인 의도 및 논리 (Rationale):`,
      rationale,
      ``,
      `- 실무 산출물 / 핸드오프 메모:`,
      deliverableNotes || '(별도 메모 없음)',
      ``,
      attachedImage
        ? `- 시안 이미지 첨부됨: ${attachedImage.fileName} (${attachedImage.width}x${attachedImage.height})`
        : `- 시안 이미지: 미첨부 (텍스트 의사결정 및 의도 중심으로 평가)`,
      previousReview
        ? `\n[이전 차수(${attempt - 1}차) 팀장 피드백 요약]\n- 이전 판정: ${previousReview.verdict}\n- 이전 보완 지시: ${(previousReview.improvements || []).join(' / ')}\n지원자가 위 보완 지시를 이번 재제출에서 얼마나 구체적으로 해결했는지 반드시 비교 평가하세요.`
        : '',
    ].join('\n')

    let result: { data: Record<string, unknown>; modelUsed: string }
    if (provider === 'claude') {
      result = await generateClaudeStructuredJson<Record<string, unknown>>(
        getClaudeApiKey(),
        promptText,
        systemInstruction,
        'submit_design_review',
        'Return structured senior design lead evaluation for the submitted task.',
        reviewJsonSchema,
        attachedImage,
      )
    } else {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [{ text: promptText }]
      if (attachedImage?.base64 && attachedImage?.mimeType) {
        parts.push({
          inlineData: {
            mimeType: attachedImage.mimeType,
            data: attachedImage.base64,
          },
        })
      }
      result = await generateGeminiStructuredJson<Record<string, unknown>>(
        getGeminiApiKey(),
        [{ role: 'user', parts }],
        systemInstruction,
        reviewGeminiSchema,
      )
    }

    res.json({
      review: {
        ...result.data,
        modelUsed: result.modelUsed,
        reviewedAt: new Date().toISOString(),
      },
    })
  } catch (err: unknown) {
    console.error('[IGNO API] /api/review-task error:', err)
    const detail = err instanceof Error ? err.message : '알 수 없는 서버 오류'
    return sendApiError(
      res,
      502,
      'AI_REVIEW_FAILED',
      'AI 팀장 리뷰를 받아오는 중 오류가 발생했습니다. 네트워크 상태나 API 키 할당량을 확인한 뒤 다시 시도해 주세요.',
      detail,
    )
  }
})

const chatGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Realistic, concise Korean reply from the Team Lead (2-4 sentences) answering the workplace clarification question.',
    },
    taggedHint: {
      type: Type.STRING,
      description: 'One short actionable takeaway tag for the designer (max 38 chars).',
    },
  },
  required: ['reply', 'taggedHint'],
}

const chatJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    taggedHint: { type: 'string' },
  },
  required: ['reply', 'taggedHint'],
}

api.post('/api/lead-chat', async (req, res) => {
  const provider = getActiveServerProvider()
  if (!provider) {
    return sendApiError(
      res,
      503,
      'AI_KEY_MISSING',
      '서버에 GEMINI_API_KEY 또는 ANTHROPIC_API_KEY가 설정되어 있지 않아 팀장 실시간 질의를 사용할 수 없습니다. Supabase Edge Function 비밀값에 키를 등록해 주세요.',
    )
  }

  try {
    const { candidateName, trackTitle, leadName, leadTitle, task, question, history } = req.body
    if (!question || typeof question !== 'string') {
      return sendApiError(res, 400, 'INVALID_QUESTION', '질문 내용을 입력해 주세요.')
    }

    const systemInstruction = `당신은 "${trackTitle}" 팀의 ${leadName} ${leadTitle}입니다.
신입 디자이너 "${candidateName}" 사원이 슬랙/사내 메신저로 업무 맥락이나 제약 조건에 대해 질문했습니다.
정답을 통째로 떠먹여 주지 말고, 실제 현업 팀장처럼 우선순위 기준·이해관계자 맥락·검토 포인트를 명확하고 현실적으로 답변하세요.`

    const historyText = (history || [])
      .slice(-6)
      .map((m: { role: string; content: string }) => `${m.role === 'candidate' ? candidateName : leadName}: ${m.content}`)
      .join('\n')

    const prompt = [
      `[현재 진행 과제] ${task.timeSlot} · ${task.subject}`,
      `[과제 요약] ${task.summary}`,
      `[제약 조건] ${(task.constraints || []).join(' / ')}`,
      historyText ? `\n[이전 대화]\n${historyText}` : '',
      `\n[${candidateName} 사원의 질문]\n${question}`,
    ].join('\n')

    const result =
      provider === 'claude'
        ? await generateClaudeStructuredJson<{ reply: string; taggedHint: string }>(
            getClaudeApiKey(),
            prompt,
            systemInstruction,
            'submit_lead_reply',
            'Return a concise Korean reply and actionable hint from the Team Lead.',
            chatJsonSchema,
          )
        : await generateGeminiStructuredJson<{ reply: string; taggedHint: string }>(
            getGeminiApiKey(),
            prompt,
            systemInstruction,
            chatGeminiSchema,
          )

    res.json({
      reply: result.data.reply,
      taggedHint: result.data.taggedHint,
      modelUsed: result.modelUsed,
    })
  } catch (err: unknown) {
    console.error('[IGNO API] /api/lead-chat error:', err)
    const detail = err instanceof Error ? err.message : '알 수 없는 서버 오류'
    return sendApiError(
      res,
      502,
      'AI_CHAT_FAILED',
      '팀장 응답을 불러오지 못했습니다. 잠시 후 다시 질문해 주세요.',
      detail,
    )
  }
})

const igniumGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    overallGrade: {
      type: Type.STRING,
      enum: ['S', 'A+', 'A', 'B+'],
    },
    leadClosingNote: {
      type: Type.STRING,
      description: '3-4 sentences of warm yet sharp editorial closing evaluation from the Team Lead.',
    },
    processHighlight: {
      type: Type.STRING,
      description: '2 sentences highlighting how the candidate worked (process over output, iteration, clarification habits).',
    },
    crisisAssessment: {
      type: Type.STRING,
      description: '2 sentences evaluating how the candidate responded to the unexpected mid-workday twist.',
    },
    interviewTalkingPoints: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          starSummary: { type: Type.STRING },
          evidenceTimestamp: { type: Type.STRING },
        },
        required: ['title', 'starSummary', 'evidenceTimestamp'],
      },
      description: '3 interview / cover-letter STAR talking points grounded in actual session logs.',
    },
    growthRecommendations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 specific pre-employment growth actions.',
    },
  },
  required: [
    'overallGrade',
    'leadClosingNote',
    'processHighlight',
    'crisisAssessment',
    'interviewTalkingPoints',
    'growthRecommendations',
  ],
}

const igniumJsonSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    overallGrade: { type: 'string', enum: ['S', 'A+', 'A', 'B+'] },
    leadClosingNote: { type: 'string' },
    processHighlight: { type: 'string' },
    crisisAssessment: { type: 'string' },
    interviewTalkingPoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          starSummary: { type: 'string' },
          evidenceTimestamp: { type: 'string' },
        },
        required: ['title', 'starSummary', 'evidenceTimestamp'],
      },
    },
    growthRecommendations: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'overallGrade',
    'leadClosingNote',
    'processHighlight',
    'crisisAssessment',
    'interviewTalkingPoints',
    'growthRecommendations',
  ],
}

api.post('/api/generate-ignium', async (req, res) => {
  const provider = getActiveServerProvider()
  if (!provider) {
    return sendApiError(
      res,
      503,
      'AI_KEY_MISSING',
      '서버에 GEMINI_API_KEY 또는 ANTHROPIC_API_KEY가 설정되어 있지 않아 IGNIUM 종합 총평을 생성할 수 없습니다. Supabase Edge Function 비밀값에 키를 등록해 주세요.',
    )
  }

  try {
    const {
      candidateName,
      trackTitle,
      leadName,
      leadTitle,
      averageScores,
      submissionsSummary,
      processLogs,
      clarificationCount,
      revisionCount,
      twistTimeLabel,
    } = req.body

    const twistLabel = twistTimeLabel || '예고 없는 시각'
    const systemInstruction = `당신은 IGNO 플랫폼의 시니어 디자인 리드(${leadName}, ${leadTitle})이자 IGNIUM 과정 검증 평가관입니다.
결과물 자체보다 "지원자가 하루 동안 어떤 순서로 문제를 정의하고, 피드백을 반영하며, ${twistLabel}에 발생한 돌발 상황에 대응했는지"의 과정 로그를 근거로 IGNIUM 공식 리포트를 작성하세요.
면접/자기소개서 어필 포인트(interviewTalkingPoints)는 반드시 실제 로그의 시각과 행동을 인용해 지원자가 즉시 면접 답변으로 활용할 수 있게 구체적으로 작성합니다.`

    const prompt = [
      `[지원자] ${candidateName} · ${trackTitle}`,
      `[4대 역량 평균] 문제정의 ${averageScores.problemDefinition}, 시각완성도 ${averageScores.visualCraft}, 디자인논리 ${averageScores.designRationale}, 실무커뮤니케이션 ${averageScores.communication}`,
      `[근무 지표] 팀장 질의 ${clarificationCount}회, 수정 후 재제출 ${revisionCount}회`,
      ``,
      `[과제별 최종 제출 및 리뷰 요약]`,
      JSON.stringify(submissionsSummary, null, 2),
      ``,
      `[타임스탬프 과정 로그]`,
      (processLogs || [])
        .map((l: { virtualTime: string; stageLabel: string; title: string; detail: string }) => `${l.virtualTime} [${l.stageLabel}] ${l.title} — ${l.detail}`)
        .join('\n'),
    ].join('\n')

    const result =
      provider === 'claude'
        ? await generateClaudeStructuredJson<Record<string, unknown>>(
            getClaudeApiKey(),
            prompt,
            systemInstruction,
            'submit_ignium_report',
            'Return the final IGNIUM process-verified executive report.',
            igniumJsonSchema,
          )
        : await generateGeminiStructuredJson<Record<string, unknown>>(
            getGeminiApiKey(),
            prompt,
            systemInstruction,
            igniumGeminiSchema,
          )

    const randomCode = String(Math.floor(1000 + Math.random() * 9000))
    const certPrefix = trackTitle.includes('UI/UX') ? 'UX' : 'BR'
    res.json({
      report: {
        ...result.data,
        certificateId: `IGNIUM-2026-${certPrefix}${randomCode}`,
        issuedAt: new Date().toISOString(),
        twistTimeLabel: twistLabel,
        modelUsed: result.modelUsed,
      },
    })
  } catch (err: unknown) {
    console.error('[IGNO API] /api/generate-ignium error:', err)
    const detail = err instanceof Error ? err.message : '알 수 없는 서버 오류'
    return sendApiError(
      res,
      502,
      'AI_IGNIUM_FAILED',
      'IGNIUM 종합 리포트를 생성하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      detail,
    )
  }
})


app.use((_req: any, res: any) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '없는 경로입니다.' } })
})

app.listen(8000)
