import { useSyncExternalStore } from 'react';
import { mainStory, AUTO_MOVE_LOCK_MESSAGE, GARAGE_LOCK_MESSAGE } from '../game/mainStory.js';

// 메인 스토리 진행 잠금 (자동 이동 · 차고) 을 화면 단추에 보여 주기.
//  잠긴 단추는 회색 + 안내 툴팁으로 두되 누르면 engine 이 같은 문구로 토스트를 띄운다 (aria-disabled, onClick 유지).
export function useStoryGates() {
  useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  return { autoMove: mainStory.autoMoveUnlocked(), garage: mainStory.garageUnlocked() };
}

/** 잠긴 단추에 붙일 속성. 열려 있으면 빈 객체 */
export function lockedProps(unlocked, message) {
  return unlocked ? {} : { 'aria-disabled': true, title: message, 'data-story-locked': true };
}

export const autoMoveLockedProps = (unlocked) => lockedProps(unlocked, AUTO_MOVE_LOCK_MESSAGE);
export const garageLockedProps = (unlocked) => lockedProps(unlocked, GARAGE_LOCK_MESSAGE);
