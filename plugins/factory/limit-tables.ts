// What is kept of a factory's limits: a table of its own, a row per factory that has some.

import { int } from "@earendil-works/pi-roam/v1";
import { FactoryId } from "./contract.ts";
import { factoryPlugin } from "./plugin.ts";

export const LimitRows = factoryPlugin.table("limits", {
	version: 1,
	columns: { factory: FactoryId, agents: int(), work: int() },
	key: ["factory"],
});
