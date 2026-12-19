// mineflayer remembers ONE stateId, taken from whichever window_items / set_slot packet came
// last, and puts it on every window_click. The server keeps a separate counter per window, and
// while a crafting table is open it also keeps sending set_slot for the player's own window (0).
// So every click carried the wrong stateId, the server took each one for out of date and sent the
// whole window again, and that resend overwrote the client's idea of what is on the cursor.
// Result seen live: the second stick of a pickaxe was a plank, the result slot stayed empty, and
// bot.craft returned without an error.
//
// This remembers the stateId per window and puts the right one on each click.

function fixWindowStateIds(bot) {
  const latest = new Map();
  const note = (packet) => {
    if (typeof packet.windowId === "number" && packet.windowId >= 0 && typeof packet.stateId === "number") {
      latest.set(packet.windowId, packet.stateId);
    }
  };
  bot._client.on("window_items", note);
  bot._client.on("set_slot", note);
  bot._client.on("open_window", (packet) => latest.delete(packet.windowId));

  const write = bot._client.write.bind(bot._client);
  bot._client.write = (name, data, ...rest) => {
    // stateId -1 is mineflayer's own "send me the whole window" ping; leave it alone.
    if (name === "window_click" && data && data.stateId !== -1 && latest.has(data.windowId)) {
      data = { ...data, stateId: latest.get(data.windowId) };
    }
    return write(name, data, ...rest);
  };
}

module.exports = { fixWindowStateIds };
