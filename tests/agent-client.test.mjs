import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { approvalContract } from "./approval-contract.mjs";

const { ClaudeClient, claudeSignal } = await import("./.build/protocol/client.mjs");
const { ClaudeSession } = await import("./.build/session.mjs");
const { AGENT_CAPABILITIES, agentCan } = await import("./.build/protocol/types.mjs");
const { dropUnsafeArgValues, launchSignature, profileAgent, recordedAgent, settingsFromStores, splitSettings, DEFAULT_SETTINGS } = await import("./.build/settings-core.mjs");

const here = path.dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = path.join(here, "fake-cli.mjs");
const OPERATIONS = ["rewindConversation", "rewindFiles", "controlRequest", "stopTask", "getPlanUsage", "getContextUsage"];
const CAPABILITIES = ["branch", "rewindFiles", "clear", "control", "planUsage", "contextUsage", "stopTask"];
const SESSION = "0b5f1a3c-2d4e-4f60-8a7b-9c0d1e2f3a4b";

const quietCallbacks = (onStreamMessage = () => {}) => ({
	onStreamMessage,
	onPermissionRequest: async () => ({ behavior: "deny", message: "" }),
	onPermissionCancelled: () => {},
	onClose: () => {},
});

test("ADR-020: ClaudeClient is the claude AgentClient, with every capability and its operations", () => {
	const client = new ClaudeClient({ cliPath: "claude", cwd: "/v" }, quietCallbacks());
	assert.equal(client.agent, "claude");
	assert.deepEqual([...client.capabilities].sort(), [...CAPABILITIES].sort());
	for (const name of OPERATIONS) assert.equal(typeof client[name], "function", name);
});

test("ADR-020: ClaudeClient types readiness, mode reports, turn ends, the clear's reset and activity for the session", () => {
	const seen = [];
	const client = new ClaudeClient({ cliPath: "claude", cwd: "/v" }, quietCallbacks((msg, signal) => seen.push([msg.type, signal])));
	const route = (msg) => client["route"](msg);
	route({ type: "system", subtype: "init", session_id: SESSION, model: "m", permissionMode: "plan" });
	route({ type: "system", subtype: "init", session_id: 7, model: "", permissionMode: "" });
	route({ type: "system", subtype: "status", permissionMode: "default" });
	route({ type: "system", subtype: "compact_boundary" });
	route({ type: "system", subtype: "init", session_id: SESSION, slash_commands: ["compact", 7, "review"] });
	route({ type: "result", subtype: "success", session_id: SESSION });
	route({ type: "result", subtype: "success", session_id: "" });
	route({ type: "result", subtype: "error_during_execution", is_error: true, result: "boom", session_id: SESSION, num_turns: 3, duration_ms: 12, total_cost_usd: 0.5, usage: { input_tokens: 4 } });
	route({ type: "conversation_reset", trigger: "clear", session_id: SESSION });
	route({ type: "conversation_reset", trigger: "other" });
	route({ type: "assistant", message: { content: [] } });
	route({ type: "stream_event", event: {} });
	route({ type: "user", message: { role: "user", content: [{ type: "text", text: "hi" }] } });
	route({ type: "user", message: { role: "user", content: "<local-command-stdout>Set model</local-command-stdout>" } });
	route({ type: "result", subtype: "success", is_error: "true", session_id: SESSION, num_turns: "3", duration_ms: "12", total_cost_usd: "0.5" });
	route({ type: "result", subtype: "success", is_error: 1, session_id: SESSION });
	assert.deepEqual(seen, [
		["system", { kind: "ready", ready: { sessionId: SESSION, model: "m", permissionMode: "plan" } }],
		["system", { kind: "ready", ready: { sessionId: undefined, model: undefined, permissionMode: undefined } }],
		["system", { kind: "status", permissionMode: "default" }],
		["system", null],
		["system", { kind: "ready", ready: { sessionId: SESSION, model: undefined, permissionMode: undefined, commands: ["compact", "review"] } }],
		["result", { kind: "turnEnd", outcome: { sessionId: SESSION, failed: false } }],
		["result", { kind: "turnEnd", outcome: { sessionId: null, failed: false } }],
		[
			"result",
			{ kind: "turnEnd", outcome: { sessionId: SESSION, failed: true, error: "boom", unfinished: true, numTurns: 3, durationMs: 12, costUsd: 0.5, usage: { input_tokens: 4 } } },
		],
		["conversation_reset", { kind: "reset" }],
		["conversation_reset", null],
		["assistant", { kind: "activity" }],
		["stream_event", { kind: "activity" }],
		["user", { kind: "activity" }],
		["user", null],
		["result", { kind: "turnEnd", outcome: { sessionId: SESSION, failed: false } }],
		["result", { kind: "turnEnd", outcome: { sessionId: SESSION, failed: false } }],
	]);
});

