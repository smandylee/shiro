import type { Client } from "discord.js";
import { describeRedacted, screenOutgoing, type Kind } from "../outbound-guard.js";

let client: Client | null = null;

export function setDiscordClient(c: Client): void {
  client = c;
}

export async function sendDirectMessage(userId: string, text: string): Promise<string> {
  if (!client) throw new Error("discord client not initialized");

  const user = await client.users.fetch(userId);
  const dm = await user.createDM();
  // What goes to anyone but the owner is looked over first (outbound-guard.ts).
  const toOwner = userId === process.env.DISCORD_OWNER_USER_ID;
  const screened = toOwner ? { text, redacted: [] as Kind[] } : screenOutgoing(text);
  if (screened.redacted.length > 0) console.log(`[guard] took out ${describeRedacted(screened.redacted)} from a DM to ${userId}`);
  await dm.send(screened.text);
  const note = screened.redacted.length > 0 ? ` (${describeRedacted(screened.redacted)}처럼 보이는 건 가려서 보냈어)` : "";
  return `${user.tag}(${userId})한테 메시지 보냈어.${note}`;
}

export async function notifyOwner(text: string): Promise<string> {
  const ownerUserId = process.env.DISCORD_OWNER_USER_ID;
  if (!ownerUserId) throw new Error("DISCORD_OWNER_USER_ID is not set");
  return sendDirectMessage(ownerUserId, text);
}
