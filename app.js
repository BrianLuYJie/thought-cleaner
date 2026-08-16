const app = document.querySelector('#app');
const DB_NAME = 'thought-cleaner';
const DB_VERSION = 1;
let recorder;
let recordStream;
let chunks = [];
let timerId;
let recordingStartedAt;
let submissionFinalized = false;
let practiceTimer;
let musicTimer;
let ambientAudio;
let musicNeedsGesture = false;
const MUSIC_ENABLED_KEY = 'thought-cleaner-music-enabled';
const organizationJobs = new Map();
const BREATH_ROUNDS = 2;
const PRACTICE_INTRO_TTS = '请看着屏幕中的光点，跟我深呼吸两次。';

function isMusicEnabled() {
  try { return localStorage.getItem(MUSIC_ENABLED_KEY) !== 'false'; } catch { return true; }
}

function setMusicEnabled(enabled) {
  try { localStorage.setItem(MUSIC_ENABLED_KEY, String(enabled)); } catch { /* storage is optional for this preference */ }
}

function musicIcon(enabled) {
  const wave = enabled ? '<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7 7 0 0 1 0 11"/>' : '<path d="M16 9l5 5m0-5-5 5"/>';
  return `<svg class="music-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4z"/>${wave}</svg>`;
}

function stopAmbientMusic() {
  if (musicTimer) window.clearTimeout(musicTimer);
  musicTimer = undefined;
  if (!ambientAudio) return;
  ambientAudio.pause();
  ambientAudio.currentTime = 0;
}

function updateMusicToggle() {
  const button = document.querySelector('#music-toggle');
  if (!button) return;
  const enabled = isMusicEnabled();
  button.innerHTML = musicIcon(enabled);
  button.setAttribute('aria-pressed', String(enabled));
  button.setAttribute('aria-label', enabled ? (musicNeedsGesture ? '播放音乐' : '关闭音乐') : '打开音乐');
}

function startAmbientMusic(volume = 0.02) {
  if (!isMusicEnabled()) return;
  if (!ambientAudio) {
    ambientAudio = new Audio('assets/forest-treasure.mp3');
    ambientAudio.loop = true;
    ambientAudio.preload = 'auto';
    ambientAudio.playsInline = true;
    ambientAudio.muted = false;
  }
  ambientAudio.volume = volume;
  ambientAudio.play().then(() => {
    musicNeedsGesture = false;
    updateMusicToggle();
  }).catch(() => {
    // Mobile Safari may require a direct tap before it allows audible playback.
    musicNeedsGesture = true;
    updateMusicToggle();
  });
}

function scheduleAmbientMusic() {
  if (!isMusicEnabled()) return;
  musicTimer = window.setTimeout(() => startAmbientMusic(0.02), 5000);
}

function toggleAmbientMusic() {
  const enabled = isMusicEnabled();
  if (!enabled || musicNeedsGesture) {
    setMusicEnabled(true);
    musicNeedsGesture = false;
    startAmbientMusic();
  } else {
    setMusicEnabled(false);
    stopAmbientMusic();
  }
  updateMusicToggle();
}

function stopGuidance() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

function speakGuidance(text, rate = 0.78, onFinished) {
  if (!('speechSynthesis' in window) || !text) return false;
  const synth = window.speechSynthesis;
  synth.cancel();
  synth.resume();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'zh-CN';
  utterance.rate = rate;
  utterance.pitch = 0.9;
  utterance.volume = 1;
  utterance.onend = () => onFinished?.();
  utterance.onerror = () => onFinished?.();
  synth.speak(utterance);
  window.setTimeout(() => synth.resume(), 0);
  return true;
}

const categoryMeta = {
  task: { label: '明日待办', summary: '交给明天处理' },
  storage: { label: '今晚暂存', summary: '今晚先放在这里' },
  emotion: { label: '此刻情绪', summary: '先接住此刻的感受' },
};

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveSession(session) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(session);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

async function getSession(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction('sessions').objectStore('sessions').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSessions() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction('sessions').objectStore('sessions').getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
    request.onerror = () => reject(request.error);
  });
}