/** A client of an agent with no optional capability, driven by the test through `emit`. */
function bareClient() {
	const state = { callbacks: null, sent: [] };
	const factory = (_options, callbacks) => {
		state.callbacks = callbacks;
		return {
			agent: "codex",
			capabilities: new Set(),
			running: true,
			start() {},
			sendUserMessage: (content) => state.sent.push(content),
			interrupt: async () => {},
			setPermissionMode: async () => {},
			setModel: async () => {},
			stop: async () => {},
		};
	};
	return { state, factory };
}

function bareSession(events = {}) {
	const { state, factory } = bareClient();
	const busy = [];
	const session = new ClaudeSession(
		{ cliPath: "codex", cwd: "/v", agent: "codex" },
		{
			onStreamMessage: () => {},
			onPermissionRequest: async () => ({ behavior: "deny", message: "" }),
			onPermissionCancelled: () => {},
			onBusyChanged: (value, ended) => busy.push([value, ended]),
			onEnded: () => {},
			...events,
		},
		"profile-1",
		factory
	);
	return { session, state, busy };
}

test("ADR-020: the session refuses at the action each operation its client's agent does not offer", async () => {
	const { session } = bareSession();
	try {
		assert.equal(session.agent, "codex");
		session.warmUp();
		assert.equal(session.liveClient.agent, "codex");
		await assert.rejects(session.control({ subtype: "get_settings" }), /does not support control/);
		await assert.rejects(session.rewindFiles(SESSION, true), /does not support rewindFiles/);
		await assert.rejects(session.stopTask("t1"), /does not support stopTask/);
		await assert.rejects(session.probe(), /does not support contextUsage/);
		assert.equal(await session.contextUsage(), null);
		assert.equal(session.usageClient, null);
	} finally {
		session.dispose();
	}
});

test("ADR-020: the session takes readiness and a turn's end from the client's signal, not the message's shape", () => {
	const reached = [];
	const { session, state, busy } = bareSession({ onReached: () => reached.push(true) });
	try {
		session.send("hi");
		assert.deepEqual(state.sent, ["hi"]);
		state.callbacks.onStreamMessage({ type: "thread/started" }, { kind: "ready", ready: { sessionId: SESSION, model: "gpt", permissionMode: "default" } });
		assert.equal(session.sessionId, SESSION);
		assert.deepEqual(reached, [true]);
		assert.deepEqual(session.effective, { permissionMode: "default", model: "gpt" });
		state.callbacks.onStreamMessage({ type: "turn/completed" }, { kind: "turnEnd", outcome: { sessionId: null } });
		assert.equal(session.busy, false);
		state.callbacks.onStreamMessage({ type: "item/agentMessage/delta" }, { kind: "activity" });
		assert.equal(session.busy, true);
		// A message with no signal changes nothing, whatever its shape.
		state.callbacks.onStreamMessage({ type: "result", session_id: SESSION }, null);
		assert.equal(session.busy, true);
		assert.deepEqual(busy, [[true, undefined], [false, "result"], [true, undefined]]);
	} finally {
		session.dispose();
	}
});

