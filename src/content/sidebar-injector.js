// src/content/sidebar-injector.js
// サイドバーへのフォルダUIの注入・描画を担当する。
// NOTE: グローバルクラスとして定義する。
// 依存: constants.js, helpers.js, storage.js, context-menu.js（先にロードされていること）

class SidebarInjector {
  constructor() {
    this.root = null;
    this.sidebar = null;
    this._openingFolderId = null;
  }

  // 初回注入（サイドバーが準備できたときに呼ばれる）
  async inject(sidebar) {
    this.sidebar = sidebar;

    // すでに注入済みなら再描画のみ（DOMとthis.rootの両方を確認）
    const existing = document.getElementById(FOLDER_UI_ROOT_ID);
    if (existing) {
      this.root = existing;
      await this.render();
      return;
    }
    // this.rootがあるのにDOMにない場合（Reactが消した）→ 再注入
    this.root = null;

    this.root = document.createElement('div');
    this.root.id = FOLDER_UI_ROOT_ID;

    // 会話リストコンテナの直前にフォルダUIを挿入する（元リストは非表示にしない）
    // 未割り当ての会話はClaudeの「最近の項目」にそのまま残る
    const listContainer = sidebar.querySelector(SELECTORS.CONVERSATION_LIST_CONTAINER);
    if (listContainer) {
      listContainer.parentNode.insertBefore(this.root, listContainer);
    } else {
      // フォールバック: サイドバーの先頭に追加
      sidebar.prepend(this.root);
    }

    await this.render();
  }

  // ストレージ状態をもとにUIを全再描画
  async render() {
    // rootがない、またはReactにDOMから切り離された場合はスキップ
    // 再注入はDomObserverが検知して自動的に行う
    if (!this.root || !this.root.isConnected) return;

    let data;
    try {
      data = await Storage.get();
    } catch (err) {
      console.error('[CFM] ストレージの読み込みに失敗しました:', err);
      return;
    }

    const conversations = this._getAllConversations();

    // DocumentFragmentでオフDOM構築してから一括反映（MutationObserver連鎖を最小化）
    const fragment = document.createDocumentFragment();
    const sortedFolders = [...data.folders].sort((a, b) => a.order - b.order);
    for (const folder of sortedFolders) {
      const assignedConvIds = Object.entries(data.assignments)
        .filter(([, fId]) => fId === folder.id)
        .map(([convId]) => convId);
      fragment.appendChild(this._createFolderElement(folder, assignedConvIds, conversations));
    }
    fragment.appendChild(this._createAddFolderButton());

    // 一括でDOMに反映（innerHTML = '' + appendChild が2回のmutationで済む）
    this.root.innerHTML = '';
    this.root.appendChild(fragment);
  }

  // DOMから全会話情報を収集（元のClaudeのリストから情報を読み取る）
  _getAllConversations() {
    const seen = new Set();
    const anchors = document.querySelectorAll(SELECTORS.CONVERSATION_ITEM);
    return Array.from(anchors)
      // 自分自身が注入したリンクは除外（これが重複の根本原因）
      .filter(anchor => !anchor.closest('#' + FOLDER_UI_ROOT_ID))
      .map(anchor => {
        const id = getConversationIdFromAnchor(anchor);
        if (!id || seen.has(id)) return null; // IDなし・重複はスキップ
        seen.add(id);

        const titleEl = anchor.querySelector(SELECTORS.CONVERSATION_TITLE);
        const title = titleEl?.textContent?.trim() || anchor.textContent?.trim() || null;
        if (!title || title === id) return null;

        return { id, title, href: anchor.href };
      })
      .filter(c => c !== null);
  }

