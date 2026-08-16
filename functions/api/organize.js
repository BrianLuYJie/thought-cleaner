// EdgeOne Function: POST /api/organize
// 调用 DeepSeek 将语音转写整理为念头卡片。密钥从 EdgeOne 环境变量 DEEPSEEK_API_KEY 读取。

const SYSTEM_PROMPT = `你是“念头清理器”的信息整理助手。只把用户转写中明确表达的内容拆成独立卡片；不要诊断、安慰过度、编造事实或替用户判断他人的意图。

请只输出 JSON，格式如下：
{
  "risk_level": "normal" | "urgent",
  "cards": [
    {"title":"不超过24个汉字的简洁标题","evidence":"忠实、简短地概括用户的原话","category":"task" | "storage" | "emotion"}
  ]
}

规则：
- task：用户明确说到之后需要处理的事项；不能默认催促今晚完成。
- storage：今晚无从确认或无需继续解决的担忧、反刍、未决念头。例如“担心老板是否不满意”“不知道那句话是什么意思”必须归入 storage，即使用户同时表达了难受。
- emotion：用户明确表达，或语境充分支持的当下疲惫、焦虑、委屈等感受；不解释成因。它只放感受本身，不放对具体事件的担忧或猜测。
- 每张卡只放一个主要念头；最多 9 张、每类最多 3 张。
- 任何自伤、自杀、伤害他人或迫在眉睫的人身危险表达，risk_level 设为 urgent 且 cards 为空。
- 如果转写没有可确定的念头，返回一张 storage 卡片，标题为“刚刚说出的这段心事”，但不得增添用户未说的信息。`;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function validCards(value) {
  if (!Array.isArray(value)) return [];
  const counts = { task: 0, storage: 0, emotion: 0 };
  return value.flatMap(card => {
    if (!card || !['task', 'storage', 'emotion'].includes(card.category) || counts[card.category] >= 3) return [];
    const title = String(card.title || '').trim().slice(0, 48);
    const evidence = String(card.evidence || '').trim().slice(0, 180);
    if (!title || !evidence) return [];
    counts[card.category] += 1;
    return [{ title, evidence, category: card.category }];
  }).slice(0, 9);
}

export default async function handler(request) {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return json(503, { error: 'AI 服务尚未配置。请在 EdgeOne 环境变量中设置 DEEPSEEK_API_KEY。' });

  let payload;
  try { payload = await request.json(); } catch { return json(400, { error: '请求格式不正确' }); }
  const transcript = String(payload?.transcript || '').trim();
  if (!transcript) return json(400, { error: '没有可整理的转写内容。' });
  if (transcript.length > 8000) return json(400, { error: '单次转写内容过长，请分段整理。' });

  try {
    const apiResponse = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'deepseek-v4-flash',
        thinking: { type: 'disabled' },
        temperature: 0.2,
        max_tokens: 900,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: `用户的语音转写如下：\n${transcript}` }],
      }),
    });
    const data = await apiResponse.json().catch(() => ({}));
    if (!apiResponse.ok) return json(502, { error: '整理服务暂时不可用，请稍后重试。' });
    const content = data.choices?.[0]?.message?.content;
    let result;
    try { result = JSON.parse(content); } catch { return json(502, { error: '整理结果格式异常，请重试。' }); }
    const riskLevel = result.risk_level === 'urgent' ? 'urgent' : 'normal';
    const cards = riskLevel === 'urgent' ? [] : validCards(result.cards);
    if (riskLevel === 'normal' && !cards.length) return json(502, { error: '这次内容暂时无法可靠整理，请稍后重试。' });
    return json(200, { riskLevel, cards });
  } catch {
    return json(502, { error: '整理服务暂时不可用，请稍后重试。' });
  }
}