test("ADR-020: a session is Claude Code's by default, and its plan-usage client exists only while a process runs", async () => {
	const session = new ClaudeSession(
		{ cliPath: FAKE_CLI, cwd: here },
		{ ...quietCallbacks(), onBusyChanged: () => {}, onEnded: () => {} },
		"profile-1"
	);
	try {
		assert.equal(session.agent, "claude");
		assert.equal(session.usageClient, null);
		session.warmUp();
		assert.equal(session.liveClient.agent, "claude");
		assert.equal(typeof session.usageClient.getPlanUsage, "function");
	} finally {
		session.dispose();
		await session.closed;
	}
});

/** Settings from this device's object holding `profiles` (CLI profiles are device-local by default). */
const withProfiles = (profiles) => settingsFromStores({}, { localGroups: ["cli"], cliProfiles: profiles });
const UNKNOWN_AGENTS = ["Codex", "codex ", "gemini", ["codex"], null, 7, { name: "codex" }];

test("PRD-006.R1: a profile with no agent stored is a Claude Code profile; a known stored agent is kept", () => {
	const settings = withProfiles([
		{ id: "a", name: "Old", cliPath: "", useWsl: false },
		{ id: "b", name: "Claude", cliPath: "", useWsl: false, agent: "claude" },
		{ id: "c", name: "Codex", cliPath: "", useWsl: false, agent: "codex" },
	]);
	assert.deepEqual(settings.cliProfiles.map((profile) => [profile.id, profile.agent]), [["a", undefined], ["b", "claude"], ["c", "codex"]]);
	assert.ok(!("agent" in settings.cliProfiles[0]), "an absent agent stays absent");
	assert.deepEqual(settings.cliProfiles.map(profileAgent), ["claude", "claude", "codex"]);
});

test("ADR-020: a stored agent this version does not know fails closed: kept verbatim, read as unknown, offering nothing", () => {
	const settings = withProfiles(UNKNOWN_AGENTS.map((agent, i) => ({ id: `p${i}`, name: "Odd", cliPath: "/bin/odd", useWsl: false, agent })));
	assert.deepEqual(settings.cliProfiles.map((profile) => profile.agent), UNKNOWN_AGENTS);
	assert.deepEqual(settings.cliProfiles.map(profileAgent), UNKNOWN_AGENTS.map(() => "unknown"));
	assert.ok(settings.cliProfiles.every((profile) => profile.cliPath === "/bin/odd"), "its CLI path is kept for the profile, never launched");
	for (const capability of CAPABILITIES) assert.equal(agentCan("unknown", capability), false, capability);
	assert.equal(recordedAgent("unknown"), "unknown");
	assert.equal(dropUnsafeArgValues({ sessionId: null, agent: "unknown" }).agent, "unknown", "what this version records stays");
});

test("ADR-020: an unknown stored agent survives a save and load round trip, sharing no object with the stored copy", () => {
	const stored = UNKNOWN_AGENTS.map((agent, i) => ({ id: `p${i}`, name: "Odd", cliPath: "", useWsl: false, agent }));
	const first = withProfiles(stored);
	assert.notEqual(first.cliProfiles[3].agent, stored[3].agent, "an object agent is a copy");
	const { synced, local } = splitSettings(first);
	const again = settingsFromStores(JSON.parse(JSON.stringify(synced)), JSON.parse(JSON.stringify(local)));
	assert.deepEqual(again.cliProfiles.map((profile) => profile.agent), UNKNOWN_AGENTS);
	assert.deepEqual(again.cliProfiles.map(profileAgent), UNKNOWN_AGENTS.map(() => "unknown"));
});

