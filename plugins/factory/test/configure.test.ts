// A chat that sets a factory up: what it changes at once in the name of the person who wrote, what it asks for with a
// card, and who gets neither.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, until } from "@earendil-works/pi-roam/v1";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import { type AccountsAsked, NO_ACCOUNTS } from "../accounts.ts";
import { ChatRule } from "../chat-rule.ts";
import type { FactoryId } from "../contract.ts";
import { askingForEachTest, asks, location, personOf, press, theCard, working, world } from "./asking.ts";
import { chatIn, projectWithAFactory, script } from "./in-a-project.ts";
import { resultsOf, SHOP } from "./kit.ts";

askingForEachTest();

/** What a chat of the person's in Pi hears from `tool`. */
async function hears(tool: "settings" | "configure", args: object): Promise<string> {
	const call = `return await tools.souliane__factory__factory__${tool}(${JSON.stringify(args)});`;
	const session = await chatIn(world, world.pi, location(), await world.model([script(call), "Done."]));
	const [said] = resultsOf(await world.transcript(session, "the answer", (now) => resultsOf(now).length > 0));
	return said!;
}

/** What is set, as the page has it. */
const now = (factory: FactoryId) =>
	world.with(factory, async (held, ctx) => ({
		settings: await until(held.settings!, () => true, ctx),
		fallbacks: await until(held.fallbacks!, () => true, ctx),
		steps: await until(held.steps!, () => true, ctx),
		loops: await until(held.loops!, () => true, ctx),
		accounts: await until(held.accounts!, () => true, ctx),
		issueApps: await until(held.issueApps!, () => true, ctx),
	}));

const REVIEW: AccountsAsked = { role: "review", accounts: ["shop-review 22 ~/keys/review.pem"] };

describe("a chat", () => {
	it("changes at once what the person could on the page, and reads it", async () => {
		const { factory } = await projectWithAFactory(world, location());
		const [model, second] = [await world.model(["Done."]), await world.model(["Done."])];
		await world.with(factory, (held, ctx) => held.changeSettings!({ privateWords: ["mine"] }, ctx));
		const said = await hears("configure", {
			model,
			fallbacks: [second],
			steps: [{ step: "review", minutes: 60 }],
			instructions: [{ loop: "review", text: "Look twice." }],
			tries: 3,
			limits: { agents: 4 },
			held_labels: ["later"],
			epics_wait: false,
			add_private_words: ["secret"],
			check_repositories: true,
		});
		assert.match(
			said,
			/Changed: fallbacks, model, tries, heldLabels, epicsWait, limits, private words, step review, instruction of review, checks\./,
		);
		const is = await now(factory);
		assert.deepEqual([is.settings.model, is.settings.tries, is.fallbacks], [model, 3, [second]]);
		assert.deepEqual(is.settings.privateWords, ["mine", "secret"]);
		assert.deepEqual([is.settings.heldLabels, is.settings.epicsWait], [["later"], false]);
		assert.match(await hears("settings", {}), /heldLabels\W+later\W+epicsWait\W+false/);
		assert.match(await hears("settings", {}), /agents\D{1,6}4,\W*work\D{1,6}0/);
		assert.equal(is.steps.find(({ step }) => step === "review")?.minutes, 60);
		assert.equal(is.loops.find(({ loop }) => loop === "review")?.instruction, "Look twice.");
		const read = await hears("settings", {});
		for (const part of [factory, "Look twice.", second.provider, SHOP, "issue_apps"])
			assert.ok(read.includes(part), part);
	});

	it("hears what was done before something was refused, and that nothing was named", async () => {
		await projectWithAFactory(world, location());
		assert.match(await hears("configure", {}), /Nothing to change was named/);
		const refused = {
			tries: 2,
			remove_repositories: ["acme/nowhere"],
			instructions: [{ loop: "none", text: "No." }],
		};
		assert.match(await hears("configure", refused), /Changed: tries\. Then it stopped: /);
	});

	it("can't take a private word away, nor let chats work themselves again", async () => {
		await projectWithAFactory(world, location());
		for (const change of [{ private_words: [] }, { chats_hand_over: false }, { merge: "by-itself" }])
			assert.doesNotMatch(await hears("configure", change), /^.{0,20}Changed/);
	});

	it("does nothing for who may not change the settings, or in a session of the factory's own", async () => {
		const { factory } = await working();
		const viewer = await person(world.server, { name: "Ada", in: [world.pi], role: "viewer" }, BACKGROUND_CONTEXT);
		assert.ok(viewer.kind === "person");
		const chat = await chatIn(world, world.pi, location(), await world.model(["Done."]));
		const from = (session: typeof chat, who = personOf()) =>
			world.server.client({ kind: "worker", session }, BACKGROUND_CONTEXT).then((worker) =>
				worker.root(async (ctx) => {
					const rule = await ctx.get(ChatRule, { session });
					return rule.configure({ person: who, factory, change: { tries: 5 } }, ctx);
				}, BACKGROUND_CONTEXT),
			);
		await assert.rejects(from(chat, viewer.person), /no such factory whose settings this person may change/);
		await from(chat);
		assert.equal((await now(factory)).settings.tries, 5);
	});
});