async function deleteSession(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

function uid() { return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function escapeHtml(value = '') { return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[char])); }
function formatDate(value) { return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value)); }
function icon(name) { return name === 'folder' ? '▱' : name === 'back' ? '‹' : name === 'mic' ? '●' : '×'; }
function menuIcon(state) { return `<svg class="menu-icon ${state}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path class="menu-line line-top" d="M6 6h12"/><path class="menu-line line-center" d="M6 12h12"/><path class="menu-line line-bottom" d="M6 18h12"/></svg>`; }
function clearPracticeTimer() {
  if (practiceTimer) window.clearInterval(practiceTimer);
  practiceTimer = undefined;
}

function show(html, { keepGuidance = false } = {}) {
  clearPracticeTimer();
  if (!keepGuidance) stopGuidance();
  app.innerHTML = html;
}

function transitionTo(render) {
  app.classList.add('page-leave');
  window.setTimeout(async () => {
    await render();
    app.classList.remove('page-leave');
    app.classList.remove('page-enter');
    void app.offsetWidth;
    app.classList.add('page-enter');
    window.setTimeout(() => app.classList.remove('page-enter'), 300);
  }, 150);
}

function home() {
  stopAmbientMusic();
  show(`
    <section class="screen">
      <div class="topbar home-topbar"><div class="home-controls"><button class="icon-button music-toggle" id="music-toggle" aria-label="关闭音乐" aria-pressed="true">${musicIcon(isMusicEnabled())}</button><button class="icon-button history-toggle" id="history" aria-label="打开历史回顾">${menuIcon('to-menu')}</button></div></div>
      <div class="home-content">
        <h1>说一说你今天的烦心事吧</h1>
        <button class="round-record" id="start-recording" aria-label="开始说一说"><span class="mic-symbol">${icon('mic')}</span></button>
      </div>
  </section>`);
  document.querySelector('#start-recording').onclick = startRecording;
  document.querySelector('#history').onclick = () => transitionTo(history);
  document.querySelector('#music-toggle').onclick = toggleAmbientMusic;
  updateMusicToggle();
  scheduleAmbientMusic();
}

function recordingScreen() {
  stopAmbientMusic();
  show(`
    <section class="screen">
      <div class="topbar"><button class="icon-button" id="cancel" aria-label="取消录音">${icon('back')}</button><span>正在听</span><span style="width:42px"></span></div>
      <div class="center">
        <h1 class="recording-title">慢慢说。</h1>
        <p class="recording-hint">想到哪里就说到哪里，不必组织语言。</p>
        <div class="wave" aria-hidden="true">${[31, 66, 94, 52, 108, 77, 39, 88, 58, 102, 47, 70].map((h, i) => `<span style="--h:${h}px;--d:${i * 0.08}s"></span>`).join('')}</div>
        <div class="timer" id="timer">00:00</div>
        <div class="transcript" id="transcript">说完后，会替你慢慢整理。</div>
        <div id="record-warning"></div>
      </div>
      <div class="record-actions"><button class="primary" id="finish-recording">我说完了</button><button class="secondary" id="cancel-bottom">取消这次记录</button></div>
    </section>`);
  document.querySelector('#finish-recording').onclick = finishRecording;
  document.querySelector('#cancel').onclick = cancelRecording;
  document.querySelector('#cancel-bottom').onclick = cancelRecording;
}

function processing() {
  show(`<section class="screen center processing"><div class="orb"></div><h2>正在帮你放好</h2><p>先把每一件事分开，再决定它今晚该待在哪里。</p></section>`);
  startAmbientMusic(0.02);
}

function card(card, index) {
  return `<article class="thought-card" data-index="${index}">
    <div class="card-top"><input aria-label="卡片标题" value="${escapeHtml(card.title)}" data-field="title" /><button class="small-delete" data-delete="${index}" aria-label="删除这张卡">×</button></div>
    <p class="card-evidence">${escapeHtml(card.evidence)}</p>
  </article>`;
}

