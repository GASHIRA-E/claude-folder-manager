// src/content/context-menu.js
// フォルダヘッダーの ⋯ ボタンから呼ばれるインラインメニュー。
// NOTE: グローバル関数として定義する。sidebar-injector.js より先にロードされる必要がある。

/**
 * フォルダの操作メニューを表示する
 * @param {Object} folder - フォルダオブジェクト
 * @param {HTMLElement} anchorEl - メニューを開いたボタン要素
 * @param {Function} onUpdate - 操作後にUIを再描画するコールバック
 */
function showFolderMenu(folder, anchorEl, onUpdate) {
  // すでに開いているメニューを閉じる
  const existing = document.getElementById(CONTEXT_MENU_ID);
  if (existing) existing.remove();

  const menu = document.createElement('div');
  menu.id = CONTEXT_MENU_ID;
  menu.className = 'cfm-inline-menu';

  const menuItems = [
    {
      label: '名前を変更',
      danger: false,
      action: async () => {
        const newName = prompt('新しいフォルダ名:', folder.name);
        if (newName !== null && newName.trim() && newName.trim() !== folder.name) {
          await Storage.renameFolder(folder.id, newName.trim());
          await onUpdate();
        }
      },
    },
    {
      label: '削除',
      danger: true,
      action: async () => {
        const count = await Storage.getAssignedCount(folder.id);
        const msg = count > 0
          ? `「${folder.name}」を削除しますか？\n${count}件の会話が未分類になります。`
          : `「${folder.name}」を削除しますか？`;
        if (confirm(msg)) {
          await Storage.deleteFolder(folder.id);
          await onUpdate();
        }
      },
    },
  ];

  for (const item of menuItems) {
    const btn = document.createElement('button');
    btn.className = `cfm-menu-item${item.danger ? ' cfm-menu-item-danger' : ''}`;
    btn.textContent = item.label;
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      menu.remove();
      await item.action();
    });
    menu.appendChild(btn);
  }

  // ボタンの直下にメニューを配置
  const rect = anchorEl.getBoundingClientRect();
  menu.style.top = `${rect.bottom + window.scrollY}px`;
  menu.style.left = `${rect.left + window.scrollX}px`;

  document.body.appendChild(menu);

  // 外クリック（または Escape キー）で閉じる
  const closeHandler = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
    }
  };
  const keyHandler = (e) => {
    if (e.key === 'Escape') {
      menu.remove();
      document.removeEventListener('keydown', keyHandler);
    }
  };

  // setTimeout で現在のクリックイベントが伝播し終わるのを待つ
  setTimeout(() => {
    document.addEventListener('click', closeHandler, { once: true });
    document.addEventListener('keydown', keyHandler);
  }, 0);
}
