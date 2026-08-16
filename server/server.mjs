import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const apiKey = process.env.DEEPSEEK_API_KEY;
const volcengineAsrApiKey = process.env.VOLCENGINE_ASR_API_KEY;
const tlsKeyPath = process.env.TLS_KEY_PATH;
const tlsCertPath = process.env.TLS_CERT_PATH;
const publicRoot = fileURLToPath(new URL('.', import.meta.url));
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg' };

const systemPrompt = `你是“念头清理器”的信息整理助手。只把用户转写中明确表达的内容拆成独立卡片；不要诊断、安慰过度、编造事实或替用户判断他人的意图。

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

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

function readJson(request, maxBytes = 30_000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('上传内容过大，请缩短本次录音后重试。'), { status: 413 }));
        request.destroy();
        return;
      }
      raw += chunk;
    });
    request.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('请求格式不正确')); }
    });
    request.on('error', reject);
  });
}

function volcAudioFormat(mimeType = '') {
  const type = mimeType.toLowerCase();
  if (type.includes('mp4') || type.includes('m4a')) return 'mp4';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('ogg')) return 'ogg';
  if (type.includes('wav')) return 'wav';
  if (type.includes('webm')) return 'webm';
  return 'mp4';
}

async function transcribeWithVolcengine(audioData, mimeType) {
  if (!volcengineAsrApiKey) throw Object.assign(new Error('语音转写服务尚未配置。'), { status: 503 });
  if (typeof audioData !== 'string' || !audioData) throw Object.assign(new Error('没有收到有效录音。'), { status: 400 });

  const requestId = crypto.randomUUID();
  const headers = {
    'content-type': 'application/json',
    'X-Api-Key': volcengineAsrApiKey,
    'X-Api-Resource-Id': 'volc.seedasr.auc',
    'X-Api-Request-Id': requestId,
    'X-Api-Sequence': '-1',
  };
  const body = JSON.stringify({
    user: { uid: 'thought-cleaner-local' },
    audio: { data: audioData, format: volcAudioFormat(mimeType) },
    request: { model_name: 'bigmodel', enable_itn: true, enable_punc: true },
  });
  const submit = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit', { method: 'POST', headers, body });
  const submitPayload = await submit.json().catch(() => ({}));
  const submitStatus = submit.headers.get('x-api-status-code');
  if (!submit.ok || (submitStatus && submitStatus !== '20000000')) {
    const detail = submitPayload?.message || submitStatus || submit.status;
    throw Object.assign(new Error(`语音转写提交失败（${detail}）。请确认火山引擎已开通“录音文件识别模型 2.0”。`), { status: 502 });
  }

  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    const query = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/query', { method: 'POST', headers, body: '{}' });
    const payload = await query.json().catch(() => ({}));
    const statusCode = query.headers.get('x-api-status-code');
    if (statusCode === '20000000' && payload.result?.text?.trim()) return payload.result.text.trim();
    if (!query.ok || (statusCode && !['20000001', '20000002', '20000000'].includes(statusCode))) {
      const detail = payload?.message || statusCode || query.status;
      throw Object.assign(new Error(`语音转写失败（${detail}）。`), { status: 502 });
    }
  }
  throw Object.assign(new Error('语音转写等待超时，请稍后在历史回顾中重试。'), { status: 504 });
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

async function organize(transcript) {
  if (!apiKey) throw Object.assign(new Error('AI 服务尚未配置。请在服务端设置 DEEPSEEK_API_KEY。'), { status: 503 });
  const apiResponse = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: 'deepseek-v4-flash',
      thinking: { type: 'disabled' },
      temperature: 0.2,
      max_tokens: 900,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: `用户的语音转写如下：\n${transcript}` }],
    }),
  });
  const payload = await apiResponse.json().catch(() => ({}));
  if (!apiResponse.ok) throw Object.assign(new Error('整理服务暂时不可用，请稍后重试。'), { status: 502 });
  const content = payload.choices?.[0]?.message?.content;
  let result;
  try { result = JSON.parse(content); } catch { throw Object.assign(new Error('整理结果格式异常，请重试。'), { status: 502 }); }
  const riskLevel = result.risk_level === 'urgent' ? 'urgent' : 'normal';
  const cards = riskLevel === 'urgent' ? [] : validCards(result.cards);
  if (riskLevel === 'normal' && !cards.length) throw Object.assign(new Error('这次内容暂时无法可靠整理，请稍后重试。'), { status: 502 });
  return { riskLevel, cards };
}

const requestHandler = async (request, response) => {
  if (request.method === 'POST' && request.url === '/api/transcribe') {
    try {
      const { audioData, mimeType } = await readJson(request, 16 * 1024 * 1024);
      const transcript = await transcribeWithVolcengine(audioData, mimeType);
      return send(response, 200, { transcript });
    } catch (error) {
      return send(response, error.status || 500, { error: error.message || '语音转写暂时不可用，请稍后重试。' });
    }
  }

  if (request.method === 'POST' && request.url === '/api/organize') {
    try {
      const { transcript } = await readJson(request);
      if (typeof transcript !== 'string' || !transcript.trim()) return send(response, 400, { error: '没有可整理的转写内容。' });
      if (transcript.length > 8_000) return send(response, 400, { error: '单次转写内容过长，请分段整理。' });
      return send(response, 200, await organize(transcript.trim()));
    } catch (error) {
      return send(response, error.status || 500, { error: error.message || '整理服务暂时不可用，请稍后重试。' });
    }
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') return send(response, 405, { error: 'Method not allowed' });
  const requestedPath = request.url === '/' ? '/index.html' : new URL(request.url, `http://${request.headers.host}`).pathname;
  const filePath = normalize(join(publicRoot, requestedPath.replace(/^\/+/, '')));
  if (!filePath.startsWith(publicRoot)) return send(response, 403, { error: 'Forbidden' });
  try {
    const file = await readFile(filePath);
    response.writeHead(200, { 'content-type': mimeTypes[extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : file);
  } catch {
    send(response, 404, { error: 'Not found' });
  }
};

if (Boolean(tlsKeyPath) !== Boolean(tlsCertPath)) throw new Error('TLS_KEY_PATH 与 TLS_CERT_PATH 必须同时设置。');
const server = tlsKeyPath
  ? createHttpsServer({ key: readFileSync(tlsKeyPath), cert: readFileSync(tlsCertPath) }, requestHandler)
  : createHttpServer(requestHandler);
const protocol = tlsKeyPath ? 'https' : 'http';
server.listen(port, host, () => console.log(`念头清理器运行在 ${protocol}://${host}:${port}`));
