// src/utils/helpers.js
// NOTE: content scriptsではES modulesが使えないため、グローバル関数として定義する。

// 現在表示中の会話IDをURLから取得
function getConversationIdFromUrl() {
  const match = location.pathname.match(/\/chat\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

// サイドバーの<a>タグのhrefから会話IDを取得
function getConversationIdFromAnchor(anchorEl) {
  const match = anchorEl?.href?.match(/\/chat\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

// XSS防止のHTMLエスケープ（innerHTMLで文字列を挿入する箇所に必須）
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// フォルダIDを生成: "f_" + タイムスタンプ + ランダム4文字
function generateFolderId() {
  return `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

// デバウンス: ms後に実行する（MutationObserver用）
function debounce(fn, ms) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), ms);
  };
}
