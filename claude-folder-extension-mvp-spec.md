# Claude.ai フォルダ管理 Chrome拡張 — MVP仕様書

バージョン: 1.0  
対象ブラウザ: Chrome 120+  
Manifest: v3

---

## 1. 概要

Claude.aiのサイドバーにフォルダ管理UIを注入し、会話をフォルダで整理できるようにするChrome拡張機能。会話データはClaude側に残し、フォルダへの割り当て情報のみを`chrome.storage.local`でローカル管理する。

### MVPのスコープ

| 機能 | MVP対象 |
|------|--------|
| フォルダ作成・名前変更・削除 | ✅ |
| 会話のフォルダ割り当て（右クリックメニュー） | ✅ |
| フォルダ内の会話一覧表示 | ✅ |
| フォルダの折りたたみ/展開 | ✅ |
| 未分類会話のセクション | ✅ |
| JSONエクスポート/インポート | ✅ |
| ドラッグ&ドロップ | ❌ Phase 2 |
| フォルダの色分け | ❌ Phase 2 |
| 入れ子フォルダ | ❌ Phase 2 |

---

## 2. ディレクトリ構成

```
claude-folder-extension/
├── manifest.json
├── src/
│   ├── content/
│   │   ├── content.js          # メインのcontent script
│   │   ├── sidebar-injector.js # サイドバーUIの注入・制御
│   │   ├── dom-observer.js     # MutationObserver管理
│   │   └── context-menu.js     # 右クリックメニュー
│   ├── background/
│   │   └── background.js       # Service Worker
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.js
│   │   └── popup.css
│   ├── storage/
│   │   └── storage.js          # chrome.storage操作の抽象化レイヤー
│   └── utils/
│       ├── constants.js
│       └── helpers.js
├── styles/
│   └── injected.css            # サイドバーに注入するCSS
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## 3. manifest.json

```json
{
  "manifest_version": 3,
  "name": "Claude Folder Manager",
  "version": "1.0.0",
  "description": "Claude.aiの会話をフォルダで管理する",
  "permissions": [
    "storage",
    "contextMenus"
  ],
  "host_permissions": [
    "https://claude.ai/*"
  ],
  "background": {
    "service_worker": "src/background/background.js"
  },
  "content_scripts": [
    {
      "matches": ["https://claude.ai/*"],
      "js": [
        "src/utils/constants.js",
        "src/utils/helpers.js",
        "src/storage/storage.js",
        "src/content/dom-observer.js",
        "src/content/context-menu.js",
        "src/content/sidebar-injector.js",
        "src/content/content.js"
      ],
      "css": ["styles/injected.css"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "src/popup/popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  }
}
```

---

## 4. データ構造

### 4.1 chrome.storage.local スキーマ

```typescript
// キー: "folderData"
interface StorageData {
  folders: Folder[];
  assignments: Record<string, string>;  // { [conversationId]: folderId }
  settings: Settings;
  version: number;  // データ移行用: 現在は 1
}

interface Folder {
  id: string;          // "f_" + Date.now() + ランダム4桁
  name: string;        // 最大50文字
  order: number;       // 表示順（0始まり）
  collapsed: boolean;  // 折りたたみ状態
  createdAt: number;   // Unix timestamp (ms)
}

interface Settings {
  showUnclassified: boolean;  // 未分類セクションを表示するか (default: true)
  unclassifiedCollapsed: boolean;  // 未分類セクションの折りたたみ状態
}
```

### 4.2 会話IDの取得方法

Claude.aiのURLとDOM両方から取得する。

```javascript
// 方法1: URLから（現在表示中の会話）
// URL例: https://claude.ai/chat/abc123-def456-...
function getConversationIdFromUrl() {
  const match = location.pathname.match(/\/chat\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

// 方法2: サイドバーのアンカータグhrefから（一覧表示中の会話）
// <a href="/chat/abc123-def456-...">会話タイトル</a>
function getConversationIdFromAnchor(anchorEl) {
  const match = anchorEl?.href?.match(/\/chat\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}
```

---

## 5. DOM調査・ターゲットセレクタ

> ⚠️ 注意: Claude.aiのDOMは予告なく変更される可能性がある。
> セレクタは `constants.js` に集約し、壊れた際の修正箇所を一箇所にする。

### 5.1 調査が必要な要素（実装前にDevToolsで確認すること）

```javascript
// src/utils/constants.js

export const SELECTORS = {
  // サイドバー全体のコンテナ
  // 確認方法: DevTools > Elements でサイドバー部分を検索
  SIDEBAR: 'nav[aria-label*="sidebar"], aside, [data-testid="sidebar"]',

  // 「最近の項目」の会話リストのコンテナ
  // 確認方法: 会話リストの親要素を特定する
  CONVERSATION_LIST_CONTAINER: '[class*="ConversationList"], [class*="recent"]',

  // 個別の会話アイテム（<a>タグが多い）
  // 確認方法: 会話タイトルを含む繰り返し要素
  CONVERSATION_ITEM: 'a[href*="/chat/"]',

  // フォルダUIを注入する位置（会話リストの直前）
  // 確認方法: 会話リストの前に挿入できる兄弟要素の親
  INJECTION_POINT: '[class*="sidebar"] > :first-child',

  // 会話アイテムからタイトルを取得する子要素
  CONVERSATION_TITLE: 'p, span:not(:empty)',
};

// 注入するUIのルートID（競合防止）
export const FOLDER_UI_ROOT_ID = 'claude-folder-manager-root';
export const CONTEXT_MENU_ID = 'claude-folder-context-menu';
```

### 5.2 DOM監視の戦略

```javascript
// src/content/dom-observer.js

class DomObserver {
  constructor(onSidebarReady, onConversationListUpdate) {
    this.onSidebarReady = onSidebarReady;
    this.onConversationListUpdate = onConversationListUpdate;
    this.observer = null;
    this.debounceTimer = null;
  }

  start() {
    // 初期化: すでにDOMが存在する場合
    if (this._findSidebar()) {
      this.onSidebarReady(this._findSidebar());
    }

    // 変更を監視
    this.observer = new MutationObserver((mutations) => {
      // サイドバーが新たに追加された場合
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const sidebar = node.matches?.(SELECTORS.SIDEBAR)
            ? node
            : node.querySelector?.(SELECTORS.SIDEBAR);
          if (sidebar) {
            this.onSidebarReady(sidebar);
          }
        }
      }

      // 会話リストの更新（デバウンス: 300ms）
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.onConversationListUpdate();
      }, 300);
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  stop() {
    this.observer?.disconnect();
    clearTimeout(this.debounceTimer);
  }

  _findSidebar() {
    return document.querySelector(SELECTORS.SIDEBAR);
  }
}
```

---

## 6. ストレージ操作 (storage.js)

```javascript
// src/storage/storage.js

const STORAGE_KEY = 'folderData';

const DEFAULT_DATA = {
  folders: [],
  assignments: {},
  settings: {
    showUnclassified: true,
    unclassifiedCollapsed: false,
  },
  version: 1,
};

export const Storage = {
  async get() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        resolve(result[STORAGE_KEY] ?? DEFAULT_DATA);
      });
    });
  },

  async save(data) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: data }, resolve);
    });
  },

  // フォルダ一覧を取得（order順にソート済み）
  async getFolders() {
    const data = await this.get();
    return [...data.folders].sort((a, b) => a.order - b.order);
  },

  // フォルダを作成して返す
  async createFolder(name) {
    const data = await this.get();
    const folder = {
      id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 50),
      order: data.folders.length,
      collapsed: false,
      createdAt: Date.now(),
    };
    data.folders.push(folder);
    await this.save(data);
    return folder;
  },

  // フォルダ名を更新
  async renameFolder(folderId, newName) {
    const data = await this.get();
    const folder = data.folders.find(f => f.id === folderId);
    if (folder) {
      folder.name = newName.slice(0, 50);
      await this.save(data);
    }
  },

  // フォルダを削除（割り当ても削除）
  async deleteFolder(folderId) {
    const data = await this.get();
    data.folders = data.folders.filter(f => f.id !== folderId);
    // この割り当ては未分類扱いになる
    for (const [convId, fId] of Object.entries(data.assignments)) {
      if (fId === folderId) delete data.assignments[convId];
    }
    await this.save(data);
  },

  // 折りたたみ状態を切り替え
  async toggleFolder(folderId) {
    const data = await this.get();
    const folder = data.folders.find(f => f.id === folderId);
    if (folder) {
      folder.collapsed = !folder.collapsed;
      await this.save(data);
    }
  },

  // 会話をフォルダに割り当て（nullで未分類に）
  async assignConversation(conversationId, folderId) {
    const data = await this.get();
    if (folderId === null) {
      delete data.assignments[conversationId];
    } else {
      data.assignments[conversationId] = folderId;
    }
    await this.save(data);
  },

  // 全データをJSONとしてエクスポート
  async exportJson() {
    const data = await this.get();
    return JSON.stringify(data, null, 2);
  },

  // JSONからインポート（バリデーション付き）
  async importJson(jsonString) {
    let parsed;
    try {
      parsed = JSON.parse(jsonString);
    } catch {
      throw new Error('JSONの形式が正しくありません');
    }

    if (!Array.isArray(parsed.folders) || typeof parsed.assignments !== 'object') {
      throw new Error('データ構造が不正です');
    }

    await this.save({
      ...DEFAULT_DATA,
      ...parsed,
      version: 1,
    });
  },
};
```

---

## 7. サイドバーUI注入 (sidebar-injector.js)

### 7.1 UIコンポーネントの構造

注入するHTMLの構造（実際はJSでDOM生成する）:

```html
<!-- id="claude-folder-manager-root" として挿入 -->
<div id="claude-folder-manager-root">

  <!-- フォルダセクション（各フォルダごと） -->
  <div class="cfm-folder" data-folder-id="f_xxx">
    <div class="cfm-folder-header">
      <button class="cfm-toggle-btn" aria-expanded="true">▾</button>
      <span class="cfm-folder-name">仕事</span>
      <button class="cfm-folder-menu-btn" title="フォルダの操作">⋯</button>
    </div>
    <!-- 折りたたみ可能なコンテンツ -->
    <div class="cfm-folder-content">
      <!-- ここにClaudeの会話アイテム(DOMノード)を移動する -->
      <div class="cfm-conversation-slot" data-conv-id="abc123">
        <!-- 元のaタグをここに移動 or クローン -->
      </div>
    </div>
  </div>

  <!-- 未分類セクション -->
  <div class="cfm-folder cfm-unclassified" data-folder-id="__unclassified__">
    <div class="cfm-folder-header">
      <button class="cfm-toggle-btn">▾</button>
      <span class="cfm-folder-name">未分類</span>
    </div>
    <div class="cfm-folder-content">
      <!-- 割り当てのない会話が入る -->
    </div>
  </div>

