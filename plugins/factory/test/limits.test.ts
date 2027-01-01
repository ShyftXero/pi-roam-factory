// How much a factory does at once: what counts, and on a real server that a limit holds work back and lets it go on.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { atLimit, inFlight } from "../at-limit.ts";
import type { FactoryId } from "../contract.ts";
import type { State } from "../engine/shapes.ts";
import { bash } from "./in-a-project.ts";
import { issue, nothing, start, World } from "./kit.ts";

const line = (number: number, state: State, change: { kind?: "pull" | "issue"; turn?: "" | "hold" } = {}) => ({
	name: "acme/shop",
	key: `acme/shop#${number}`,
	turn: change.turn ?? "",
	item: issue({ number, key: `acme/shop#${number}`, state, kind: change.kind ?? "issue" }),
});
const busy = (number: number, task: "code" | "review", asking = false) => ({
	name: "acme/shop",
	key: `acme/shop#${number}`,
	task,
	asking,
});

describe("what counts", () => {
	it("as in flight is each issue that is begun, once, without its pull request or what waits elsewhere", () => {
		const items = [
			line(1, "found"),
			line(2, "building"),
			line(3, "proposed"),
			line(4, "ready", { kind: "pull" }),
			line(5, "reviewing"),
			line(6, "merged"),
			line(7, "aside"),
			line(8, "stuck"),
			line(9, "proposed", { turn: "hold" }),
		];
		assert.equal(inFlight([], items), 2, "3 and 5: 2 waits for its agent still");
		assert.equal(inFlight([busy(2, "code"), busy(5, "review")], items), 3);
	});

	it("against a limit; 0 is none, and an agent that asks a person is none at work", () => {
		const two = [busy(1, "code"), busy(2, "review")];
		const at = (agents: number, work: number) => atLimit({ agents, work }, two, [line(3, "proposed")]);
		assert.deepEqual(at(0, 0), { agents: false, work: false });
		assert.deepEqual(at(3, 3), { agents: false, work: false });
		assert.deepEqual(at(2, 2), { agents: true, work: true });
		assert.equal(atLimit({ agents: 2, work: 0 }, [busy(1, "code", true), busy(2, "review")], []).agents, false);
	});
});

describe("on a server", () => {
	let world: World;
	beforeEach(async () => {
		world = await World.open();
	});
	afterEach(() => world?.close());

	/** Two issues that are to be built, the second with a branch of its own. */
	const two = () => [issue(), issue({ key: "acme/shop#8", number: 8, branch: "factory/8-wrap-it" })];
	const begins = (items: readonly ReturnType<typeof issue>[], ...begun: ReturnType<typeof issue>[]) =>
		world.says({
			answer: {
				...nothing,
				items: [...begun, ...items],
				actions: items.map((item) => start(item, { folder: world.clones })),
			},
		});
	const waiting = (factory: FactoryId, what: string | null) =>
		world.board(factory, `one that waits for ${what}`, (rows) => rows.some(({ waits }) => waits === what));

	it("the next agent waits while as many work as may, and no longer once more may", async () => {
		const factory = await world.factory([bash("sleep 600"), "Done."]);
		await world.with(factory, (held, ctx) => held.setLimits!({ agents: 1 }, ctx));
		begins(two());
		await world.only(factory, "code");
		const rows = await waiting(factory, "agents");
		assert.equal(rows.filter(({ waits }) => waits === null).length, 1);
		await world.with(factory, (held, ctx) => held.setLimits!({ agents: 2 }, ctx));
		await world.board(factory, "none that waits for that", (now) => now.every(({ waits }) => waits !== "agents"));
	});

	it("nothing new begins while as much is in flight as may, and the other limit stays as it is", async () => {
		const factory = await world.factory(["Done."]);
		await world.with(factory, async (held, ctx) => {
			await held.setLimits!({ agents: 5 }, ctx);
			await held.setLimits!({ work: 1 }, ctx);
			assert.deepEqual(await until(held.limits!, ({ work }) => work === 1, within("both", ctx)), {
				agents: 5,
				work: 1,
			});
		});
		const begun = issue({ key: "acme/shop#3", number: 3, state: "proposed", branch: "factory/3-it" });
		begins([issue()], begun);
		await world.only(factory, "code");
		await waiting(factory, "work");
		assert.equal(await world.made(), 0);
		await world.with(factory, (held, ctx) => held.setLimits!({ work: 0 }, ctx));
		await world.board(factory, "its session", (rows) => rows.some(({ building }) => building !== null));
	});
});
