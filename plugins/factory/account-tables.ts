// What is kept of a factory's accounts on GitHub: a table of its own. No key and no token, only where a key lies.

import { json } from "@earendil-works/pi-roam/v1";
import { Accounts } from "./accounts.ts";
import { FactoryId } from "./contract.ts";
import { factoryPlugin } from "./plugin.ts";

export const AccountRows = factoryPlugin.table("accounts", {
	version: 1,
	columns: { factory: FactoryId, accounts: json(Accounts, { version: 1 }) },
	key: ["factory"],
});
