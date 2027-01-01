// Which of a factory's limits are reached: pure, from its rows as they are now.

import type { Item, State } from "./engine/shapes.ts";
import type { ItemLine } from "./item-tables.ts";
import type { Limits } from "./limits.ts";
import type { SessionLine } from "./tables.ts";

/** `agents`: nobody more starts; `work`: no new issue or ticket is begun, while what is begun goes on. */
export type AtLimit = { readonly agents: boolean; readonly work: boolean };

/** An issue in one of these is built, and not yet done with. Before, its agent says so; `aside` and `stuck` wait for others. */
const BEGUN: readonly State[] = [
	"built",
	"proposed",
	"reviewing",
	"second-look",
	"findings",
	"fixing",
	"ready",
	"asked-to-merge",
	"merging",
];

type Busy = Pick<SessionLine, "asking" | "task" | "name" | "key">;
type Line = Pick<ItemLine, "name" | "key" | "turn"> & { readonly item: Pick<Item, "kind" | "state"> };

/** `busy`: its sessions that work or are still being stopped; `items`: all its work. */
export function atLimit({ agents, work }: Limits, busy: readonly Busy[], items: readonly Line[]): AtLimit {
	return {
		agents: agents > 0 && busy.filter(({ asking }) => !asking).length >= agents,
		work: work > 0 && inFlight(busy, items) >= work,
	};
}

/**
 * How many issues and tickets are begun. A pull request isn't counted beside the issue it came from, and one that somebody
 * else opened is none that the factory began. What a person put on hold is out of the count.
 */
export function inFlight(busy: readonly Busy[], items: readonly Line[]): number {
	const begun = items.filter(
		({ turn, item }) => item.kind !== "pull" && turn !== "hold" && BEGUN.includes(item.state),
	);
	const building = busy.filter(({ task }) => task === "code");
	return new Set([...begun, ...building].map(({ name, key }) => `${name} ${key}`)).size;
}
