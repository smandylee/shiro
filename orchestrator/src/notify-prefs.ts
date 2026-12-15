import { getSetting, setSetting } from "./memory/settings.js";
import { isOnValue, notifySettingKey, type NotifyKey } from "./notify-core.js";

// The owner's choice of which self-started messages she may send (/알림). One row per kind in the
// settings table; a kind with no row is on, so a new kind never starts out silent.

export function notifyOn(key: NotifyKey): boolean {
  return isOnValue(getSetting(notifySettingKey(key)));
}

export function setNotify(key: NotifyKey, on: boolean): void {
  setSetting(notifySettingKey(key), on ? "on" : "off");
}