describe("a chat that asks for other accounts on GitHub", () => {
	it("gets a card that says what they do, and the yes sets them", async () => {
		const { factory } = await projectWithAFactory(world, location());
		assert.match((await asks({ accounts: REVIEW })).said, /A card in their Inbox/);
		const { request, text } = await theCard();
		assert.match(text, /^Shall the factory in “Shop” post its reviews as shop-review\[bot\] from now on\?/);
		assert.match(text, /sets the check review\/shop-review on the commit/);
		assert.deepEqual((await now(factory)).accounts, NO_ACCOUNTS);
		await press(request, { choice: "Yes" });
		await world.with(factory, (held, ctx) =>
			until(held.accounts!, ({ review }) => review[0]?.name === "shop-review", within("the account", ctx)),
		);
		assert.match((await asks({ accounts: REVIEW })).said, /It does so already/);
	});

	it("gets a card for who approves, which says that nobody approves their own", async () => {
		await projectWithAFactory(world, location());
		const accounts = ["shop-review 22 ~/keys/review.pem", "robin"];
		await asks({ accounts: { role: "approve", accounts } });
		const { text } = await theCard();
		assert.match(text, /approve what passed its review as shop-review\[bot\], then robin from now on\?/);
		assert.match(text, /Nobody approves a pull request they opened/);
		assert.match(
			(await asks({ accounts: { role: "approve", accounts: [] } })).said,
			/is open already|does so already/,
		);
	});

	it("is told on the card that what an account approved stays once that is taken off", async () => {
		const { factory } = await projectWithAFactory(world, location());
		await asks({ accounts: { role: "approve", accounts: ["shop-review 22 ~/keys/review.pem"] } });
		const { request, text } = await theCard();
		assert.doesNotMatch(text, /approved stays/);
		await press(request, { choice: "Yes" });
		await world.with(factory, (held, ctx) =>
			until(held.accounts!, ({ approve }) => approve[0]?.name === "shop-review", within("the account", ctx)),
		);
		await asks({ accounts: { role: "approve", accounts: [] } });
		assert.match((await theCard()).text, /What shop-review\[bot\] approved stays, .* Dismiss it on GitHub/);
	});

	it("may ask for each role and for the apps side by side, each once, and a yes to one leaves the others", async () => {
		const { factory } = await projectWithAFactory(world, location());
		await asks({ accounts: REVIEW });
		await asks({ accounts: { role: "dev", accounts: ["robin"] } });
		await asks({ issue_apps: ["helper"] });
		const cards = await world.cards(3);
		assert.match((await asks({ accounts: REVIEW })).said, /A card like this is open already/);
		assert.match((await asks({ merge: "by-itself" })).said, /A card like this is open already/);
		for (const { request } of cards) await press(request, { choice: "Yes" });
		await world.with(factory, async (held, ctx) => {
			await until(held.accounts!, ({ dev, review }) => dev.length + review.length === 2, within("both", ctx));
			await until(held.issueApps!, (apps) => apps.length === 1, within("the apps", ctx));
		});
	});

	it("hears at once where one doesn't work, with no card", async () => {
		const { factory } = await projectWithAFactory(world, location());
		world.engine.accountFails = "acme/shop: no sign-in as shop-review: its key can't be read";
		assert.match(
			(await asks({ accounts: REVIEW })).said,
			/Nothing was changed: acme\/shop: no sign-in as shop-review/,
		);
		await world.cards(0);
		await assert.rejects(
			world.with(factory, (held, ctx) => held.setAccounts!(REVIEW, ctx)),
			/its key can't be read/,
		);
		assert.deepEqual((await now(factory)).accounts, NO_ACCOUNTS);
	});

	it("gets a card for the apps whose issues count, too", async () => {
		const { factory } = await projectWithAFactory(world, location());
		await asks({ issue_apps: ["Shop-Helper"] });
		const { request, text } = await theCard();
		assert.match(text, /build issues that shop-helper wrote without asking you first\?/);
		await press(request, { choice: "Yes" });
		await world.with(factory, (held, ctx) =>
			until(held.issueApps!, (apps) => apps.join() === "shop-helper", within("the apps", ctx)),
		);
	});
});

it("accounts are told to the engine, stay over a restart, and the next role leaves them", async () => {
	const { factory } = await working();
	await world.with(factory, async (held, ctx) => {
		await held.setAccounts!(REVIEW, ctx);
		await held.setAccounts!({ role: "dev", accounts: ["robin"] }, ctx);
	});
	await world.restart();
	const { accounts } = await now(factory);
	assert.deepEqual([accounts.dev[0]?.name, accounts.review[0]?.name], ["robin", "shop-review"]);
	assert.deepEqual(accounts.approve, []);
	await world.ran(factory, "code");
	assert.deepEqual(world.asked().at(-1)?.input.settings.accounts, accounts);
});
