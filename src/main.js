import './style.css';
import { Save } from './save.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';

const canvas = document.getElementById('game');
const save = new Save();
const audio = new AudioEngine();
audio.setVolumes(save.data.settings.sfx, save.data.settings.bgm);
const input = new Input(canvas);
const renderer = new Renderer(canvas);
const game = new Game({ save, audio, input, hooks: {} });
game.renderer = renderer;
game.input = input;
const ui = new UI({ save, audio, input, game });

window.addEventListener('resize', () => ui.resize());
window.addEventListener('orientationchange', () => setTimeout(() => ui.resize(), 250));

// first touch anywhere reveals touch controls and enables audio
const touchSupport = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.pointerType === 'pen') {
    input.isTouch = true;
    if (game.state === 'playing') document.getElementById('touchLayer')?.classList.remove('hidden');
  }
  audio.resume();
}, { passive: true });

// Esc from pause resumes, Esc in hangar does nothing
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (game.state === 'paused' && ui.current === 'paused') {
      e.preventDefault();
      game.resume();
    }
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'playing') game.pause();
});

let last = performance.now();
let acc = 0;
function frame(t) {
  const raw = (t - last) / 1000;
  last = t;
  const dt = Math.min(0.05, Math.max(0, raw));
  if (game.state === 'playing' || game.state === 'ending') game.update(dt);
  input.setCamera({ x: game.camera.x, y: game.camera.y, zoom: game.viewZoom || 1 });
  renderer.draw(game.state === 'idle' && !game.world ? null : game, dt);
  if (game.state === 'playing' && game.player) ui.updateHud(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

ui.resize();
ui.boot();

// QA / debug hooks
window.__VOID__ = { game, ui, save, input, renderer, audio, touchSupport };