function renderFolderCards(session) {
  const groups = Object.keys(categoryMeta).map(key => ({ key, cards: session.cards.filter(card => card.category === key) }));
  return groups.map(group => group.cards.length ? `<section class="folder-section"><div class="folder-tab">${categoryMeta[group.key].label}</div><div class="folder-body"><div class="cards">${group.cards.map(item => ({ item, idx: session.cards.indexOf(item) })).map(({ item, idx }) => card(item, idx)).join('')}</div></div></section>` : '').join('');
}

function result(session) {
  lightsOut(session);
}

function renderTranscript(session) {
  if (!session.transcript?.trim()) return '';
  return `<div class="final-transcript">${escapeHtml(session.transcript)}</div>`;
}

function lightsOut(session) {
  const ready = session.status === 'ready';
  const isWaiting = organizationJobs.has(session.id) || ['processing', 'transcribing'].includes(session.status);
  const content = ready
    ? `${renderFolderCards(session)}${renderTranscript(session)}`
    : isWaiting
      ? '<div class="final-loading"><div class="orb"></div><span>正在整理</span></div>'
      : `<div class="final-transcript">${escapeHtml(session.error || session.transcript || '这次内容暂时没有完成转写。')}</div><button class="secondary retry-result" id="retry-result">重新整理</button>`;
  show(`
    <section class="screen lights-out" data-final-session="${session.id}">
      <div class="lamp-zone"><button class="lamp-scene" id="turn-off" aria-label="关灯休息"><span class="lamp-glow" aria-hidden="true"></span><span class="lamp-shade" aria-hidden="true"></span><span class="lamp-bulb" aria-hidden="true"></span><span class="lamp-cord" aria-hidden="true"></span><span class="lamp-pull" aria-hidden="true"></span></button><p class="lamp-caption">轻点拉绳，关灯休息</p></div>
      <div class="lights-out-results">${content}</div>
      <div class="result-actions"><button class="secondary" id="view-history">查看历史回顾</button></div>
    </section>`);
  document.querySelector('#turn-off').onclick = () => {
    const screen = document.querySelector('.lights-out');
    if (screen.dataset.closing === 'true') return;
    screen.dataset.closing = 'true';
    document.querySelector('#turn-off').classList.add('is-off');
    screen.classList.add('lights-out-closing');
    window.setTimeout(home, 760);
  };
  document.querySelector('#view-history').onclick = history;
  const retry = document.querySelector('#retry-result');
  if (retry) retry.onclick = async () => {
    session.status = 'processing';
    session.error = '';
    await saveSession(session);
    const job = organizeSession(session);
    organizationJobs.set(session.id, job);
    job.finally(() => organizationJobs.delete(session.id));
    lightsOut(session);
  };
  document.querySelectorAll('[data-field="title"]').forEach(input => input.oninput = async event => { session.cards[Number(event.target.closest('.thought-card').dataset.index)].title = event.target.value; await saveSession(session); });
  document.querySelectorAll('[data-delete]').forEach(button => button.onclick = async event => { session.cards.splice(Number(event.currentTarget.dataset.delete), 1); await saveSession(session); lightsOut(session); });
  const job = organizationJobs.get(session.id);
  if (job) job.finally(() => {
    if (document.querySelector(`[data-final-session="${session.id}"]:not([data-closing="true"])`)) lightsOut(session);
  });
}

function practice(session) {
  show(`<section class="screen practice">
    <div class="practice-content practice-intro">
      <h2>点击屏幕中的光点，<br>跟我深呼吸 2 次</h2>
      <button class="intro-orb" id="start-practice" aria-label="开始深呼吸"></button>
    </div>
  </section>`);
  let started = false;
  const begin = () => {
    if (started) return;
    started = true;
    clearPracticeTimer();
    beginBreathing(session);
  };
  document.querySelector('#start-practice').onclick = () => {
    // This tap is the audio gesture: iPhone Safari can now start both the
    // prompt and the music player without competing with the microphone.
    // Keep the track silent during the spoken intro, then make it audible when
    // the breathing movement actually begins.
    const didSpeak = speakGuidance(PRACTICE_INTRO_TTS, 0.68, begin);
    startAmbientMusic(0);
    // A fallback keeps the flow available on browsers without system TTS.
    practiceTimer = window.setTimeout(begin, didSpeak ? 5000 : 120);
  };
}