test("ADR-020: a deeply nested stored agent loads without throwing, is bounded, and reads as unknown", () => {
	let deep = { toJSON: 0 };
	for (let i = 0; i < 20_000; i++) deep = [deep];
	const settings = withProfiles([{ id: "deep", name: "Deep", cliPath: "", useWsl: false, agent: deep }]);
	assert.equal(settings.cliProfiles.length, 1, "the profile is kept");
	assert.deepEqual(settings.cliProfiles.map(profileAgent), ["unknown"]);
	let depth = 0;
	for (let node = settings.cliProfiles[0].agent; Array.isArray(node); node = node[0]) depth++;
	assert.ok(depth > 0 && depth <= 64, `the copy is bounded, depth ${depth}`);
	assert.doesNotThrow(() => JSON.stringify(splitSettings(settings)));
	assert.deepEqual(withProfiles([{ id: "p", name: "P", cliPath: "", useWsl: false, agent: { a: [{ b: 1 }] } }]).cliProfiles[0].agent, { a: [{ b: 1 }] }, "a shallow value copies whole");
});

test("ADR-020: a session of an unknown agent starts no process", () => {
	const ended = [];
	const session = new ClaudeSession(
		{ cliPath: FAKE_CLI, cwd: here, agent: "unknown" },
		{ ...quietCallbacks(), onBusyChanged: () => {}, onEnded: (error) => ended.push(error) },
		"profile-1"
	);
	try {
		assert.throws(() => session.send("hi"), /No client can start the unknown agent/);
		assert.equal(session.generation, 0);
		assert.equal(agentCan(session.agent, "clear"), false);
	} finally {
		session.dispose();
	}
});

test("PRD-006.R1: a stored conversation keeps its agent; an unknown one reads as absent, Claude Code", () => {
	assert.equal(dropUnsafeArgValues({ sessionId: null, agent: "codex" }).agent, "codex");
	assert.equal(dropUnsafeArgValues({ sessionId: null, agent: "claude" }).agent, "claude");
	for (const bad of ["gpt", "", 7, null, {}]) assert.ok(!("agent" in dropUnsafeArgValues({ sessionId: null, agent: bad })), String(bad));
	assert.ok(!("agent" in dropUnsafeArgValues({ sessionId: null })));
});

test("PRD-006.R1: a record stores no agent for Claude Code, so files from before agents do not change; another agent is stored", () => {
	assert.equal(recordedAgent("claude"), undefined);
	assert.equal(recordedAgent("codex"), "codex");
	const conversation = { id: "c1", sessionId: null, agent: recordedAgent("claude") };
	assert.equal(JSON.stringify(conversation), JSON.stringify({ id: "c1", sessionId: null }));
});

test("ADR-020: the static capability table is what each client reports, and a guarded call on a cold session spawns nothing", async () => {
	const client = new ClaudeClient({ cliPath: "claude", cwd: "/v" }, quietCallbacks());
	assert.deepEqual([...client.capabilities].sort(), [...AGENT_CAPABILITIES.claude].sort());
	assert.deepEqual([...AGENT_CAPABILITIES.codex], []);
	for (const capability of CAPABILITIES) {
		assert.equal(agentCan("claude", capability), true, capability);
		assert.equal(agentCan("codex", capability), false, capability);
	}
	let spawned = 0;
	const session = new ClaudeSession(
		{ cliPath: "codex", cwd: "/v", agent: "codex" },
		{ ...quietCallbacks(), onBusyChanged: () => {}, onEnded: () => {} },
		"profile-1",
		(options, callbacks) => {
			spawned++;
			return bareClient().factory(options, callbacks);
		}
	);
	try {
		await assert.rejects(session.control({ subtype: "get_settings" }), /does not support control/);
		await assert.rejects(session.rewindFiles(SESSION, true), /does not support rewindFiles/);
		await assert.rejects(session.probe(), /does not support contextUsage/);
		assert.equal(spawned, 0, "nothing spawned for a refused call");
		assert.equal(session.running, false);
	} finally {
		session.dispose();
	}
});

