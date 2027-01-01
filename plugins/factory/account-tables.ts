// What is kept of a factory's accounts on GitHub: a table of its own. No key and no token, only where a key lies.

import { evolveTable, json, type Static } from "@earendil-works/pi-roam/v1";
import { Accounts, FirstAccounts } from "./accounts.ts";
import { FactoryId } from "./contract.ts";
import { factoryPlugin } from "./plugin.ts";

export const FirstAccountRows = factoryPlugin.table("accounts", {
	version: 1,
	columns: { factory: FactoryId, accounts: json(FirstAccounts, { version: 1 }) },
	key: ["factory"],
});

/** Version 2: who approves. */
export const AccountRows = evolveTable(FirstAccountRows, (t) =>
	t.json(
		"accounts",
		json(Accounts, {
			version: 2,
			// biome-ignore lint/nursery/noUnsafeTypeAssertion: what version 1 stored
			migrate: (old) => ({ ...(old as Static<typeof FirstAccounts>), approve: [] }),
		}),
	),
);
