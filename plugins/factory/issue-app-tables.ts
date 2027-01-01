// What is kept of the apps whose issues count: a table of its own, a row per factory that names some. A change is a new
// version of it.

import { json } from "@earendil-works/pi-roam/v1";
import { FactoryId } from "./contract.ts";
import { factoryPlugin } from "./plugin.ts";
import { Texts } from "./stored-values.ts";

export const IssueAppRows = factoryPlugin.table("issue-apps", {
	version: 1,
	columns: { factory: FactoryId, apps: json(Texts, { version: 1 }) },
	key: ["factory"],
});
