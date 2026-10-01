import { strToU8 } from 'fflate'

export function buildIndexHtml(embeddedMetadata: string): Uint8Array {
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Synthesis Cache Export</title>
<style>
  :root{color-scheme:dark light}
  body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;background:#0f172a;color:#e2e8f0}
  h1{font-size:1.25rem}
  .entry{border:1px solid #334155;border-radius:12px;padding:1rem;margin:1rem 0;background:#1e293b}
  .segment-text{margin:.5rem 0;padding:.5rem .75rem;border-left:3px solid #38bdf8;background:#0f172a;border-radius:4px;white-space:pre-wrap;word-break:break-word}
  .audio-row{display:flex;align-items:center;gap:.75rem;margin:.5rem 0}
  .audio-row audio{flex:1;min-width:0}
  .muted{color:#94a3b8;font-size:.85em}
  .sentences,.words{list-style:none;padding:0;margin:.25rem 0;display:flex;flex-wrap:wrap;gap:.35rem}
  .sentences li,.words li{border:1px solid #334155;border-radius:8px;padding:.25rem .4rem;background:#0f172a;display:flex;gap:.35rem;align-items:center}
  .sentences li{flex:1 1 280px}
  .loading,.error{border:1px solid #334155;border-radius:12px;padding:1rem;background:#1e293b}
  .error{border-color:#b91c1c;color:#fecaca}
  button{cursor:pointer;border:1px solid #475569;background:#334155;color:#e2e8f0;border-radius:6px;padding:.15rem .4rem}
  button.playing{background:#0ea5e9;border-color:#0ea5e9}
  .idx{color:#94a3b8;font-size:.8em}
  .text{white-space:pre-wrap;word-break:break-word}
  a{color:#38bdf8}
</style>
<h1>Synthesis Cache</h1>
<p class="muted">Click ▶ on any sentence or word to play exactly its metadata time span from the exported segment audio (<code>at → end_at</code>). Segments load from the JSON files in this folder.</p>
<div id="status" class="loading">Loading export data...</div>
<div id="entries"></div>
<script id="embedded-metadata" type="application/json">${embeddedMetadata}</script>
<script>
(function(){
  var metadataByEntry = [];
  var audios = [];
  var statusEl = document.getElementById('status');
  var entriesEl = document.getElementById('entries');
  let audioCtx = null;
  let decodedBuffers = {};
  let currentSource = null;
  let currentBtn = null;
  let playGeneration = 0;

  function getCtx(){
    if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  function escapeHtml(value){
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setStatus(text, isError){
    if(!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = isError ? 'error' : 'loading';
  }

  function clearStatus(){
    if(statusEl) statusEl.remove();
    statusEl = null;
  }

  function clearPlaying(){
    if(currentBtn) currentBtn.classList.remove('playing');
    currentBtn = null;
  }
  function stopActive(){
    playGeneration++;
    if(currentSource){ try{ currentSource.stop(); }catch(_e){} currentSource = null; }
    clearPlaying();
  }

  function base64ToBytes(value){
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for(var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function ensureBuffer(entryIdx){
    if(decodedBuffers[entryIdx]) return decodedBuffers[entryIdx];
    var entry = metadataByEntry[entryIdx];
    if(!entry || !entry.audio_base64) throw new Error('missing audio');
    var bytes = base64ToBytes(entry.audio_base64);
    var ctx = getCtx();
    var decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
    decodedBuffers[entryIdx] = decoded;
    return decoded;
  }

  function renderEntry(entry, idx){
    return '<section class="entry" data-entry="' + idx + '">' +
      '<h2>Segment ' + (idx + 1) + ' · <code>' + escapeHtml(entry.slug) + '</code> <span class="muted">' + escapeHtml(entry.voice_id) + '</span></h2>' +
      '<blockquote class="segment-text">' + escapeHtml(entry.text) + '</blockquote>' +
      '<div class="audio-row"><span class="label">Full</span><audio controls preload="none" src="' + encodeURI(entry.audio_filename) + '"></audio><a download href="' + encodeURI(entry.audio_filename) + '">Download</a></div>' +
      '<div class="breakdown">' +
      '<h3>Sentences (' + entry.sentence_boundaries.length + ')</h3>' +
      '<ul class="sentences">' + entry.sentence_boundaries.map(function(s, si){
        return '<li><button data-entry="' + idx + '" data-kind="sentence" data-idx="' + si + '" data-play-at="' + (s.play_at ?? s.at) + '" data-play-end="' + (s.play_end ?? s.end_at) + '">▶</button> <span class="idx">S' + (si + 1) + '</span> <span class="text">' + escapeHtml(s.text) + '</span></li>';
      }).join('') + '</ul>' +
      '<h3>Words (' + entry.word_boundaries.length + ')</h3>' +
      '<ul class="words">' + entry.word_boundaries.map(function(w, wi){
        return '<li><button data-entry="' + idx + '" data-kind="word" data-idx="' + wi + '" data-play-at="' + (w.play_at ?? w.at) + '" data-play-end="' + (w.play_end ?? w.end_at) + '">▶</button> <span class="idx">W' + (wi + 1) + '</span> <span class="text">' + escapeHtml(w.text) + '</span></li>';
      }).join('') + '</ul>' +
      '</div></section>';
  }

  async function init(){
    try{
      var embedded = document.getElementById('embedded-metadata');
      var parsed = JSON.parse((embedded && embedded.textContent) || 'null');
      metadataByEntry = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
      if(metadataByEntry.length === 0){
        setStatus('No exported segment metadata.', false);
        return;
      }
      entriesEl.innerHTML = metadataByEntry.map(function(entry, idx){ return renderEntry(entry, idx); }).join('');
      audios = Array.from(document.querySelectorAll('.entry audio'));
      audios.forEach(function(a){ a.preload = 'auto'; try{ a.load(); }catch(_e){} });
      document.querySelector('h1').textContent = 'Synthesis Cache — ' + metadataByEntry.length + ' segment(s)';
      clearStatus();
    }catch(error){
      console.error(error);
      setStatus('Failed to load embedded segment metadata.', true);
    }
  }

  async function playSlice(entryIdx, playAt, playEnd, btn){
    if(currentBtn === btn){ stopActive(); return; }
    stopActive();
    const generation = playGeneration;
    audios.forEach(function(a){ try{ a.pause(); }catch(_e){} });
    currentBtn = btn;
    btn.classList.add('playing');
    var ctx = getCtx();
    if(ctx.state === 'suspended') await ctx.resume().catch(function(){});
    var buf;
    try{
      buf = await ensureBuffer(entryIdx);
    }catch(_e){
      clearPlaying();
      return;
    }
    if(generation !== playGeneration || currentBtn !== btn) return;
    var clampedAt = Math.max(0, Math.min(playAt, buf.duration - 0.01));
    var clampedDur = Math.min(Math.max(0, playEnd - clampedAt), Math.max(0, buf.duration - clampedAt));
    if(clampedDur <= 0.005){ clearPlaying(); return; }
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var gain = ctx.createGain();
    gain.gain.value = 1;
    src.connect(gain).connect(ctx.destination);
    currentSource = src;
    src.onended = function(){ if(currentSource === src){ clearPlaying(); currentSource = null; } };
    var startTime = ctx.currentTime + 0.015;
    var fade = 0.01;
    if(clampedDur > fade*2){
      gain.gain.setValueAtTime(1, startTime);
      gain.gain.linearRampToValueAtTime(1, startTime + clampedDur - fade);
      gain.gain.linearRampToValueAtTime(0, startTime + clampedDur);
    }
    try{ src.start(startTime, clampedAt, clampedDur); }catch(_e){ clearPlaying(); currentSource=null; }
  }

  document.addEventListener('click', function(e){
    var btn = e.target.closest('button[data-play-at]');
    if(!btn) return;
    var entryIdx = parseInt(btn.getAttribute('data-entry'),10);
    var at = parseFloat(btn.getAttribute('data-play-at'));
    var end = parseFloat(btn.getAttribute('data-play-end'));
    playSlice(entryIdx, at, end, btn);
  });
  document.addEventListener('click', function unlock(){ try{ getCtx().resume(); }catch(_e){} document.removeEventListener('click', unlock); }, {once:true});
  document.addEventListener('touchend', function unlock2(){ try{ getCtx().resume(); }catch(_e){} document.removeEventListener('touchend', unlock2); }, {once:true});
  document.addEventListener('play', function(e){
    if(e.target && e.target.tagName === 'AUDIO' && currentSource){
      try{ currentSource.stop(); }catch(_e){}
      currentSource = null;
      clearPlaying();
    }
  }, true);
  init();
})();
<\/script>
</html>`
  return strToU8(html)
}