</div>
```

### 7.2 会話アイテムの管理戦略

**重要**: ClaudeのDOM会話アイテムをそのまま移動（`appendChild`）するのではなく、
フォルダUIは**独立した表示レイヤー**として実装し、元のリストはCSSで非表示にする。

```javascript
// アプローチ: 元リストを隠してフォルダUIで上書き
// メリット: Claudeの内部Reactの状態を壊さない

class SidebarInjector {
  constructor(sidebar) {
    this.sidebar = sidebar;
    this.root = null;
  }

  // 初回注入
  async inject() {
    // すでに注入済みなら再利用
    this.root = document.getElementById(FOLDER_UI_ROOT_ID);
    if (!this.root) {
      this.root = document.createElement('div');
      this.root.id = FOLDER_UI_ROOT_ID;
      // 会話リストコンテナの直前に挿入
      const listContainer = this.sidebar.querySelector(SELECTORS.CONVERSATION_LIST_CONTAINER);
      if (listContainer) {
        listContainer.style.display = 'none'; // 元リストを非表示
        listContainer.parentNode.insertBefore(this.root, listContainer);
      } else {
        this.sidebar.prepend(this.root);
      }
    }
    await this.render();
  }

  // 状態をもとにUIを再描画
  async render() {
    const data = await Storage.get();
    const conversations = this._getAllConversations(); // DOMから全会話を収集

    this.root.innerHTML = ''; // クリアして再描画

    // フォルダセクションを生成
    const sortedFolders = [...data.folders].sort((a, b) => a.order - b.order);
    for (const folder of sortedFolders) {
      const assignedConvIds = Object.entries(data.assignments)
        .filter(([, fId]) => fId === folder.id)
        .map(([convId]) => convId);
      const folderEl = this._createFolderElement(folder, assignedConvIds, conversations);
      this.root.appendChild(folderEl);
    }

    // 未分類セクション
    if (data.settings.showUnclassified) {
      const unclassifiedIds = conversations
        .map(c => c.id)
        .filter(id => !data.assignments[id]);
      const unclassifiedEl = this._createUnclassifiedElement(
        unclassifiedIds,
        conversations,
        data.settings.unclassifiedCollapsed
      );
      this.root.appendChild(unclassifiedEl);
    }

    // フォルダ追加ボタン
    this.root.appendChild(this._createAddFolderButton());
  }

