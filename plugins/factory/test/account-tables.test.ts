// Accounts stored before somebody could approve keep their roles, and nobody approves.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	obj,
	query,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { onStore } from "../../shared/test/on-store.ts";
import { AccountRows, FirstAccountRows } from "../account-tables.ts";
import { factoryPlugin } from "../plugin.ts";
import { THING } from "./rows.ts";

const Store = factoryPlugin.local("store", {
	version: 1,
	params: {},
	members: { write: method(), read: method(obj({}), arr(unknown())) },
});
const robin = { kind: "user", name: "robin", id: 5 } as const;
const before = { dev: [robin], review: [], general: [robin] };

const facetOf = (table: typeof FirstAccountRows | typeof AccountRows) =>
	defineFacet((host) => {
		host.serve(Store, (_params, self) => {
			const rows = self.table(table as typeof FirstAccountRows);
			return {
				write: (ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { factory: THING, accounts: before });
						return null;
					}, ctx),
				read: (_args, ctx) =>
					self.tx(
						async (tx) => [...(await tx.page(rows, query(table as typeof FirstAccountRows), 10)).items],
						ctx,
					),
			};
		});
	});

it("opens the accounts that version 1 stored", async () => {
	const folder = mkdtempSync(join(tmpdir(), "factory-store-"));
	try {
		const path = join(folder, "store.db");
		await onStore(path, facetOf(FirstAccountRows), async (host) =>
			(await host.get(Store, {}, context)).write(context),
		);
		const rows = await onStore(path, facetOf(AccountRows), async (host) =>
			(await host.get(Store, {}, context)).read({}, context),
		);
		assert.deepEqual(rows, [{ factory: THING, accounts: { ...before, approve: [] } }]);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});
