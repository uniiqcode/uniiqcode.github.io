// 居酒屋メニューの翻訳(docs/izakaya-menu.md)
import { buildPrompt } from './prompt.js?v=3';
import { GOATCOUNTER, FEEDBACK_URL } from './config.js?v=1';
import { UI } from './i18n.js?v=6';

const $ = (id) => document.getElementById(id);
const MAX_EDGE = 2400; // 手書きの小さい字が読める大きさを保ちつつ、送る容量を抑える

// 画像の言語: [コード, その言語での名前, プロンプトに入れる英語名]
const TARGETS = [
  ['en', 'English', 'English'],
  ['zh-Hans', '简体中文', 'Simplified Chinese'],
  ['zh-Hant', '繁體中文', 'Traditional Chinese'],
  ['ko', '한국어', 'Korean'],
  ['th', 'ไทย', 'Thai'],
  ['vi', 'Tiếng Việt', 'Vietnamese'],
  ['id', 'Bahasa Indonesia', 'Indonesian'],
  ['fr', 'Français', 'French'],
  ['de', 'Deutsch', 'German'],
  ['es', 'Español', 'Spanish'],
  ['it', 'Italiano', 'Italian'],
  ['pt', 'Português', 'Portuguese'],
  ['ru', 'Русский', 'Russian'],
  ['ja', '日本語', 'Japanese'], // お店の人の確認用。最初から選ばれることはない
];
// 選べるAI。共有先はページから指定できないので、案内の文言と「開く」ボタンの行き先に使う
const AI = {
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/app' },
};
const englishName = {};

// 端末の言語コードを、このページで使うコードにそろえる(zh-TW → zh-Hant など)
function normalize(tag) {
  const t = String(tag || 'en').toLowerCase();
  if (t.startsWith('zh')) return /hant|tw|hk|mo/.test(t) ? 'zh-Hant' : 'zh-Hans';
  return t.split('-')[0];
}

const device = normalize((navigator.languages && navigator.languages[0]) || navigator.language);

// 一覧に無い言語のスマホなら、その言語を足す
if (!TARGETS.some(([c]) => c === device)) {
  try {
    const en = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(device);
    const own = new Intl.DisplayNames([device], { type: 'language' }).of(device);
    if (en) TARGETS.push([device, own, en]);
  } catch { /* 名前が分からない言語は足さない(英語になる) */ }
}
TARGETS.forEach(([code, name, en]) => {
  englishName[code] = en;
  $('target').add(new Option(name, code));
});
Object.entries(UI).forEach(([code, t]) => $('uiLang').add(new Option(t.name, code)));

let ui = UI[device] ? device : 'en';
let targetChosen = false;
let photo = null;
let photoUrl = '';
let statusKey = '';

const has = (code) => TARGETS.some(([c]) => c === code);
// その言語のスマホで最初に選ぶ画像の言語。日本語のスマホは英語にする
const firstTarget = (code) => (code !== 'ja' && has(code) ? code : 'en');
const ai = () => AI[document.querySelector('[name=ai]:checked').value];
const t = (key) => UI[ui][key].replaceAll('{ai}', ai().name);
const prompt = () => {
  // 画面が英語でも、スマホの言語が分かっていれば報告はその言語で書かせる
  const report = ui === 'en' && has(device) ? device : ui;
  const target = $('target').value;
  return buildPrompt({
    target: englishName[target],
    report: englishName[report],
    notice: UI[target]?.notice,
    staff: $('staff').checked,
  });
};

function setStatus(key) {
  statusKey = key;
  $('status').textContent = key ? t(key) : '';
}

function render() {
  document.documentElement.lang = ui;
  document.title = `${t('title')}｜Uniiqcode`;
  $('uiLang').value = ui;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $('target').querySelector('[value=ja]').textContent = t('targetJa');
  $('staffRow').hidden = $('target').value === 'ja'; // 日本語だけを作る時は要らない
  $('open').href = ai().url;
  setStatus(statusKey);
}

