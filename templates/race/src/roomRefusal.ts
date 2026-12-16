import type { NetService } from 'gameable/net/client';
import { closeReasonText } from 'gameable/net/page';

/** @param net The joined page's room service. @param retryRoom Return to the menu. @returns Remove the listener and card. */
export function installRoomRefusal(net: NetService, retryRoom: () => void): () => void {
  const screen = document.createElement('section');
  screen.className = 'room-refusal player-look';
  screen.hidden = true;
  const card = document.createElement('div');
  card.className = 'gm-card';
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  const retry = document.createElement('button');
  retry.type = 'button';
  let until = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = (): void => {
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    retry.disabled = seconds > 0;
    retry.textContent = seconds ? `Try again (${seconds}s)` : 'Try again';
    if (!seconds) clearInterval(timer);
  };
  const retryClick = (): void => {
    if (retry.disabled) return;
    retryRoom();
  };
  retry.addEventListener('click', retryClick);
  card.append(message, retry);
  screen.append(card);
  document.body.append(screen);
  const update = (): void => {
    const refused =
      net.state === 'closed' && ['busy', 'capacity', 'full'].includes(net.closeReason);
    if (refused && screen.hidden) {
      document.exitPointerLock?.();
      message.textContent = closeReasonText(net.closeReason);
      until = Date.now() + 30_000;
      tick();
      timer = setInterval(tick, 250);
    }
    screen.hidden = !refused;
    if (!refused) clearInterval(timer);
  };
  const off = net.onChange(update);
  update();
  return () => {
    off();
    clearInterval(timer);
    retry.removeEventListener('click', retryClick);
    screen.remove();
  };
}