test("ADR-020: writeClear on an agent without clear writes nothing and returns false, the clear's unwritten path", () => {
	const { session, state } = bareSession();
	try {
		session.warmUp();
		assert.equal(session.writeClear(), false);
		assert.deepEqual(state.sent, []);
	} finally {
		session.dispose();
	}
});

test("ADR-020: the default client factory starts only Claude Code: a codex session launches nothing with Claude flags", async () => {
	const ended = [];
	const session = new ClaudeSession(
		{ cliPath: FAKE_CLI, cwd: here, agent: "codex" },
		{ ...quietCallbacks(), onBusyChanged: () => {}, onEnded: (error) => ended.push(error) },
		"profile-1"
	);
	try {
		session.warmUp();
		assert.match(ended[0] ?? "", /No client can start the codex agent/);
		assert.throws(() => session.send("hi"), /No client can start the codex agent/);
		assert.equal(session.running, false);
		assert.equal(session.liveClient, null);
	} finally {
		session.dispose();
		await session.closed;
	}
});

test("ADR-020: a signal with no message reaches the session's events, and readiness that comes alone counts", () => {
	const seen = [];
	const reached = [];
	const { session, state } = bareSession({ onStreamMessage: (msg, signal) => seen.push([msg, signal]), onReached: () => reached.push(true) });
	try {
		session.warmUp();
		const ready = { kind: "ready", ready: { sessionId: SESSION } };
		state.callbacks.onStreamMessage(null, ready);
		assert.deepEqual(seen, [[null, ready]]);
		assert.deepEqual(reached, [true]);
		assert.equal(session.sessionId, SESSION);
	} finally {
		session.dispose();
	}
});

test("ADR-020: a profile's agent is part of the launch signature; absent and claude are the same launch", () => {
	const settings = (agent) => ({
		...DEFAULT_SETTINGS,
		cliProfiles: [{ id: "p", name: "P", cliPath: "", useWsl: false, ...(agent ? { agent } : {}) }],
	});
	assert.equal(launchSignature(settings(undefined)), launchSignature(settings("claude")));
	assert.notEqual(launchSignature(settings(undefined)), launchSignature(settings("codex")));
});

/** A ClaudeClient against the fake CLI's late-approval scenario, ended as `ending` says (`tests/approval-contract.mjs`). */
function lateApproval(ending, agentId) {
	let asked;
	let ended;
	let decide;
	let answers = 0;
	const askedNow = new Promise((resolve) => (asked = resolve));
	const endedNow = new Promise((resolve) => (ended = resolve));
	const env = { FAKE_CLI_SCENARIO: "late-approval", FAKE_CLI_ENDING: ending, ...(agentId ? { FAKE_CLI_AGENT_ID: agentId } : {}) };
	const client = new ClaudeClient(
		{ cliPath: FAKE_CLI, cwd: here, env },
		{
			onStreamMessage: (_msg, signal) => signal?.kind === "turnEnd" && ending === "result" && ended(),
			onPermissionRequest: () => {
				asked();
				if (ending === "none") ended();
				return new Promise((resolve) => (decide = resolve));
			},
			onPermissionCancelled: () => ending === "cancel" && ended(),
			onClose: () => ending === "close" && ended(),
		}
	);
	client.start();
	// What the client writes to the CLI: each control_response is a decision (no other request asks one here).
	const stdin = client["proc"].stdin;
	const write = stdin.write.bind(stdin);
	stdin.write = (chunk, ...rest) => {
		if (String(chunk).includes('"type":"control_response"')) answers++;
		return write(chunk, ...rest);
	};
	client.sendUserMessage("go", SESSION);
	return { asked: askedNow, ended: endedNow, decide: (decision) => decide(decision), answers: () => answers, close: () => client.stop() };
}

approvalContract("ClaudeClient", (ending) => lateApproval(ending));