// 縮小してJPEGにする。読めない形式なら元のファイルをそのまま使う
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    return blob ? new File([blob], 'menu.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let pickId = 0;
async function onPick(e) {
  const file = e.target.files[0];
  e.target.value = ''; // 同じ写真を選び直せるようにする
  if (!file) return;
  const id = ++pickId;
  $('share').disabled = true;
  // 共有はタップの直後でないと断られるので、縮小は写真を選んだ時に済ませておく
  const ready = await shrink(file);
  if (id !== pickId) return; // 先に選んだ写真の処理が後から終わった
  photo = ready;
  URL.revokeObjectURL(photoUrl);
  photoUrl = URL.createObjectURL(photo);
  $('preview').src = photoUrl;
  $('preview').hidden = false;
  $('save').href = photoUrl;
  $('save').download = photo.name;
  $('save').hidden = false;
  $('share').disabled = false;
  setStatus('');
}

// 共有画面を開く前に終わるよう、同期で動くコピーを先に試す
function copySync(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.readOnly = true;
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* 下のclipboardに任せる */ }
  ta.remove();
  return ok;
}
async function copy(text) {
  if (copySync(text)) return true;
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// 訪問者数と、共有・開くボタンの利用回数を数える(GoatCounter)。設定が空なら何もしない
function count(action) {
  const ai = document.querySelector('[name=ai]:checked').value;
  window.goatcounter?.count?.({ path: `izakaya-menu-${action}-${ai}`, title: `izakaya-menu ${action} ${ai}`, event: true });
}
if (GOATCOUNTER) {
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.dataset.goatcounter = `${GOATCOUNTER}/count`;
  document.head.append(s);
  $('countNote').hidden = false;
}
if (FEEDBACK_URL) {
  $('feedback').href = FEEDBACK_URL;
  $('feedback').hidden = false;
}

async function share() {
  const text = prompt();
  const copied = copy(text); // 写真しか届かないアプリのために、必ずコピーもしておく
  const both = { files: [photo], text };
  const data = navigator.canShare?.(both) ? both : { files: [photo] };
  if (!navigator.canShare?.(data)) {
    setStatus(await copied ? 'noShare' : 'copyFailed');
    return;
  }
  try {
    await navigator.share(data);
    count('share');
    setStatus(await copied ? 'shared' : 'copyFailed');
  } catch (err) {
    if (err.name !== 'AbortError') setStatus(await copied ? 'noShare' : 'copyFailed');
  }
}

$('camera').addEventListener('change', onPick);
$('album').addEventListener('change', onPick);
$('share').addEventListener('click', share);
$('copy').addEventListener('click', async () => setStatus(await copy(prompt()) ? 'copied' : 'copyFailed'));
$('open').addEventListener('click', () => { copySync(prompt()); count('open'); }); // 開いた先ですぐ貼り付けられるように
document.querySelectorAll('[name=ai]').forEach((el) => el.addEventListener('change', () => {
  try { localStorage.setItem('izakaya-menu-ai', el.value); } catch { /* 覚えられなくても使える */ }
  statusKey = '';
  render();
}));
$('target').addEventListener('change', () => { targetChosen = true; render(); });
$('uiLang').addEventListener('change', (e) => {
  ui = e.target.value;
  if (!targetChosen) $('target').value = firstTarget(ui);
  render();
});

try { // 前に選んだAIに戻す
  const saved = localStorage.getItem('izakaya-menu-ai');
  if (AI[saved]) document.querySelector(`[name=ai][value=${saved}]`).checked = true;
} catch { /* 覚えられない設定なら ChatGPT から始める */ }
$('target').value = firstTarget(device);
render();
// ホーム画面の案内(共通の部品)に無い言語は英語にする。指定しないと日本語になる
$('homeGuide').dataset.lang = /^(ja|ko|zh)/.test(ui) ? ui : 'en';
