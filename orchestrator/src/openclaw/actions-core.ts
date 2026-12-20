// The one-time tickets that tie an action OpenClaw allowed to the request Shiro actually made. No
// network, no clock of its own.
//
// Shiro issues a ticket for exactly one request (which action, with which arguments) and keeps the work
// to do with it. When OpenClaw's tool hands the action back, the ticket must exist, be unused, be fresh,
// and the arguments must be the same ones: otherwise nothing runs. So the executor runs only what Shiro
// asked for, only once, and only after it went through OpenClaw.

export const TICKET_MS = 2 * 60_000;

export type Ticket<T> = { tool: string; args: string; at: number; work: () => Promise<T> };

/** Arguments compared as written, keys in order, without the ticket itself. */
export function canonical(args: Record<string, unknown>): string {
  const { ticket: _t, ...rest } = args;
  const keys = Object.keys(rest).filter((k) => rest[k] !== undefined && rest[k] !== null).sort();
  return JSON.stringify(keys.map((k) => [k, rest[k]]));
}

export class Tickets<T> {
  private open = new Map<string, Ticket<T>>();

  issue(id: string, tool: string, args: Record<string, unknown>, work: () => Promise<T>, now: number): void {
    this.sweep(now);
    this.open.set(id, { tool, args: canonical(args), at: now, work });
  }

  /** The work for a handed-back action, used up; or why it is refused. */
  redeem(tool: string, params: Record<string, unknown>, now: number): { work: () => Promise<T> } | { refused: string } {
    const id = typeof params.ticket === "string" ? params.ticket : "";
    const t = this.open.get(id);
    if (!t) return { refused: "unknown or used ticket" };
    this.open.delete(id);
    if (now - t.at > TICKET_MS) return { refused: "ticket expired" };
    if (t.tool !== tool) return { refused: "ticket is for another action" };
    if (t.args !== canonical(params)) return { refused: "arguments differ from Shiro's request" };
    return { work: t.work };
  }

  cancel(id: string): void {
    this.open.delete(id);
  }

  private sweep(now: number) {
    for (const [id, t] of this.open) if (now - t.at > TICKET_MS) this.open.delete(id);
  }
}