  // DOMから全会話情報を収集
  _getAllConversations() {
    const anchors = document.querySelectorAll(SELECTORS.CONVERSATION_ITEM);
    return Array.from(anchors).map(anchor => ({
      id: getConversationIdFromAnchor(anchor),
      title: anchor.querySelector(SELECTORS.CONVERSATION_TITLE)?.textContent?.trim() || '無題',
      href: anchor.href,
    })).filter(c => c.id);
  }

  _createFolderElement(folder, assignedConvIds, allConversations) {
    const el = document.createElement('div');
    el.className = 'cfm-folder';
    el.dataset.folderId = folder.id;

    // ヘッダー
    const header = document.createElement('div');
    header.className = 'cfm-folder-header';
    header.innerHTML = `
      <button class="cfm-toggle-btn" aria-expanded="${!folder.collapsed}">
        ${folder.collapsed ? '▸' : '▾'}
      </button>
      <span class="cfm-folder-name">${escapeHtml(folder.name)}</span>
      <span class="cfm-folder-count">${assignedConvIds.length}</span>
      <button class="cfm-folder-menu-btn" title="フォルダの操作" data-folder-id="${folder.id}">⋯</button>
    `;

    // 折りたたみトグル
    header.querySelector('.cfm-toggle-btn').addEventListener('click', async () => {
      await Storage.toggleFolder(folder.id);
      await this.render();
    });

    // フォルダメニュー（名前変更・削除）
    header.querySelector('.cfm-folder-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      showFolderMenu(folder, e.currentTarget, () => this.render());
    });