function beginBreathing(session) {
  startAmbientMusic(0.02);
  show(`<section class="screen practice">
    <div class="practice-content">
      <h2 id="practice-title">吸气</h2>
      <div class="practice-stage">
        <div class="practice-orb breathe-in" id="practice-orb" aria-hidden="true"><span id="practice-orb-label"></span></div>
      </div>
    </div>
  </section>`);

  const phaseMs = 10000;
  const countIntervalMs = 2000;
  const totalMs = phaseMs * 2 * BREATH_ROUNDS;
  const startedAt = performance.now();
  let lastSpokenCount = '';
  const update = () => {
    const orb = document.querySelector('#practice-orb');
    const title = document.querySelector('#practice-title');
    const label = document.querySelector('#practice-orb-label');
    const elapsed = performance.now() - startedAt;
    if (elapsed >= totalMs) return releaseReady(session);
    const phaseIndex = Math.floor(elapsed / phaseMs);
    const phaseElapsed = elapsed % phaseMs;
    const isInhale = phaseIndex % 2 === 0;
    const phaseSecond = Math.max(1, 5 - Math.floor(phaseElapsed / countIntervalMs));
    orb.classList.toggle('breathe-in', isInhale);
    orb.classList.toggle('breathe-out', !isInhale);
    title.textContent = `${isInhale ? '吸气' : '呼气'} ${phaseSecond} 秒`;
    label.textContent = '';
    const countKey = `${phaseIndex}-${phaseSecond}`;
    if (countKey !== lastSpokenCount) {
      lastSpokenCount = countKey;
      speakGuidance(phaseSecond === 5 ? `${isInhale ? '吸气' : '呼气'}，五。` : `${phaseSecond}。`, 0.75);
    }
  };

  update();
  practiceTimer = window.setInterval(() => {
    update();
  }, 100);
}

function releaseReady(session) {
  clearPracticeTimer();
  const screen = document.querySelector('.practice');
  const orb = document.querySelector('#practice-orb');
  document.querySelector('#practice-title').textContent = '轻点屏幕，关灯';
  document.querySelector('#practice-orb-label').textContent = '';
  orb.className = 'practice-orb release-action';
  screen.classList.add('tap-to-finish');
  speakGuidance('轻点屏幕，关灯休息。');
  let isPressed = false;
  let isOpening = false;
  const complete = () => {
    if (isOpening || !isPressed) return;
    isOpening = true;
    isPressed = false;
    orb.classList.remove('is-holding');
    screen.classList.add('door-opening');
    session.practiceCompletedAt = new Date().toISOString();
    void saveSession(session);
    practiceTimer = window.setTimeout(() => lightsOut(session), 820);
  };
  const resetTap = () => {
    if (isOpening) return;
    isPressed = false;
    orb.classList.remove('is-holding');
  };
  screen.onpointerdown = event => {
    if (isOpening) return;
    isPressed = true;
    screen.setPointerCapture?.(event.pointerId);
    orb.classList.add('is-holding');
  };
  screen.onpointerup = complete;
  screen.onpointercancel = resetTap;
}

function done() {
  show(`<section class="screen center done practice-complete"><div class="check">✓</div><h2>恭喜你完成这次放下练习。</h2><p>今天的念头已经安放好了。<br>现在，慢慢放松，早点入睡哦。</p><button class="primary" id="rest">关灯休息</button><button class="secondary" id="view-history">查看历史回顾</button></section>`);
  speakGuidance('恭喜你完成这次放下练习。现在，慢慢放松，早点入睡哦。');
  document.querySelector('#rest').onclick = home;
  document.querySelector('#view-history').onclick = history;
}

