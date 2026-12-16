import type { NetService } from 'gameable/net/client';
import { netStatusText } from 'gameable/net/page';

/** @returns Cleanup for the final-close card and its actions. */
export function installClosedRace(
  net: NetService,
  rejoin: () => void,
  back: () => void,
  closeLobby: () => void,
): () => void {
  const screen = document.createElement('section');
  screen.className = 'room-refusal player-look race-closed';
  screen.hidden = true;
  const card = document.createElement('div');
  card.className = 'gm-card';
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'gm-cta';
  retry.textContent = 'Rejoin';
  const menu = document.createElement('button');
  menu.type = 'button';
  menu.textContent = 'Back to menu';
  // Wrapped: a listener given straight through would hand the click event on.
  const onRetry = (): void => { rejoin(); };
  const onMenu = (): void => { back(); };
  retry.addEventListener('click', onRetry);
  menu.addEventListener('click', onMenu);
  card.append(message, menu, retry);
  screen.append(card);
  document.body.append(screen);
  const update = (): void => {
    const closed = net.state === 'closed';
    if (closed) closeLobby();
    const offer = closed && ['idle', 'version'].includes(net.closeReason);
    if (offer && screen.hidden) {
      document.exitPointerLock?.();
      message.textContent = netStatusText(net.state, net.closeReason, false);
      screen.hidden = false;
      retry.focus();
    } else screen.hidden = !offer;
  };
  const off = net.onChange(update);
  update();
  return () => {
    off();
    retry.removeEventListener('click', onRetry);
    menu.removeEventListener('click', onMenu);
    screen.remove();
  };
}