    el.appendChild(header);

    // コンテンツ
    if (!folder.collapsed) {
      const content = document.createElement('div');
      content.className = 'cfm-folder-content';

      const conversations = allConversations.filter(c => assignedConvIds.includes(c.id));
      if (conversations.length === 0) {
        content.innerHTML = '<p class="cfm-empty-note">会話がありません</p>';
      } else {
        for (const conv of conversations) {
          content.appendChild(this._createConversationItem(conv));
        }
      }
      el.appendChild(content);
    }

    return el;
  }

  _createConversationItem(conv) {
    const item = document.createElement('div');
    item.className = 'cfm-conv-item';
    item.dataset.convId = conv.id;

    const link = document.createElement('a');
    link.href = conv.href;
    link.className = 'cfm-conv-link';
    link.textContent = conv.title;

    // 現在表示中の会話をハイライト
    if (getConversationIdFromUrl() === conv.id) {
      item.classList.add('cfm-conv-active');
    }

    item.appendChild(link);
    return item;
  }

  _createUnclassifiedElement(unclassifiedIds, allConversations, collapsed) {
    // _createFolderElement と同様の構造で、folderId = '__unclassified__'
    // 名前変更・削除ボタンは表示しない
    // ... (実装は_createFolderElementに準ずる)
  }

  _createAddFolderButton() {
    const btn = document.createElement('button');
    btn.className = 'cfm-add-folder-btn';
    btn.textContent = '＋ フォルダを追加';
    btn.addEventListener('click', async () => {
      const name = prompt('フォルダ名を入力してください（最大50文字）:');
      if (name?.trim()) {
        await Storage.createFolder(name.trim());
        await this.render();
      }
    });
    return btn;
  }
}
```

---

## 8. 右クリックコンテキストメニュー (context-menu.js)

Claude.aiのデフォルトメニューに「フォルダへ移動」を追加する（`chrome.contextMenus` APIを使用）。

```javascript
// src/background/background.js (Service Worker側)

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'cfm-move-to-folder',
    title: 'フォルダへ移動',
    contexts: ['link'],
    documentUrlPatterns: ['https://claude.ai/*'],
  });
});