async function history() {
  stopAmbientMusic();
  const sessions = await getSessions();
  show(`<section class="screen history"><div class="history-head"><button class="icon-button history-toggle" id="back-home" aria-label="返回首页">${menuIcon('to-close')}</button></div>${sessions.length ? `<div class="history-list">${sessions.map(session => `<button class="history-item" data-session="${session.id}"><span class="history-date">${formatDate(session.createdAt)}</span><span class="history-summary">${escapeHtml(session.cards?.[0]?.title || '还未整理的念头')}</span><span class="status">${session.status === 'pending' ? '等待联网整理' : session.confirmed ? '已放好' : '已保存'}</span></button>`).join('')}</div>` : `<div class="history-empty"><div>这里还没有记录。<br>今晚想说的时候，再回来就好。</div></div>`}</section>`);
  document.querySelector('#back-home').onclick = () => transitionTo(home);
  document.querySelectorAll('[data-session]').forEach(button => button.onclick = async () => {
    const session = await getSession(button.dataset.session);
    if (session.status === 'pending' && navigator.onLine) return processSession(session);
    if (session.status === 'pending') return pendingScreen(session);
    if (session.status === 'needs-ai') return organizeFailure(session);
    if (session.status === 'needs-transcript') return transcriptionNeeded(session);
    if (session.status === 'urgent') return urgentScreen(session);
    result(session);
  });
}

function pendingScreen(session) {
  show(`<section class="screen center"><button class="icon-button" id="back" aria-label="返回">${icon('back')}</button><h2 class="recording-title">已先替你留好。</h2><p class="recording-hint">录音保存在此设备。等网络恢复后，再回来点击“开始整理”。</p><div class="record-actions"><button class="primary" id="retry">开始整理</button><button class="danger" id="remove">删除这次记录</button></div></section>`);
  document.querySelector('#back').onclick = history;
  document.querySelector('#retry').onclick = () => navigator.onLine ? processSession(session) : pendingScreen(session);
  document.querySelector('#remove').onclick = async () => { await deleteSession(session.id); history(); };
}

function createCards(transcript) {
  const text = transcript || '';
  const cards = [];
  if (/明天|待会|下周|要.*(开会|回复|完成|准备)/.test(text)) cards.push({ title: '明天要处理的一件事', evidence: '你提到之后需要处理的内容。', category: 'task' });
  if (/累|疲惫|难受|焦虑|委屈|烦|压力/.test(text)) cards.push({ title: '今晚累积下来的疲惫', evidence: '你说到了此刻的感受。', category: 'emotion' });
  if (/担心|不知道|会不会|是不是|反复/.test(text)) cards.push({ title: '一个暂时没有答案的念头', evidence: '这件事今晚不需要得出结论。', category: 'storage' });
  if (!cards.length) cards.push({ title: '刚刚说出的这段心事', evidence: '先留在这里，等你想看时再回来。', category: 'storage' });
  return cards.slice(0, 3);
}

async function organizeSession(session) {
  if (!navigator.onLine) {
    session.status = 'pending';
    await saveSession(session);
    return 'pending';
  }
  try {
    if (!session.transcript?.trim()) {
      if (!session.audio) throw new Error('这次录音没有保存成功，请重新试一次。');
      session.status = 'transcribing';
      await saveSession(session);
      const transcript = await transcribeAudio(session.audio);
      session.transcript = transcript;
      await saveSession(session);
    }
    const response = await fetch('/api/organize', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript: session.transcript }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '整理服务暂时不可用，请稍后重试。');
    if (payload.riskLevel === 'urgent') {
      session.status = 'urgent';
      await saveSession(session);
      return 'urgent';
    }
    session.cards = payload.cards;
    session.status = 'ready';
    await saveSession(session);
    return 'ready';
  } catch (error) {
    session.status = 'needs-ai';
    session.error = error.message;
    await saveSession(session);
    return 'needs-ai';
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('录音读取失败，请重试。'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(blob);
  });
}

async function transcribeAudio(audio) {
  const audioData = await blobToBase64(audio);
  const response = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ audioData, mimeType: audio.type }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.transcript?.trim()) throw new Error(payload.error || '语音转写暂时不可用，请稍后重试。');
  return payload.transcript.trim();
}

