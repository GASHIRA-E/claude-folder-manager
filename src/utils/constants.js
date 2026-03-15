// src/utils/constants.js
// NOTE: content scriptsではES modulesが使えないため、export/importは使わない。
// すべてグローバルスコープに定義し、manifest.jsonのjs配列のロード順序に依存する。

// ⚠️ Claude.aiのDOMは予告なく変更される可能性がある。
// セレクタはここに集約し、壊れた際の修正箇所を一箇所にする。
const SELECTORS = {
  // サイドバー全体のコンテナ
  // 複数のフォールバックをカンマ区切りで記述
  SIDEBAR: 'nav[aria-label="サイドバー"]',

  // 「最近の項目」の会話リストのコンテナ
  CONVERSATION_LIST_CONTAINER: [
    '[class*="ConversationList"]',
    '[class*="conversationList"]',
    '[class*="recent"]',
    '[class*="Recent"]',
  ].join(', '),

  // 個別の会話アイテム（<a>タグ）
  CONVERSATION_ITEM: 'a[href*="/chat/"]',

  // 会話アイテムからタイトルを取得する子要素
  CONVERSATION_TITLE: 'p, span:not(:empty)',
};

// 注入するUIのルートID（競合防止）
const FOLDER_UI_ROOT_ID = 'claude-folder-manager-root';

// インラインメニューのID
const CONTEXT_MENU_ID = 'claude-folder-context-menu';

// chrome.storage.localのキー
const STORAGE_KEY = 'folderData';

// ストレージのデフォルト値
const DEFAULT_DATA = {
  folders: [],
  assignments: {},
  settings: {
    showUnclassified: true,
    unclassifiedCollapsed: false,
  },
  version: 1,
};