// ここではフォルダIDリストを動的に子メニューとして生成するが、
// Service WorkerからStorageを読んでメニューを更新する
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId.startsWith('cfm-assign-')) {
    const [, , convId, folderId] = info.menuItemId.split('-');
    // content scriptにメッセージを送信
    chrome.tabs.sendMessage(tab.id, {
      type: 'ASSIGN_CONVERSATION',
      conversationId: convId,
      folderId: folderId === 'null' ? null : folderId,
    });
  }
});
```

**⚠️ 制限事項**: `chrome.contextMenus` はリンク上での右クリックに対してのみ機能する。
会話アイテム（`<a>`タグ）上で右クリックした際のサブメニューとして実装する。

動的なサブメニュー生成のフロー:
1. content scriptがフォルダ一覧をbackground.jsに送信
2. background.jsが`chrome.contextMenus.removeAll()`後に再生成
3. 各フォルダを子メニューとして追加（最大10フォルダ）

---

## 9. フォルダメニュー（インライン）

右クリックとは別に、フォルダヘッダーの `⋯` ボタンからインラインメニューを表示する。

```javascript
// src/content/sidebar-injector.js 内

function showFolderMenu(folder, anchorEl, onUpdate) {
  // すでに開いているメニューを閉じる
  document.getElementById(CONTEXT_MENU_ID)?.remove();

  const menu = document.createElement('div');
  menu.id = CONTEXT_MENU_ID;
  menu.className = 'cfm-inline-menu';

  const items = [
    {
      label: '名前を変更',
      action: async () => {
        const newName = prompt('新しいフォルダ名:', folder.name);
        if (newName?.trim() && newName.trim() !== folder.name) {
          await Storage.renameFolder(folder.id, newName.trim());
          await onUpdate();
        }
      }
    },
    {
      label: '削除',
      danger: true,
      action: async () => {
        const count = await getAssignedCount(folder.id);
        const msg = count > 0
          ? `「${folder.name}」を削除しますか？\n${count}件の会話が未分類になります。`
          : `「${folder.name}」を削除しますか？`;
        if (confirm(msg)) {
          await Storage.deleteFolder(folder.id);
          await onUpdate();
        }
      }
    },
  ];

  for (const item of items) {
    const btn = document.createElement('button');
    btn.className = `cfm-menu-item${item.danger ? ' cfm-menu-item-danger' : ''}`;
    btn.textContent = item.label;
    btn.addEventListener('click', async () => {
      menu.remove();
      await item.action();
    });
    menu.appendChild(btn);
  }

  // 位置計算
  const rect = anchorEl.getBoundingClientRect();
  menu.style.top = `${rect.bottom + window.scrollY}px`;
  menu.style.left = `${rect.left + window.scrollX}px`;

  document.body.appendChild(menu);

  // 外クリックで閉じる
  setTimeout(() => {
    document.addEventListener('click', () => menu.remove(), { once: true });
  }, 0);
}
```

---

## 10. スタイル (injected.css)

```css
/* styles/injected.css */

