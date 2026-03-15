// src/content/dom-observer.js
// NOTE: content scriptsではES modulesが使えないため、クラスをグローバルスコープに定義する。
// SELECTORS, FOLDER_UI_ROOT_ID は constants.js で定義済み（先にロードされる）。

class DomObserver {
  constructor(onSidebarReady, onConversationListUpdate) {
    this.onSidebarReady = onSidebarReady;
    this.onConversationListUpdate = onConversationListUpdate;
    this.observer = null;
    this.sidebarInjected = false;
    this._debouncedUpdate = debounce(() => this.onConversationListUpdate(), 300);
  }

  start() {
    // 初期化: すでにDOMが存在する場合は即時実行
    const existingSidebar = this._findSidebar();
    if (existingSidebar) {
      this._handleSidebarFound(existingSidebar);
    }

    this.observer = new MutationObserver((mutations) => {
      // ① 自分のrootがDOMから消えていたら再注入を許可
      //    ReactのDOM再レンダリングで削除される場合がある
      if (this.sidebarInjected && !document.getElementById(FOLDER_UI_ROOT_ID)) {
        this.sidebarInjected = false;
      }

      // ② 全変更が自分のroot内部のものならスキップ（再描画ループ防止）
      const isOwnChange = this.sidebarInjected && mutations.every(m =>
        m.target.closest && m.target.closest('#' + FOLDER_UI_ROOT_ID) !== null
      );
      if (isOwnChange) return;

      // ③ 未注入なら注入を試みる（addedNodes + 既存DOM両方を確認）
      if (!this.sidebarInjected) {
        let sidebar = null;

        // addedNodesに新しいサイドバーがあるか
        outer: for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            sidebar = node.matches && node.matches(SELECTORS.SIDEBAR)
              ? node
              : node.querySelector && node.querySelector(SELECTORS.SIDEBAR);
            if (sidebar) break outer;
          }
        }

        // addedNodesになければ既存DOMから探す（react re-render後の再注入に対応）
        if (!sidebar) sidebar = this._findSidebar();

        if (sidebar) {
          this._handleSidebarFound(sidebar);
          return; // inject内でrenderも呼ばれるのでdebouncedUpdateは不要
        }
      }

      // ④ 会話リストの変更を検出して再描画（デバウンス: 300ms）
      this._debouncedUpdate();
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  stop() {
    this.observer?.disconnect();
    this.observer = null;
  }

  _handleSidebarFound(sidebar) {
    this.sidebarInjected = true;
    this.onSidebarReady(sidebar);
  }

  _findSidebar() {
    return document.querySelector(SELECTORS.SIDEBAR);
  }
}
