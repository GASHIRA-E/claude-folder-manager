// src/popup/popup.js
// ポップアップのUIロジック。
// popup.jsはcontent scriptと独立したコンテキストで動作するため、
// chrome.storage.localに直接アクセスする（SidebarInjectorやStorageオブジェクトは使えない）。

const POPUP_STORAGE_KEY = 'folderData';
const DEFAULT_POPUP_DATA = {
  folders: [],
  assignments: {},
  settings: { showUnclassified: true, unclassifiedCollapsed: false },
  version: 1,
};

// --- ストレージ操作 ---

async function getData() {
  return new Promise((resolve) => {
    chrome.storage.local.get(POPUP_STORAGE_KEY, (result) => {
      resolve(result[POPUP_STORAGE_KEY] ?? DEFAULT_POPUP_DATA);
    });
  });
}

async function saveData(data) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ [POPUP_STORAGE_KEY]: data }, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve();
      }
    });
  });
}

// --- UI描画 ---

async function renderFolderList() {
  const data = await getData();
  const container = document.getElementById('folder-list');
  container.innerHTML = '';

  const sortedFolders = [...data.folders].sort((a, b) => a.order - b.order);

  if (sortedFolders.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = 'フォルダがありません';
    container.appendChild(empty);
    return;
  }

  for (const folder of sortedFolders) {
    const count = Object.values(data.assignments).filter(fId => fId === folder.id).length;
    const item = createFolderItem(folder, count);
    container.appendChild(item);
  }
}

function createFolderItem(folder, count) {
  const item = document.createElement('div');
  item.className = 'folder-item';
  item.dataset.folderId = folder.id;

  const info = document.createElement('div');
  info.className = 'folder-info';

  const name = document.createElement('span');
  name.className = 'folder-name';
  name.textContent = folder.name;

  const countBadge = document.createElement('span');
  countBadge.className = 'folder-count';
  countBadge.textContent = `${count}件`;

  info.appendChild(name);
  info.appendChild(countBadge);

  const actions = document.createElement('div');
  actions.className = 'folder-actions';

  const renameBtn = document.createElement('button');
  renameBtn.className = 'action-btn';
  renameBtn.title = '名前を変更';
  renameBtn.textContent = '✏️';
  renameBtn.addEventListener('click', async () => {
    const newName = prompt('新しいフォルダ名:', folder.name);
    if (newName !== null && newName.trim() && newName.trim() !== folder.name) {
      const data = await getData();
      const f = data.folders.find(x => x.id === folder.id);
      if (f) {
        f.name = newName.trim().slice(0, 50);
        await saveData(data);
        await renderFolderList();
        notifyContentScript();
      }
    }
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'action-btn action-btn-danger';
  deleteBtn.title = '削除';
  deleteBtn.textContent = '🗑️';
  deleteBtn.addEventListener('click', async () => {
    const msg = count > 0
      ? `「${folder.name}」を削除しますか？\n${count}件の会話が未分類になります。`
      : `「${folder.name}」を削除しますか？`;
    if (confirm(msg)) {
      const data = await getData();
      data.folders = data.folders.filter(f => f.id !== folder.id);
      data.folders.forEach((f, i) => { f.order = i; });
      for (const [convId, fId] of Object.entries(data.assignments)) {
        if (fId === folder.id) delete data.assignments[convId];
      }
      await saveData(data);
      await renderFolderList();
      notifyContentScript();
    }
  });

  actions.appendChild(renameBtn);
  actions.appendChild(deleteBtn);

  item.appendChild(info);
  item.appendChild(actions);

  return item;
}

// claude.aiのタブにUI更新を通知
function notifyContentScript() {
  chrome.tabs.query({ url: 'https://claude.ai/*' }, (tabs) => {
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, { type: 'REFRESH_UI' }, () => {
        if (chrome.runtime.lastError) {
          // タブがまだ準備できていない場合は無視
        }
      });
    }
  });
}

function showStatus(msg, isError = false) {
  const el = document.getElementById('status-message');
  el.textContent = msg;
  el.className = `status-message ${isError ? 'status-error' : 'status-success'}`;
  setTimeout(() => {
    el.textContent = '';
    el.className = 'status-message';
  }, 3000);
}

// --- イベントリスナー ---

// フォルダ追加
document.getElementById('add-folder-btn').addEventListener('click', async () => {
  const name = prompt('フォルダ名を入力してください（最大50文字）:');
  if (name !== null && name.trim()) {
    const data = await getData();
    const folder = {
      id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim().slice(0, 50),
      order: data.folders.length,
      collapsed: false,
      createdAt: Date.now(),
    };
    data.folders.push(folder);
    await saveData(data);
    await renderFolderList();
    notifyContentScript();
  }
});

// JSONエクスポート
document.getElementById('export-btn').addEventListener('click', async () => {
  try {
    const data = await getData();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `claude-folder-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('エクスポートしました');
  } catch (err) {
    showStatus('エクスポートに失敗しました: ' + err.message, true);
  }
});

// JSONインポート（ファイル選択UIを起動）
document.getElementById('import-btn').addEventListener('click', () => {
  document.getElementById('import-file').click();
});

document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const jsonString = event.target.result;
      let parsed;
      try {
        parsed = JSON.parse(jsonString);
      } catch {
        throw new Error('JSONの形式が正しくありません');
      }

      if (!Array.isArray(parsed.folders) || typeof parsed.assignments !== 'object') {
        throw new Error('データ構造が不正です');
      }

      const mergedData = {
        ...DEFAULT_POPUP_DATA,
        ...parsed,
        version: 1,
      };
      await saveData(mergedData);
      await renderFolderList();
      notifyContentScript();
      showStatus('インポートしました');
    } catch (err) {
      showStatus('インポートに失敗しました: ' + err.message, true);
    }
    // ファイル選択をリセット（同じファイルを再度選べるようにする）
    e.target.value = '';
  };
  reader.readAsText(file);
});

// 初期描画
renderFolderList();