#claude-folder-manager-root {
  padding: 8px 0;
}

.cfm-folder {
  margin-bottom: 2px;
}

.cfm-folder-header {
  display: flex;
  align-items: center;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
  gap: 4px;
  /* Claudeのサイドバーテーマに合わせる */
  color: var(--text-primary, #1a1a1a);
}

.cfm-folder-header:hover {
  background: var(--bg-hover, rgba(0,0,0,0.05));
}

.cfm-toggle-btn {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  font-size: 10px;
  color: inherit;
  opacity: 0.6;
  width: 16px;
  flex-shrink: 0;
}

.cfm-folder-name {
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cfm-folder-count {
  font-size: 11px;
  opacity: 0.5;
  flex-shrink: 0;
}

.cfm-folder-menu-btn {
  background: none;
  border: none;
  padding: 2px 4px;
  cursor: pointer;
  color: inherit;
  opacity: 0;
  border-radius: 4px;
  font-size: 14px;
}

.cfm-folder-header:hover .cfm-folder-menu-btn {
  opacity: 0.6;
}

.cfm-folder-menu-btn:hover {
  opacity: 1 !important;
  background: var(--bg-hover, rgba(0,0,0,0.1));
}

.cfm-folder-content {
  padding-left: 16px;
}

.cfm-conv-item {
  border-radius: 6px;
  margin: 1px 0;
}

.cfm-conv-item:hover {
  background: var(--bg-hover, rgba(0,0,0,0.05));
}

.cfm-conv-active {
  background: var(--bg-selected, rgba(0,0,0,0.08));
}

.cfm-conv-link {
  display: block;
  padding: 5px 8px;
  font-size: 13px;
  color: inherit;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cfm-empty-note {
  font-size: 12px;
  opacity: 0.4;
  padding: 4px 8px;
  margin: 0;
}

.cfm-add-folder-btn {
  display: block;
  width: 100%;
  text-align: left;
  background: none;
  border: none;
  padding: 6px 12px;
  font-size: 13px;
  color: inherit;
  opacity: 0.5;
  cursor: pointer;
  border-radius: 6px;
  margin-top: 4px;
}

.cfm-add-folder-btn:hover {
  opacity: 0.8;
  background: var(--bg-hover, rgba(0,0,0,0.05));
}

/* インラインメニュー */
#claude-folder-context-menu {
  position: absolute;
  z-index: 9999;
  background: var(--bg-primary, white);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 8px;
  padding: 4px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.12);
  min-width: 140px;
}

.cfm-menu-item {
  display: block;
  width: 100%;
  text-align: left;
  background: none;
  border: none;
  padding: 7px 12px;
  font-size: 13px;
  cursor: pointer;
  border-radius: 5px;
  color: var(--text-primary, #1a1a1a);
}

.cfm-menu-item:hover {
  background: var(--bg-hover, rgba(0,0,0,0.05));
}

.cfm-menu-item-danger {
  color: #d32f2f;
}

/* ダークモード対応 */
@media (prefers-color-scheme: dark) {
  #claude-folder-context-menu {
    background: #2a2a2a;
    border-color: #444;
  }
  .cfm-menu-item {
    color: #e0e0e0;
  }
  .cfm-menu-item:hover {
    background: rgba(255,255,255,0.08);
  }
}
```

---

## 11. ポップアップUI (popup.html)

ポップアップはシンプルな管理画面として機能する。

### 機能
- フォルダ一覧の表示（件数付き）
- フォルダの追加・削除・名前変更
- JSONエクスポート / インポート

### popup.html の構成

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Claude Folder Manager</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div class="popup-container">
    <header>
      <h1>📁 フォルダ管理</h1>
    </header>

    <section id="folder-list-section">
      <div id="folder-list">
        <!-- JSで動的生成 -->
      </div>
      <button id="add-folder-btn">＋ フォルダを追加</button>
    </section>

    <hr>

    <section class="data-section">
      <h2>データ管理</h2>
      <div class="button-row">
        <button id="export-btn">エクスポート</button>
        <button id="import-btn">インポート</button>
        <input type="file" id="import-file" accept=".json" style="display:none">
      </div>
    </section>
  </div>
  <script src="popup.js"></script>
</body>
</html>
```

---

## 12. メッセージング

content script と background.js 間の通信。

```javascript
// メッセージ型定義

// content -> background
{ type: 'GET_FOLDERS' }
{ type: 'UPDATE_CONTEXT_MENU', folders: Folder[] }

// background -> content
{ type: 'ASSIGN_CONVERSATION', conversationId: string, folderId: string | null }
{ type: 'REFRESH_UI' }

// popup -> background (chrome.runtime.sendMessage)
{ type: 'GET_DATA' }
{ type: 'EXPORT' }
```

---

## 13. エラーハンドリング方針

| ケース | 対応 |
|--------|------|
| セレクタが見つからない（ClaueのDOM変更） | エラーを握りつぶしてコンソールに警告を出す。UIを注入せず、元のClaude UIはそのまま表示を維持する |
| chrome.storage の書き込み失敗 | console.error + ユーザーへのトースト通知 |
| JSONインポートのパース失敗 | alertでエラーメッセージを表示 |
| 会話IDが取得できない | その会話アイテムをスキップ（未分類として扱う） |

---

## 14. 実装順序（Claude Code向け）

以下の順序で実装・テストを進めることを推奨する。

```
Step 1: プロジェクトの初期化
  - ディレクトリ構造の作成
  - manifest.json の作成
  - icons のプレースホルダー作成

Step 2: constants.js / helpers.js
  - SELECTORS の定義（この時点ではプレースホルダー）
  - escapeHtml, getConversationIdFromUrl 等のユーティリティ

Step 3: storage.js の実装とテスト
  - 全CRUDメソッドの実装
  - popup.htmlから単体テストできる状態にする

Step 4: DOM調査（手動作業）
  - Claude.ai を開いてDevToolsでセレクタを調査
  - constants.js の SELECTORS を実際の値に更新

Step 5: dom-observer.js の実装
  - MutationObserver でサイドバーの検出

Step 6: sidebar-injector.js の基本実装
  - フォルダUIの注入
  - フォルダの表示・折りたたみ

Step 7: context-menu.js / background.js
  - 右クリックで「フォルダへ移動」メニュー

Step 8: popup.js の実装
  - フォルダ管理画面
  - エクスポート/インポート

Step 9: injected.css の仕上げ
  - ダークモード対応
  - Claude.aiのテーマとの統合

Step 10: 結合テスト
  - 全機能の動作確認
  - エッジケース（空フォルダ、長いタイトル等）
```

---

## 15. 既知の課題・リスク

| リスク | 対策 |
|--------|------|
| Claude.aiのDOM構造変更によるセレクタ破損 | SELECTORS を constants.js に集約。破損時は1ファイルだけ修正すればよい |
| ReactのDOM書き換えで注入UIが消える | MutationObserverで再注入。デバウンス処理で無限ループを防ぐ |
| 会話IDが変わった場合の割り当て不整合 | 現バージョンではスコープ外。Phase 2でタイトルベースの照合を検討 |
| chrome.storageの容量上限（5MB） | 割り当てデータのみ保存のため問題になりにくいが、超過時はエラー通知 |

---

*最終更新: 2026-03-15*
