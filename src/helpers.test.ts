import { afterEach, describe, expect, it, vi } from "vitest";
import { createSha256, printDocument } from "./helpers";
import { TypedDocumentString } from "./testing";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.doUnmock("graphql");
	vi.resetModules();
});

describe("createSha256", () => {
	it("hashes to the lowercase hex SHA-256", async () => {
		expect(await createSha256("abc")).toBe(
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
	});

	it("gives no hash without Web Crypto", async () => {
		vi.stubGlobal("crypto", undefined);

		expect(await createSha256("abc")).toBeUndefined();
	});
});

describe("printDocument", () => {
	it("returns a string document without loading graphql", async () => {
		vi.doMock("graphql", () => {
			throw new Error("graphql must not load for a string document");
		});
		const { printDocument: print } = await import("./helpers");

		expect(await print("query hello { hello }")).toBe("query hello { hello }");
		expect(await print(new TypedDocumentString("query hello { hello }"))).toBe(
			"query hello { hello }",
		);
	});

	it("prints an AST document", async () => {
		const { parse } = await import("graphql");

		expect(await printDocument(parse("query hello { hello }"))).toBe(
			"query hello {\n  hello\n}",
		);
	});
});
