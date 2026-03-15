# Claude Folder Manager

Claude.aiのサイドバーにフォルダ管理UIを注入し、会話をフォルダで整理できるChrome拡張機能。

## 機能

- フォルダの作成・名前変更・削除
- 会話のフォルダ割り当て（右クリックメニュー）
- フォルダ内の会話一覧表示
- フォルダの折りたたみ / 展開
- 未分類会話のセクション表示
- JSONエクスポート / インポート

## インストール方法

1. `chrome://extensions/` を開く
2. 右上の「デベロッパーモード」をONにする
3. 「パッケージ化されていない拡張機能を読み込む」をクリック
4. このリポジトリのルートディレクトリ（`manifest.json` があるフォルダ）を選択

## 使い方

### フォルダを作成する

Claude.aiのサイドバー下部に表示される「＋ フォルダを追加」ボタンをクリック。
または、拡張機能のポップアップアイコン（ツールバー）からも作成できます。

### 会話をフォルダに割り当てる

サイドバーの会話リンクを **右クリック** → 「フォルダへ移動」→ 対象フォルダを選択。

### フォルダを編集・削除する

フォルダヘッダーにマウスを当てると表示される「⋯」ボタンをクリック。

### データのバックアップ・復元

拡張機能のポップアップから「エクスポート」でJSONファイルに保存、「インポート」で復元できます。

## ディレクトリ構成

```
.
├── manifest.json
├── src/
│   ├── content/
│   │   ├── content.js          # メインのcontent script（エントリーポイント）
│   │   ├── sidebar-injector.js # サイドバーUIの注入・制御
│   │   ├── dom-observer.js     # MutationObserver管理
│   │   └── context-menu.js     # フォルダインラインメニュー
│   ├── background/
│   │   └── background.js       # Service Worker（右クリックメニュー管理）
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.js
│   │   └── popup.css
│   ├── storage/
│   │   └── storage.js          # chrome.storage操作の抽象化レイヤー
│   └── utils/
│       ├── constants.js        # グローバル定数・セレクタ定義
│       └── helpers.js          # ユーティリティ関数
├── styles/
│   └── injected.css            # サイドバーに注入するCSS
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Claude.aiのDOMが変わったとき

セレクタが壊れた場合は [src/utils/constants.js](src/utils/constants.js) の `SELECTORS` を更新するだけで対応できます。

### セレクタ調査手順

1. Claude.aiをChromeで開く
2. F12 → DevToolsの Console タブで以下を実行:
   ```javascript
   // サイドバーの確認
   document.querySelectorAll('nav, aside').forEach(el =>
     console.log(el.tagName, el.getAttribute('aria-label'), el.className.slice(0, 60))
   );

   // 会話リストコンテナの確認
   document.querySelectorAll('a[href*="/chat/"]')[0]?.closest('[class]');
   ```
3. 見つかったセレクタを `constants.js` の `SELECTORS` に反映

## データについて

- 会話データはClaude.ai側に保持されます
- フォルダへの割り当て情報のみ `chrome.storage.local` にローカル保存されます
- 上限: 5MB（通常の利用では問題ありません）

## 注意事項

- Claude.aiのDOM構造変更によって動作しなくなる場合があります
- その場合は `src/utils/constants.js` のセレクタを更新してください
- ドラッグ&ドロップ、フォルダの色分け、入れ子フォルダはPhase 2の予定です
