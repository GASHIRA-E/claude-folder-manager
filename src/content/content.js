// src/content/content.js
// メインのエントリーポイント。manifest.jsonのjs配列の最後にロードされる。
// 依存: constants.js, helpers.js, storage.js, dom-observer.js,
//       context-menu.js, sidebar-injector.js（先にロードされていること）

(async function init() {
  'use strict';

  const injector = new SidebarInjector();
  const observer = new DomObserver(
    // サイドバーが見つかったとき
    async (sidebar) => {
      try {
        await injector.inject(sidebar);
        // バックグラウンドのコンテキストメニューを最新フォルダで更新
        const folders = await Storage.getFolders();
        chrome.runtime.sendMessage({ type: 'UPDATE_CONTEXT_MENU', folders }).catch(() => {});
      } catch (err) {
        console.warn('[CFM] サイドバーへの注入に失敗しました:', err);
      }
    },
    // 会話リストが更新されたとき
    async () => {
      try {
        await injector.render();
      } catch (err) {
        console.warn('[CFM] UIの再描画に失敗しました:', err);
      }
    }
  );

  observer.start();

  // バックグラウンド（Service Worker）からのメッセージを受信
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      try {
        if (message.type === 'ASSIGN_CONVERSATION') {
          // 右クリックメニューからのフォルダ割り当て
          await Storage.assignConversation(message.conversationId, message.folderId);
          await injector.render();
          // コンテキストメニューも更新
          const folders = await Storage.getFolders();
          chrome.runtime.sendMessage({ type: 'UPDATE_CONTEXT_MENU', folders }).catch(() => {});
          sendResponse({ success: true });
        } else if (message.type === 'REFRESH_UI') {
          // 外部からのUI更新要求（popup等）
          await injector.render();
          sendResponse({ success: true });
        }
      } catch (err) {
        console.error('[CFM] メッセージ処理に失敗しました:', err);
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // 非同期レスポンスのためtrueを返す
  });
})();