function startPracticeFlow(session) {
  session.confirmed = true;
  session.practiceStartedAt = new Date().toISOString();
  const job = organizeSession(session);
  organizationJobs.set(session.id, job);
  job.then(status => {
    if (status === 'urgent' && document.querySelector('.practice')) urgentScreen(session);
  });
  job.finally(() => organizationJobs.delete(session.id));
  practice(session);
}

async function processSession(session) {
  processing();
  const status = await organizeSession(session);
  if (status === 'ready') return result(session);
  if (status === 'urgent') return urgentScreen(session);
  if (status === 'needs-transcript') return transcriptionNeeded(session);
  if (status === 'pending') return pendingScreen(session);
  return organizeFailure(session);
}

function transcriptionNeeded() {
  show(`<section class="screen center"><button class="icon-button" id="back" aria-label="返回">${icon('back')}</button><h2 class="recording-title">声音已经留在这里。</h2><p class="recording-hint">当前浏览器没有提供可用的语音转写，因此还不能可靠整理。录音已保存，你可以换用支持语音转写的浏览器后再试。</p><div class="record-actions"><button class="secondary" id="to-history">回到历史回顾</button></div></section>`);
  document.querySelector('#back').onclick = history;
  document.querySelector('#to-history').onclick = history;
}

function organizeFailure(session) {
  show(`<section class="screen center"><button class="icon-button" id="back" aria-label="返回">${icon('back')}</button><h2 class="recording-title">先替你留好了。</h2><p class="recording-hint">${escapeHtml(session.error || '整理服务暂时不可用，请稍后重试。')}</p><div class="record-actions"><button class="primary" id="retry">再试一次</button><button class="secondary" id="to-history">回到历史回顾</button></div></section>`);
  document.querySelector('#back').onclick = history;
  document.querySelector('#retry').onclick = () => processSession(session);
  document.querySelector('#to-history').onclick = history;
}

function urgentScreen(session) {
  stopAmbientMusic();
  show(`<section class="screen center"><h2 class="recording-title">请先不要一个人承受。</h2><p class="recording-hint">如果你正担心自己或他人的安全，请立即联系当地紧急服务、可信任的人，或专业心理/医疗支持。这个工具不能提供紧急援助。</p><div class="record-actions"><button class="primary" id="to-history">回到历史回顾</button><button class="danger" id="remove">删除这次记录</button></div></section>`);
  document.querySelector('#to-history').onclick = history;
  document.querySelector('#remove').onclick = async () => { await deleteSession(session.id); home(); };
}

async function startRecording() {
  recordingScreen();
  try {
    recordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    submissionFinalized = false;
    recorder = new MediaRecorder(recordStream);
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = finalizeRecordingStop;
    recorder.start();
    recordingStartedAt = Date.now();
    timerId = setInterval(updateTimer, 300);
  } catch (error) {
    const warning = document.querySelector('#record-warning');
    warning.innerHTML = `<div class="record-warning">需要麦克风权限才能记录。请在浏览器设置中开启后再试。</div>`;
    document.querySelector('#finish-recording').disabled = true;
  }
}

function updateTimer() {
  const elapsed = Math.floor((Date.now() - recordingStartedAt) / 1000);
  const timer = document.querySelector('#timer');
  if (timer) timer.textContent = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
}

function finishRecording() {
  if (!recorder || recorder.state === 'inactive') return;
  clearInterval(timerId);
  document.querySelector('#finish-recording').disabled = true;
  recorder.stop();
  recordStream?.getTracks().forEach(track => track.stop());
}

async function finalizeRecordingStop() {
  if (submissionFinalized) return;
  submissionFinalized = true;
  const session = {
    id: uid(), createdAt: new Date().toISOString(), transcript: '',
    audio: new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }), cards: [],
    status: navigator.onLine ? 'processing' : 'pending', confirmed: false,
  };
  await saveSession(session);
  startPracticeFlow(session);
}

function cancelRecording() {
  clearInterval(timerId);
  if (recorder && recorder.state !== 'inactive') recorder.onstop = null, recorder.stop();
  recordStream?.getTracks().forEach(track => track.stop());
  home();
}

window.addEventListener('online', () => document.querySelector('.history') && history());
home();
