import { Game } from './game.js';

function boot() {
  try {
    const game = new Game();
    window.neonChase = game;
    game.start();
  } catch (error) {
    console.error('[霓虹追风] 启动失败', error);
    const fatal = document.getElementById('fatal');
    const boot = document.getElementById('boot');
    if (fatal) fatal.classList.remove('hidden');
    if (boot) boot.classList.add('is-gone');
    const text = document.getElementById('fatalText');
    if (text) {
      text.innerHTML = '无法初始化 WebGL 实时场景。<br>请确认浏览器已启用 WebGL 2 与硬件加速后刷新。';
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
