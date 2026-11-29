/**
 * どれ払い？ リクエスト受付（Google Apps Script）
 * スプレッドシートの「拡張機能 → Apps Script」に貼り付けて、ウェブアプリとしてデプロイします。
 * アプリから送られたリクエストを「リクエスト」シートに1行ずつ追加します。
 */
const SHEET_NAME = 'リクエスト';
const KINDS = ['お店', '支払い方法', '情報の間違い'];
const LIMIT_PER_10MIN = 30;  // いたずら対策：10分間に受け付ける最大件数

function doPost(e) {
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (p.website) return out({ ok: true });  // ボット対策のダミー項目に入力があれば黙って捨てる

    const kind = String(p.kind || '');
    const name = String(p.name || '').trim().slice(0, 100);
    const memo = String(p.memo || '').trim().slice(0, 300);
    if (!KINDS.includes(kind) || !name) return out({ ok: false, error: 'invalid' });

    const cache = CacheService.getScriptCache();
    const count = Number(cache.get('count') || 0);
    if (count >= LIMIT_PER_10MIN) return out({ ok: false, error: 'busy' });
    cache.put('count', String(count + 1), 600);

    const lock = LockService.getScriptLock();
    lock.waitLock(5000);
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
      if (sheet.getLastRow() === 0) sheet.appendRow(['受付日時', '種類', '名前', 'ひとこと', 'アプリ版', '対応状況']);
      sheet.appendRow([new Date(), kind, safe(name), safe(memo), safe(String(p.version || '').slice(0, 20)), '未対応']);
    } finally {
      lock.releaseLock();
    }
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: 'server' });
  }
}

// 「=」などで始まる文字を数式として実行させない
function safe(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// 動作確認用：エディタ上部の関数選択で「testRequest」を選んで「実行」すると、テスト行が1行追加されます
function testRequest() {
  const res = doPost({ postData: { contents: JSON.stringify({ kind: 'お店', name: '（動作確認）', memo: 'エディタから実行。削除してOK', version: 'test' }) } });
  Logger.log(res.getContent());
}
