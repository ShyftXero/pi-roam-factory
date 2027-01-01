// The apps whose issues count, on a real server: kept per factory, told to the engine, and changed by who may.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT, until } from "@earendil-works/pi-roam/v1";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import type { FactoryId } from "../contract.ts";
import { appsIn, areApps } from "../issue-apps.ts";
import { World } from "./kit.ts";

let world: World;
beforeEach(async () => {
	world = await World.open();
});
afterEach(async () => {
	assert.deepEqual(world?.server.errors, []);
	await world?.close();
});

const set = (factory: FactoryId, ...apps: string[]) =>
	world.with(factory, (held, ctx) => held.setIssueApps!({ apps }, ctx));
/** The apps of a factory once they are `apps`; a wait that ends in an error otherwise. */
const once = (factory: FactoryId, apps: readonly string[]) =>
	world.with(factory, (held, ctx) =>
		until(held.issueApps!, (now) => now.join() === apps.join(), within("the apps", ctx)),
	);

it("are none at first, belong to one factory, and stay over a restart", async () => {
	const [one, other] = [await world.factory([], []), await world.factory([], [])];
	assert.deepEqual(await once(one, []), []);
	await set(one, "my-helper", "Helper", "helper");
	await world.restart();
	assert.deepEqual(await once(one, ["helper", "my-helper"]), ["helper", "my-helper"]);
	assert.deepEqual(await once(other, []), []);
	await set(one);
	assert.deepEqual(await once(one, []), []);
});

it("are refused where one is no app's name", async () => {
	const factory = await world.factory([], []);
	for (const name of ["helper[bot]", "a b", "-a", ""]) await assert.rejects(set(factory, name));
});

it("are changed only by who may change the settings", async () => {
	const factory = await world.factory([], []);
	for (const [role, may] of [
		["viewer", false],
		["participant", false],
		["editor", true],
	] as const) {
		const who = await person(world.server, { name: role, in: [world.pi], role }, BACKGROUND_CONTEXT);
		const there = await world.as(async (ctx) => {
			const held = await world.hold(factory, ctx);
			await until(held.issueApps!, () => true, within("the apps", ctx));
			return held.setIssueApps !== undefined;
		}, who);
		assert.equal(there, may, role);
	}
});

it("are read as people write them", () => {
	assert.deepEqual(appsIn(" @My-App[bot] \n\nmy-app\nother"), ["my-app", "other"]);
	assert.ok(areApps(["my-app"]) && areApps([]));
	assert.ok(!areApps(["my app"]) && !areApps(["a--b"]) && !areApps(Array.from({ length: 21 }, (_, at) => `a${at}`)));
});