test("ADR-020: a ClaudeClient request still open after a result, the main thread's or a subagent's, is still answered", async () => {
	for (const agentId of [undefined, "agent-bg"]) {
		const run = lateApproval("result", agentId);
		try {
			await run.asked;
			await run.ended;
			run.decide({ behavior: "allow", updatedInput: {} });
			await new Promise((resolve) => setTimeout(resolve, 50));
			assert.equal(run.answers(), 1, agentId ?? "main thread");
		} finally {
			await run.close();
		}
	}
});

test("ADR-020: a pending branch on an agent without branch is refused before a cold session spawns anything", () => {
	let spawned = 0;
	const session = new ClaudeSession(
		{ cliPath: "codex", cwd: "/v", agent: "codex" },
		{ ...quietCallbacks(), onBusyChanged: () => {}, onEnded: () => {} },
		"profile-1",
		(options, callbacks) => {
			spawned++;
			return bareClient().factory(options, callbacks);
		}
	);
	try {
		session.rewindOnStart(SESSION, () => null);
		assert.throws(() => session.send("hi"), /does not support branch/);
		assert.equal(spawned, 0);
		assert.equal(session.generation, 0);
	} finally {
		session.dispose();
	}
});

test("ADR-020: the default factory's refusal spends nothing: no process number, resume verdict, dropped resume or refusal event", () => {
	const asked = [];
	const refused = [];
	const ended = [];
	const session = new ClaudeSession(
		{ cliPath: FAKE_CLI, cwd: here, agent: "codex", resumeSessionId: SESSION },
		{
			...quietCallbacks(),
			onBusyChanged: () => {},
			onEnded: (error) => ended.push(error),
			mayResume: (id) => {
				asked.push(id);
				return "foreign";
			},
			onResumeRefused: (id) => refused.push(id),
		},
		"profile-1"
	);
	try {
		session.warmUp();
		assert.match(ended[0] ?? "", /No client can start the codex agent/);
		assert.equal(session.generation, 0);
		assert.deepEqual(asked, []);
		assert.deepEqual(refused, []);
		assert.equal(session.resumeLost, true, "the resume id is kept");
	} finally {
		session.dispose();
	}
});

test("ADR-020: a malformed user message gives no signal and the rest of the chunk still routes", () => {
	const seen = [];
	const client = new ClaudeClient({ cliPath: "claude", cwd: "/v" }, quietCallbacks((msg, signal) => seen.push([msg.type, signal])));
	const malformed = [{ type: "user" }, { type: "user", message: null }, { type: "user", message: {} }, { type: "user", message: { content: 7 } }];
	for (const message of malformed) assert.equal(claudeSignal(message), null, JSON.stringify(message));
	assert.deepEqual(claudeSignal({ type: "user", message: { content: [null, { type: "text", text: "hi" }] } }), { kind: "activity" });
	client["handleStdout"](
		[...malformed, { type: "result", subtype: "success", session_id: SESSION }].map((message) => JSON.stringify(message)).join("\n") + "\n"
	);
	assert.deepEqual(seen.at(-1), ["result", { kind: "turnEnd", outcome: { sessionId: SESSION, failed: false } }]);
	assert.equal(seen.length, malformed.length + 1);
});

test("ADR-020: only a ready signal counts as reaching the session; a failed resume's error result does not", () => {
	const reached = [];
	const { session, state } = bareSession({ onReached: () => reached.push(true) });
	try {
		session.send("hi");
		state.callbacks.onStreamMessage({ type: "result" }, { kind: "turnEnd", outcome: { sessionId: null, failed: true, unfinished: true, error: "No conversation found" } });
		state.callbacks.onStreamMessage({ type: "x" }, { kind: "activity" });
		state.callbacks.onStreamMessage({ type: "x" }, { kind: "status", permissionMode: "plan" });
		assert.deepEqual(reached, []);
		state.callbacks.onStreamMessage({ type: "x" }, { kind: "ready", ready: { sessionId: SESSION } });
		assert.deepEqual(reached, [true]);
	} finally {
		session.dispose();
	}
});
