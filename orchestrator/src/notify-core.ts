// What the owner can switch on and off about the things she says on her own (the /알림 command).
// The pure part: the list of kinds, their names, and how a status is written. Where the choice is
// kept (the settings table) is notify-prefs.ts, so this file needs no database to be tested.

export const NOTIFY_KINDS = [
  { key: "briefing", label: "아침 브리핑" },
  { key: "todo", label: "할 일 알림" },
  { key: "deadline", label: "Canvas 마감 알림" },
  { key: "event", label: "일정 알림 (곧 시작·겹침)" },
  { key: "chatter", label: "먼저 말 걸기" },
  { key: "task", label: "오래 걸리는 작업 진행 알림" },
] as const;

export type NotifyKey = (typeof NOTIFY_KINDS)[number]["key"];

export function isNotifyKey(value: unknown): value is NotifyKey {
  return NOTIFY_KINDS.some((k) => k.key === value);
}

export function notifyLabel(key: NotifyKey): string {
  return NOTIFY_KINDS.find((k) => k.key === key)!.label;
}

/** The settings-table key for one kind. */
export function notifySettingKey(key: NotifyKey): string {
  return `notify:${key}`;
}

/** Nothing stored means on: a kind is only ever off because the owner said so. */
export function isOnValue(stored: string | undefined): boolean {
  return stored !== "off";
}

/** The status lines for /알림, one per kind. */
export function describeNotify(isOn: (key: NotifyKey) => boolean): string {
  return NOTIFY_KINDS.map((k) => `${isOn(k.key) ? "🟢" : "⚪"} ${k.label} — ${isOn(k.key) ? "켜짐" : "꺼짐"}`).join("\n");
}

/** Whether an hour (0-23) is inside the quiet window, which may run over midnight. */
export function inQuietHours(hour: number, start: number, end: number): boolean {
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}
