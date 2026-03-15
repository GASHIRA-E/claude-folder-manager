// src/background/background.js
// Service Worker。chrome.contextMenus APIで右クリックメニューを管理する。
// NOTE: windowやdocumentは存在しない。グローバル変数はService Worker再起動で消えるため
//       ステートは常にchrome.storage.localから読む。

const PARENT_MENU_ID = 'cfm-move-to-folder';

// 拡張機能インストール時・更新時の初期化
chrome.runtime.onInstalled.addListener(() => {
  // 既存メニューをクリアして再作成（重複防止）
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: PARENT_MENU_ID,
      title: 'フォルダへ移動',
      contexts: ['link'],
      documentUrlPatterns: ['https://claude.ai/*'],
    });
  });
});

// content scriptからのメッセージを受信
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'UPDATE_CONTEXT_MENU') {
    updateContextMenuFolders(message.folders)
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // 非同期レスポンスのためtrueを返す
  }
});

// コンテキストメニューがクリックされたとき
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;

  const menuItemId = info.menuItemId;

  // フォルダへの割り当て: "cfm-folder:{folderId}"
  if (!menuItemId.startsWith('cfm-folder:')) return;

  const rawFolderId = menuItemId.slice('cfm-folder:'.length);
  const folderId = rawFolderId === '__unclassified__' ? null : rawFolderId;

  // linkUrlから会話IDを抽出
  const match = info.linkUrl?.match(/\/chat\/([a-zA-Z0-9-]+)/);
  if (!match) return;
  const convId = match[1];

  chrome.tabs.sendMessage(
    tab.id,
    {
      type: 'ASSIGN_CONVERSATION',
      conversationId: convId,
      folderId: folderId,
    },
    () => {
      if (chrome.runtime.lastError) {
        console.warn('[CFM BG] Content script not ready:', chrome.runtime.lastError.message);
      }
    }
  );
});

/**
 * フォルダ一覧をもとにコンテキストメニューのサブメニューを更新する
 * @param {Array} folders - フォルダオブジェクトの配列
 */
function updateContextMenuFolders(folders) {
  return new Promise((resolve, reject) => {
    // 既存のメニューをすべて削除して再作成
    chrome.contextMenus.removeAll(() => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      // 親メニューを再作成
      chrome.contextMenus.create({
        id: PARENT_MENU_ID,
        title: 'フォルダへ移動',
        contexts: ['link'],
        documentUrlPatterns: ['https://claude.ai/*'],
      });

      // 各フォルダをサブメニューとして追加（最大10件）
      const displayFolders = folders.slice(0, 10);
      for (const folder of displayFolders) {
        // "cfm-folder:{folderId}" 形式のメニューID
        chrome.contextMenus.create({
          id: `cfm-folder:${folder.id}`,
          parentId: PARENT_MENU_ID,
          title: folder.name,
          contexts: ['link'],
          documentUrlPatterns: ['https://claude.ai/*'],
        });
      }

      // セパレータと「未分類に戻す」
      if (displayFolders.length > 0) {
        chrome.contextMenus.create({
          id: 'cfm-separator',
          parentId: PARENT_MENU_ID,
          type: 'separator',
          contexts: ['link'],
          documentUrlPatterns: ['https://claude.ai/*'],
        });
      }

      chrome.contextMenus.create({
        id: 'cfm-folder:__unclassified__',
        parentId: PARENT_MENU_ID,
        title: '未分類に戻す',
        contexts: ['link'],
        documentUrlPatterns: ['https://claude.ai/*'],
      });

      resolve();
    });
  });
}