  _createFolderElement(folder, assignedConvIds, allConversations) {
    const el = document.createElement('div');
    el.className = 'cfm-folder';
    el.dataset.folderId = folder.id;

    // ヘッダー
    const header = document.createElement('div');
    header.className = 'cfm-folder-header';

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'cfm-toggle-btn';
    toggleBtn.setAttribute('aria-expanded', String(!folder.collapsed));
    toggleBtn.textContent = folder.collapsed ? '▸' : '▾';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'cfm-folder-name';
    nameSpan.textContent = folder.name; // textContentでXSS防止

    const countSpan = document.createElement('span');
    countSpan.className = 'cfm-folder-count';
    countSpan.textContent = assignedConvIds.length;

    const menuBtn = document.createElement('button');
    menuBtn.className = 'cfm-folder-menu-btn';
    menuBtn.title = 'フォルダの操作';
    menuBtn.dataset.folderId = folder.id;
    menuBtn.textContent = '⋯';

    header.appendChild(toggleBtn);
    header.appendChild(nameSpan);
    header.appendChild(countSpan);
    header.appendChild(menuBtn);

    // 折りたたみトグル
    toggleBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      this._openingFolderId = folder.collapsed ? folder.id : null;
      await Storage.toggleFolder(folder.id);
      await this.render();
      this._openingFolderId = null;
    });

    // ヘッダークリックでも折りたたみ
    header.addEventListener('click', async (e) => {
      if (e.target === menuBtn) return;
      this._openingFolderId = folder.collapsed ? folder.id : null;
      await Storage.toggleFolder(folder.id);
      await this.render();
      this._openingFolderId = null;
    });

    // フォルダメニュー（名前変更・削除）
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showFolderMenu(folder, menuBtn, () => this.render());
    });

    el.appendChild(header);

    // コンテンツ（折りたたまれていない場合）
    if (!folder.collapsed) {
      const content = document.createElement('div');
      content.className = 'cfm-folder-content' + (this._openingFolderId === folder.id ? ' cfm-folder-content--opening' : '');

      const conversations = allConversations.filter(c => assignedConvIds.includes(c.id));
      if (conversations.length === 0) {
        const emptyNote = document.createElement('p');
        emptyNote.className = 'cfm-empty-note';
        emptyNote.textContent = '会話がありません';
        content.appendChild(emptyNote);
      } else {
        for (const conv of conversations) {
          content.appendChild(this._createConversationItem(conv));
        }
      }
      el.appendChild(content);
    }

    return el;
  }

  _createUnclassifiedElement(unclassifiedIds, allConversations, collapsed) {
    const el = document.createElement('div');
    el.className = 'cfm-folder cfm-unclassified';
    el.dataset.folderId = '__unclassified__';

    // ヘッダー
    const header = document.createElement('div');
    header.className = 'cfm-folder-header';

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'cfm-toggle-btn';
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    toggleBtn.textContent = collapsed ? '▸' : '▾';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'cfm-folder-name';
    nameSpan.textContent = '未分類';

    const countSpan = document.createElement('span');
    countSpan.className = 'cfm-folder-count';
    countSpan.textContent = unclassifiedIds.length;

    header.appendChild(toggleBtn);
    header.appendChild(nameSpan);
    header.appendChild(countSpan);

    // 折りたたみトグル
    const toggleHandler = async (e) => {
      e.stopPropagation();
      await Storage.toggleUnclassified();
      await this.render();
    };
    toggleBtn.addEventListener('click', toggleHandler);
    header.addEventListener('click', toggleHandler);

    el.appendChild(header);

    // コンテンツ（折りたたまれていない場合）
    if (!collapsed) {
      const content = document.createElement('div');
      content.className = 'cfm-folder-content';

      const conversations = allConversations.filter(c => unclassifiedIds.includes(c.id));
      if (conversations.length === 0) {
        const emptyNote = document.createElement('p');
        emptyNote.className = 'cfm-empty-note';
        emptyNote.textContent = '未分類の会話はありません';
        content.appendChild(emptyNote);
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
    link.textContent = conv.title; // textContentでXSS防止

    // 現在表示中の会話をハイライト
    if (getConversationIdFromUrl() === conv.id) {
      item.classList.add('cfm-conv-active');
    }

    item.appendChild(link);
    return item;
  }

  _createAddFolderButton() {
    const btn = document.createElement('button');
    btn.className = 'cfm-add-folder-btn';
    btn.textContent = '＋ フォルダを追加';
    btn.addEventListener('click', async () => {
      const name = prompt('フォルダ名を入力してください（最大50文字）:');
      if (name !== null && name.trim()) {
        await Storage.createFolder(name.trim());
        await this.render();
        // バックグラウンドのコンテキストメニューも更新
        const folders = await Storage.getFolders();
        chrome.runtime.sendMessage({ type: 'UPDATE_CONTEXT_MENU', folders }).catch(() => {});
      }
    });
    return btn;
  }
}
