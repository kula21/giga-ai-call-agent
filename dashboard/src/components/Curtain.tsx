'use client';

export const CURTAIN_SEEN_KEY = 'giga-curtain-seen';

export function playCurtain(): void {
  window.dispatchEvent(new Event('giga:curtain'));
}

export function Curtain() {
  return null;
}
