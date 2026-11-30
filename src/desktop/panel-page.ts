/** Página do painel (uma só, sem arquivos externos). Fala com /api/* do próprio painel. */
export const PANEL_PAGE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Figurinhas com Som</title>
<style>
  :root{--bg:#f3f5f4;--card:#fff;--ink:#17211e;--muted:#5d6b66;--line:#dfe5e2;--brand:#107a63;--brand-ink:#fff;
    --ok:#137a3f;--warn:#9a5b00;--bad:#b42318;--soft:#eaf4f1;--radius:16px}
  @media (prefers-color-scheme:dark){:root{--bg:#0f1513;--card:#17201d;--ink:#e7eeeb;--muted:#9aaba4;--line:#26332e;
    --brand:#2fb393;--brand-ink:#06231c;--ok:#4cc27b;--warn:#e0a640;--bad:#f07167;--soft:#1c2a26}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  main{max-width:760px;margin:0 auto;padding:28px 18px 48px}
  header{display:flex;align-items:center;gap:14px;margin-bottom:22px}
  header h1{font-size:22px;margin:0;flex:1}
  .pill{font-size:14px;font-weight:600;padding:5px 12px;border-radius:999px;background:var(--soft);color:var(--muted);white-space:nowrap}
  .pill.ok{color:var(--ok)} .pill.warn{color:var(--warn)} .pill.bad{color:var(--bad)}
  section{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:22px;margin-bottom:16px}
  h2{font-size:17px;margin:0 0 12px}
  p{margin:0 0 10px} .muted{color:var(--muted)}
  .status{display:grid;gap:18px;grid-template-columns:1fr}
  .status.with-qr{grid-template-columns:auto 1fr;align-items:center}
  @media (max-width:620px){.status.with-qr{grid-template-columns:1fr}}
  #qr{background:#fff;border-radius:12px;padding:12px;width:272px;height:272px;display:grid;place-items:center;color:#5d6b66}
  #qr svg{width:248px;height:248px;display:block}
  .big{font-size:20px;font-weight:650;margin-bottom:6px}
  ol,ul{margin:6px 0 0;padding-left:22px} li{margin:4px 0}
  code{background:var(--soft);padding:1px 6px;border-radius:6px;font-size:.95em}
  label{display:block;font-weight:600;margin:14px 0 6px}
  label .muted{font-weight:400}
  input[type=text],textarea{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
  textarea{min-height:84px;resize:vertical}
  input:focus,textarea:focus,button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
  .choice{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin:8px 0;cursor:pointer}
  .choice input{margin-top:5px}
  .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:16px}
  button{font:inherit;font-weight:600;border-radius:10px;padding:10px 16px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
  button.primary{background:var(--brand);border-color:var(--brand);color:var(--brand-ink)}
  button.danger{color:var(--bad)}
  button:disabled{opacity:.55;cursor:default}
  .saved{color:var(--ok);font-weight:600}
  #logs{font:13px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--bg);border-radius:10px;padding:12px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-word;margin:0}
  .spinner{width:22px;height:22px;border:3px solid var(--line);border-top-color:var(--brand);border-radius:50%;animation:spin 1s linear infinite;display:inline-block;vertical-align:-5px;margin-right:10px}
  @keyframes spin{to{transform:rotate(360deg)}}
  footer{display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end}
  [hidden]{display:none!important}
</style></head>
<body><main>
<header>
  <svg width="44" height="44" viewBox="0 0 64 64" aria-hidden="true"><rect x="2" y="2" width="60" height="60" rx="15" fill="#107a63"/>
    <path d="M14 22a6 6 0 0 1 6-6h21a6 6 0 0 1 6 6v15L35 49H20a6 6 0 0 1-6-6z" fill="#fff"/><path d="M35 49V37h12z" fill="#cce4dd"/>
    <path d="M44 11a12 12 0 0 1 9 9M44 4a19 19 0 0 1 16 16" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/></svg>
  <h1>Figurinhas com Som</h1>
  <span id="pill" class="pill">Ligando…</span>
</header>

<section aria-live="polite"><div id="status" class="status"><p><span class="spinner"></span>Ligando o bot…</p></div></section>

<section>
  <h2>Configurações</h2>
  <form id="form">
    <label for="packName">Nome que aparece na figurinha</label>
    <input type="text" id="packName" maxlength="60" placeholder="Figurinhas com Som">
    <label for="publisher">Autor <span class="muted">(opcional)</span></label>
    <input type="text" id="publisher" maxlength="60" placeholder="Ex.: @seu.perfil">
    <label>Quem pode usar o bot</label>
    <label class="choice"><input type="radio" name="who" value="all"> <span>Qualquer pessoa que mandar mensagem</span></label>
    <label class="choice"><input type="radio" name="who" value="some"> <span>Só estes números</span></label>
    <textarea id="numbers" placeholder="Um por linha, com 55 e o DDD. Ex.: 5511999998888" hidden></textarea>
    <label class="choice" id="autoStartRow" hidden><input type="checkbox" id="autoStart"> <span>Ligar o bot junto com o computador</span></label>
    <div class="row"><button class="primary" type="submit">Salvar</button><span id="saved" class="saved" hidden>Salvo! O bot está reiniciando.</span></div>
  </form>
</section>

<section>
  <h2>O que o bot está fazendo</h2>
  <pre id="logs">Nada ainda.</pre>
</section>

<footer>
  <button id="relink">Trocar de número</button>
  <button id="quit" class="danger">Desligar o bot</button>
</footer>
</main>
<script>
const $ = id => document.getElementById(id);
let current = '', filled = false, quitting = false;

const HOW_TO = '<p class="muted">Como usar, mandando mensagem para o número do bot:</p><ul>' +
  '<li>Vídeo com a legenda <code>!som</code>: figurinha que toca o som do vídeo.</li>' +
  '<li>Foto ou GIF com <code>!som</code> e depois um áudio: junta os dois.</li>' +
  '<li><code>!som</code> com um link do TikTok, Instagram ou YouTube.</li>' +
  '<li><code>!fig</code>: figurinha comum, sem som. <code>!ajuda</code> mostra tudo.</li></ul>';

const VIEWS = {
  starting: ['', 'Ligando…', '<p><span class="spinner"></span>Ligando o bot…</p>'],
  qr: ['warn', 'Falta conectar', '<div id="qr">Gerando QR…</div><div><p class="big">Conecte o número do bot</p><ol>' +
    '<li>No celular que vai ser o bot, abra o WhatsApp.</li>' +
    '<li>Toque em <b>Configurações</b> › <b>Aparelhos conectados</b> › <b>Conectar um aparelho</b>.</li>' +
    '<li>Aponte a câmera para este QR.</li></ol>' +
    '<p class="muted">O QR muda sozinho a cada ~20 segundos. Dica: use um número separado do seu pessoal.</p></div>'],
  connected: ['ok', 'Funcionando', '<div><p class="big">✅ Pronto! O bot está funcionando.</p>' + HOW_TO +
    '<p class="muted">Deixe este programa aberto (pode fechar esta página). O computador precisa ficar ligado.</p></div>'],
  reconnecting: ['warn', 'Reconectando', '<p><span class="spinner"></span>A conexão caiu. Tentando de novo…</p>'],
  loggedOut: ['bad', 'Desconectado', '<div><p class="big">O celular desconectou o bot.</p><p>Para usar de novo, gere um QR novo e escaneie.</p>' +
    '<div class="row"><button class="primary" data-action="novo-qr">Conectar de novo</button></div></div>'],
  replaced: ['bad', 'Aberto em outro lugar', '<div><p class="big">O bot foi aberto em outro lugar.</p>' +
    '<p>Outra cópia do bot usou esta mesma conexão. Feche a outra e clique abaixo.</p>' +
    '<div class="row"><button class="primary" data-action="reiniciar">Tentar de novo</button></div></div>'],
  forbidden: ['bad', 'Número recusado', '<div><p class="big">O WhatsApp recusou este número.</p>' +
    '<p>O número pode ter sido bloqueado. Dá para conectar outro número.</p>' +
    '<div class="row"><button class="primary" data-action="novo-qr">Conectar outro número</button></div></div>'],
  tools: ['bad', 'Falta o FFmpeg', '<div><p class="big">Falta uma peça para criar as figurinhas (FFmpeg).</p><p id="detail" class="muted"></p>' +
    '<p>Reinstale o programa. Se estiver rodando pelo código, instale o FFmpeg completo.</p></div>'],
  crashed: ['bad', 'Parado', '<div><p class="big">O bot parou várias vezes seguidas.</p><p>Veja o registro abaixo e tente de novo.</p>' +
    '<div class="row"><button class="primary" data-action="reiniciar">Tentar de novo</button></div></div>'],
  stopped: ['', 'Desligado', '<div><p class="big">O bot foi desligado.</p><p class="muted">Pode fechar esta página. Para ligar de novo, abra o programa <b>Figurinhas com Som</b>.</p></div>'],
};

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function show(phase, state) {
  const [tone, label, html] = VIEWS[phase] || VIEWS.starting;
  if (phase !== current) {
    current = phase;
    $('status').className = 'status' + (phase === 'qr' ? ' with-qr' : '');
    $('status').innerHTML = html;
    $('pill').textContent = label;
    $('pill').className = 'pill ' + tone;
    $('relink').hidden = phase === 'stopped';
    $('quit').hidden = phase === 'stopped';
  }
  if (phase === 'qr' && state && state.qrSvg && $('qr').dataset.svg !== state.qrSvg) {
    $('qr').innerHTML = state.qrSvg;   // SVG gerado pelo próprio painel
    $('qr').dataset.svg = state.qrSvg;
  }
  if (phase === 'tools' && $('detail')) $('detail').textContent = (state && state.detail) || '';
}

function fill(state) {
  const c = state.config;
  $('packName').value = c.packName;
  $('publisher').value = c.publisher;
  const some = c.allowedNumbers.length > 0;
  document.querySelector('input[name=who][value=' + (some ? 'some' : 'all') + ']').checked = true;
  $('numbers').value = c.allowedNumbers.join('\\n');
  $('numbers').hidden = !some;
  $('autoStartRow').hidden = state.autoStart === null;
  $('autoStart').checked = !!state.autoStart;
  filled = true;
}

async function tick() {
  if (quitting) return;
  try {
    const res = await fetch('/api/estado', { cache: 'no-store' });
    const state = await res.json();
    show(state.phase, state);
    if (!filled) fill(state);
    const text = state.logs.length ? state.logs.slice().reverse().join('\\n') : 'Nada ainda.';
    if ($('logs').textContent !== text) $('logs').textContent = text;
  } catch {
    if (!quitting) { $('pill').textContent = 'Sem resposta'; $('pill').className = 'pill bad'; }
  }
  setTimeout(tick, 1500);
}

document.querySelectorAll('input[name=who]').forEach(r => r.addEventListener('change', () => {
  $('numbers').hidden = document.querySelector('input[name=who]:checked').value !== 'some';
}));

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  const some = document.querySelector('input[name=who]:checked').value === 'some';
  const numbers = some ? $('numbers').value.split(/[\\s,;]+/).map(n => n.replace(/\\D/g, '')).filter(Boolean) : [];
  if (some && !numbers.length) { alert('Escreva pelo menos um número, ou escolha "Qualquer pessoa".'); return; }
  const button = event.submitter; button.disabled = true;
  try {
    const state = await post('/api/config', { packName: $('packName').value, publisher: $('publisher').value,
      allowedNumbers: numbers, autoStart: $('autoStart').checked });
    fill(state);
    $('saved').hidden = false; setTimeout(() => { $('saved').hidden = true; }, 4000);
  } catch { alert('Não consegui salvar. Tente de novo.'); }
  button.disabled = false;
});

document.addEventListener('click', async event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action) { event.target.disabled = true; await post('/api/' + action).catch(() => {}); current = ''; }
});

$('relink').addEventListener('click', async () => {
  if (!confirm('Desconectar o número atual e mostrar um QR novo?')) return;
  await post('/api/novo-qr').catch(() => {}); current = '';
});

$('quit').addEventListener('click', async () => {
  if (!confirm('Desligar o bot? Ele para de responder até você abrir o programa de novo.')) return;
  quitting = true;
  show('stopped');
  await post('/api/desligar').catch(() => {});
});

tick();
</script></body></html>`;
