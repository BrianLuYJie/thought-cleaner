// EdgeOne Function: POST /api/transcribe
// 调用火山引擎录音文件识别大模型 2.0，将 base64 音频转写为文字。
// 密钥从 EdgeOne 环境变量 VOLCENGINE_ASR_API_KEY 读取。

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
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

export default async function handler(request) {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const apiKey = process.env.VOLCENGINE_ASR_API_KEY;
  if (!apiKey) return json(503, { error: '语音转写服务尚未配置。请在 EdgeOne 环境变量中设置 VOLCENGINE_ASR_API_KEY。' });

  let payload;
  try { payload = await request.json(); } catch { return json(400, { error: '请求格式不正确' }); }
  const { audioData, mimeType } = payload || {};
  if (typeof audioData !== 'string' || !audioData) return json(400, { error: '没有收到有效录音。' });

  const requestId = crypto.randomUUID();
  const headers = {
    'content-type': 'application/json',
    'X-Api-Key': apiKey,
    'X-Api-Resource-Id': 'volc.seedasr.auc',
    'X-Api-Request-Id': requestId,
    'X-Api-Sequence': '-1',
  };

  try {
    const submit = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        user: { uid: 'thought-cleaner-web' },
        audio: { data: audioData, format: volcAudioFormat(mimeType) },
        request: { model_name: 'bigmodel', enable_itn: true, enable_punc: true },
      }),
    });
    const submitStatus = submit.headers.get('x-api-status-code');
    if (!submit.ok || (submitStatus && submitStatus !== '20000000')) {
      const submitPayload = await submit.json().catch(() => ({}));
      const detail = submitPayload?.message || submitStatus || submit.status;
      return json(502, { error: `语音转写提交失败（${detail}）。请确认火山引擎已开通“录音文件识别模型 2.0”。` });
    }

    // 函数内轮询等待识别结果（控制在边缘函数执行时限内）
    for (let attempt = 0; attempt < 22; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const query = await fetch('https://openspeech.bytedance.com/api/v3/auc/bigmodel/query', {
        method: 'POST',
        headers,
        body: '{}',
      });
      const data = await query.json().catch(() => ({}));
      const statusCode = query.headers.get('x-api-status-code');
      if (statusCode === '20000000' && data.result?.text?.trim()) return json(200, { transcript: data.result.text.trim() });
      if (!query.ok || (statusCode && !['20000001', '20000002', '20000000'].includes(statusCode))) {
        const detail = data?.message || statusCode || query.status;
        return json(502, { error: `语音转写失败（${detail}）。` });
      }
    }
    return json(504, { error: '语音转写等待超时，请稍后在历史回顾中重试。' });
  } catch {
    return json(502, { error: '语音转写暂时不可用，请稍后重试。' });
  }
}
