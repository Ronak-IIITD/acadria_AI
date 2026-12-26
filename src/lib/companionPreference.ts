const key = 'acadira:companion-visible';
const changed = 'acadira:companion-change';

export function companionVisible() {
  try {
    return localStorage.getItem(key) !== 'false';
  } catch {
    return true;
  }
}

export function setCompanionVisible(visible: boolean) {
  try {
    localStorage.setItem(key, String(visible));
    window.dispatchEvent(new Event(changed));
    return true;
  } catch {
    return false;
  }
}

export const companionChangeEvent = changed;
