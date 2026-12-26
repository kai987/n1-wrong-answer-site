import { toast } from '../utils.js';
import { exams } from './model.js';
import { forgetKey, unlock, unlocked } from './vault.js';
import { readCards, privateUrl } from './media.js';

const $ = id => document.getElementById(id);

export async function downloadMaterial(id, button) {
  if (!['notes.pdf','transcript.pdf'].includes(button.dataset.doc)) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = '正在加载…';
  try {
    const link = document.createElement('a');
    link.download = id + '-' + button.dataset.doc;
    link.href = await privateUrl(id, button.dataset.doc, 'application/pdf');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch {
    toast('下载失败，请检查网络后重试。');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function status(message) {
  $('keyStatus').textContent = message;
  $('keyStatus').hidden = !message;
}

export async function activate(code) {
  status('正在验证个人链接…');
  try {
    const { saved, cards } = await unlock(code);
    status(saved ? '' : '本次已解锁。浏览器未能保存访问权限，下次请再次扫码。');
    await readCards(exams.find(e => e.id === '2026-12'), cards);
  } catch {
    status('无法解锁，请检查网络和个人链接后重试。');
  }
}

export function bindAccess(dialog, setup) {
  $('unlock').onclick = () => {
    if (unlocked()) {
      dialog('锁定此浏览器', '<p>将清除此浏览器保存的真题访问权限，保留答题进度。下次需重新扫码。</p><button class="btn primary" id="lock">确认锁定</button>');
      $('lock').onclick = async () => {
        try { await forgetKey(); location.reload(); }
        catch { toast('无法清除权限，请检查浏览器存储设置。'); }
      };
    } else {
      dialog('解锁真题', '<p>用手机相机扫描个人二维码，或在这里粘贴完整的个人链接。只在自己的设备上解锁。</p><input class="control" id="code" type="password" autocomplete="off" aria-label="个人链接"><button class="btn primary launch" id="apply">解锁</button>');
      $('apply').onclick = async () => {
        const code = $('code').value;
        $('code').value = '';
        $('modal').close();
        await activate(code);
        setup();
      };
    }
  };
}
