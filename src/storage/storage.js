// src/storage/storage.js
// NOTE: content scriptsではES modulesが使えないため、グローバルオブジェクトとして定義する。
// STORAGE_KEY, DEFAULT_DATA は constants.js で定義済み（先にロードされる）。

const Storage = {
  // 全データを取得（存在しない場合はデフォルト値を返す）
  async get() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        resolve(result[STORAGE_KEY] ?? DEFAULT_DATA);
      });
    });
  },

  // 全データを保存
  async save(data) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [STORAGE_KEY]: data }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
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
      id: generateFolderId(),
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

  // フォルダを削除（そのフォルダへの割り当ても削除→未分類扱いになる）
  async deleteFolder(folderId) {
    const data = await this.get();
    data.folders = data.folders.filter(f => f.id !== folderId);
    // フォルダの順序を詰め直す
    data.folders.forEach((f, i) => { f.order = i; });
    // 削除したフォルダへの割り当てを削除（未分類扱いになる）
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

  // 未分類セクションの折りたたみ状態を切り替え
  async toggleUnclassified() {
    const data = await this.get();
    data.settings.unclassifiedCollapsed = !data.settings.unclassifiedCollapsed;
    await this.save(data);
  },

  // 会話をフォルダに割り当て（folderId=null で未分類に戻す）
  async assignConversation(conversationId, folderId) {
    const data = await this.get();
    if (folderId === null) {
      delete data.assignments[conversationId];
    } else {
      data.assignments[conversationId] = folderId;
    }
    await this.save(data);
  },

  // 指定フォルダに割り当てられた会話数を取得
  async getAssignedCount(folderId) {
    const data = await this.get();
    return Object.values(data.assignments).filter(fId => fId === folderId).length;
  },

  // 全データをJSON文字列としてエクスポート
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
      throw new Error('データ構造が不正です（folders配列とassignmentsオブジェクトが必要です）');
    }

    await this.save({
      ...DEFAULT_DATA,
      ...parsed,
      version: 1,
    });
  },
};
