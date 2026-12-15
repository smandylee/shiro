import {
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type Client,
  type Interaction,
} from "discord.js";
import { CHAT_MODELS, chatModelKey, isChatModelKey, setChatModel, type ChatModelKey } from "../llm/model-choice.js";
import { NOTIFY_KINDS, describeNotify, isNotifyKey, notifyLabel } from "../notify-core.js";
import { notifyOn, setNotify } from "../notify-prefs.js";
import { runningTasksText } from "../taskwatch.js";

// Discord slash commands. Only /model for now: the owner switches the model every Gemini
// call uses (see llm/model-choice.ts) between Gemini 3.8 Flash and Gemini 3 Flash. Registered globally on start-up (set() replaces
// the whole list, so a command removed here disappears from Discord too). Anyone can see a
// global command; only the owner's use of it does anything.

const LABELS: Record<ChatModelKey, string> = {
  "3.8": "Gemini 3.8 Flash",
  "3.0": "Gemini 3 Flash",
};

const COMMANDS = [
  new SlashCommandBuilder()
    .setName("model")
    .setNameLocalizations({ ko: "모델" })
    .setDescription("Switch Shiro's Gemini model (owner only)")
    .setDescriptionLocalizations({ ko: "시로의 모델 바꾸기 (주인님 전용)" })
    .setContexts(InteractionContextType.BotDM, InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("version")
        .setNameLocalizations({ ko: "버전" })
        .setDescription("Which model; leave empty to toggle")
        .setDescriptionLocalizations({ ko: "어느 모델로 할지 (비우면 반대쪽으로 바꿈)" })
        .setRequired(false)
        .addChoices(...(Object.keys(CHAT_MODELS) as ChatModelKey[]).map((key) => ({ name: LABELS[key], value: key })))
    )
    .toJSON(),
  // /알림: which of the things she says on her own are on. With nothing filled in it shows the list
  // (and the long jobs running); with a kind alone it flips that kind; with a state it sets it.
  new SlashCommandBuilder()
    .setName("notify")
    .setNameLocalizations({ ko: "알림" })
    .setDescription("Choose which things Shiro says on her own (owner only)")
    .setDescriptionLocalizations({ ko: "시로가 먼저 하는 말 켜고 끄기 (주인님 전용)" })
    .setContexts(InteractionContextType.BotDM, InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("kind")
        .setNameLocalizations({ ko: "종류" })
        .setDescription("Which kind; leave empty to see them all")
        .setDescriptionLocalizations({ ko: "어떤 알림인지 (비우면 전체 보기)" })
        .setRequired(false)
        .addChoices(...NOTIFY_KINDS.map((k) => ({ name: k.label, value: k.key })))
    )
    .addStringOption((option) =>
      option
        .setName("state")
        .setNameLocalizations({ ko: "상태" })
        .setDescription("On or off; leave empty to flip it")
        .setDescriptionLocalizations({ ko: "켜기 / 끄기 (비우면 반대로)" })
        .setRequired(false)
        .addChoices({ name: "켜기", value: "on" }, { name: "끄기", value: "off" })
    )
    .toJSON(),
];

export async function registerSlashCommands(client: Client<true>): Promise<void> {
  try {
    await client.application.commands.set(COMMANDS);
    console.log(`[commands] registered: ${COMMANDS.map((c) => `/${c.name}`).join(", ")}`);
  } catch (err) {
    // A failed registration only costs the commands; chat goes on as before.
    console.error("[commands] registration failed:", err);
  }
}

export async function handleInteraction(interaction: Interaction, ownerUserId: string): Promise<void> {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "model" && interaction.commandName !== "notify") return;

  if (interaction.user.id !== ownerUserId) {
    await interaction.reply({ content: "이건 주인님만 쓸 수 있어.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === "notify") {
    const kind = interaction.options.getString("kind");
    const state = interaction.options.getString("state");
    let head = "";
    if (isNotifyKey(kind)) {
      const on = state === "on" ? true : state === "off" ? false : !notifyOn(kind);
      setNotify(kind, on);
      console.log(`[commands] notify ${kind} -> ${on ? "on" : "off"}`);
      head = `${notifyLabel(kind)}을(를) ${on ? "켰어" : "껐어"}.\n\n`;
    }
    const running = runningTasksText();
    await interaction.reply({
      content: `${head}${describeNotify(notifyOn)}${running ? `\n\n지금 하는 작업:\n${running}` : ""}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const before = chatModelKey();
  const asked = interaction.options.getString("version");
  const next: ChatModelKey = isChatModelKey(asked) ? asked : before === "3.8" ? "3.0" : "3.8";
  setChatModel(next);
  console.log(`[commands] chat model ${CHAT_MODELS[before]} -> ${CHAT_MODELS[next]}`);

  const content =
    next === before
      ? `이미 ${LABELS[next]}(${CHAT_MODELS[next]})를 쓰고 있어.`
      : `모델을 ${LABELS[before]} → ${LABELS[next]}(${CHAT_MODELS[next]})로 바꿨어. 다음 메시지부터 전부 이걸로 해.`;
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}
