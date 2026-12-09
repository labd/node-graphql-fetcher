import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { createSha256, pruneObject } from "./helpers";
import { initServerFetcher, initStrictServerFetcher } from "./server";
import { TypedDocumentString } from "./testing";

const query = new TypedDocumentString(`
	query myQuery {
		foo
		bar
	}
`);
const queryMutation = new TypedDocumentString(`
	mutation myMutation {
		foo
		bar
	}
`);

const hash = "e5276e0694f661ef818210402d06d249625ef169a1c2b60383acb2c42d45f7ae";

const data = { foo: "foo", bar: "bar" };
const response = { data: data, errors: undefined };

const successResponse = JSON.stringify(response);

const errorResponse = JSON.stringify({
	data: undefined,
	errors: [{ message: "PersistedQueryNotFound" }],
});

const nestedErrorResponse = JSON.stringify({
	errors: [
		{
			message: "Starship not found",
			locations: [
				{
					line: 3,
					column: 3,
				},
			],
			path: ["secondShip"],
		},
	],
	data: {
		firstShip: "3001",
		secondShip: null,
	},
});

const server = setupServer();
let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
	vi.useRealTimers();
	server.resetHandlers();
	fetchSpy?.mockRestore();
});
afterAll(() => server.close());

function spyOnFetch() {
	fetchSpy = vi.spyOn(globalThis, "fetch");
	return fetchSpy;
}

describe("gqlServerFetch", () => {
	it("should fetch a persisted query", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{ cache: "force-cache", next: { revalidate: 900 } },
		);

		const queryString = new URLSearchParams(
			pruneObject({
				op: "myQuery",
				variables: '{"myVar":"baz"}',
				extensions: `{"persistedQuery":{"version":1,"sha256Hash":"${hash}"}}`,
			}),
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenCalledWith(
			`https://localhost/graphql?${queryString}`,
			{
				method: "GET", // <- Note that for persisted queries, the method is 'GET'
				headers: new Headers({
					"Content-Type": "application/json",
				}),
				cache: "force-cache",
				next: { revalidate: 900 },
			},
		);
	});

	it("should persist the query if it wasn't persisted yet", async () => {
		const spy = spyOnFetch();
		let getCallCount = 0;
		server.use(
			http.get("https://localhost/graphql", () => {
				getCallCount++;
				return HttpResponse.text(errorResponse);
			}),
			http.post("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{
				next: { revalidate: 900 },
			},
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(2);
		expect(spy).toHaveBeenNthCalledWith(
			2,
			"https://localhost/graphql?op=myQuery",
			{
				method: "POST", // <- Note that when persisting the query, the method is 'POST'
				body: JSON.stringify({
					query: query.toString(),
					variables: { myVar: "baz" },
					extensions: {
						persistedQuery: {
							version: 1,
							sha256Hash: await createSha256(query.toString()),
						},
					},
				}),
				headers: new Headers({
					"Content-Type": "application/json",
				}),
				next: { revalidate: 900 },
			},
		);
	});

	it("should POST the full query when apq is disabled", async () => {
		const spy = spyOnFetch();
		server.use(
			http.post("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: false,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{ next: { revalidate: 900 } },
		);

		expect(gqlResponse).toEqual(response);
		// A single POST with the full query — no APQ GET round-trip or fallback
		// (a GET would fail msw's onUnhandledFrame: "error").
		expect(spy).toHaveBeenCalledTimes(1);
		const [calledUrl, calledInit] = spy.mock.calls[0] as [string, RequestInit];
		expect(calledUrl).toBe("https://localhost/graphql?op=myQuery");
		expect(calledInit.method).toBe("POST");
		const body = JSON.parse(calledInit.body as string);
		expect(body.query).toBe(query.toString());
		expect(body.variables).toEqual({ myVar: "baz" });
		expect(body.extensions?.persistedQuery).toBeUndefined();
	});

	it("should GET a documentId query even when apq is disabled", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		// apq is off (default), but a persisted operation (documentId) must still
		// use a cacheable GET rather than a POST.
		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			createDocumentId: () => "my-doc-id",
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{ next: { revalidate: 900 } },
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		const [calledUrl, calledInit] = spy.mock.calls[0] as [string, RequestInit];
		expect(calledInit.method).toBe("GET");
		expect(calledUrl).toContain("documentId=my-doc-id");
	});

	it("should skip persisted queries if operation is a mutation", async () => {
		const spy = spyOnFetch();
		server.use(
			http.post("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql");
		const gqlResponse = await gqlServerFetch(
			queryMutation,
			{ myVar: "baz" },
			{
				next: { revalidate: 900 },
			},
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenNthCalledWith(
			1,
			"https://localhost/graphql?op=myMutation",
			{
				method: "POST",
				body: JSON.stringify({
					query: queryMutation.toString(),
					variables: { myVar: "baz" },
					extensions: {
						persistedQuery: {
							version: 1,
							sha256Hash: await createSha256(queryMutation.toString()),
						},
					},
				}),
				headers: new Headers({
					"Content-Type": "application/json",
				}),
				next: { revalidate: 900 },
			},
		);
	});

	it("should fetch a persisted query without revalidate", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{ cache: "no-store", next: { revalidate: undefined } },
		);

		const queryString = new URLSearchParams(
			pruneObject({
				op: "myQuery",
				variables: '{"myVar":"baz"}',
				extensions: `{"persistedQuery":{"version":1,"sha256Hash":"${hash}"}}`,
			}),
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenCalledWith(
			`https://localhost/graphql?${queryString}`,
			{
				method: "GET", // <- Note that for persisted queries, the method is 'GET'
				headers: new Headers({
					"Content-Type": "application/json",
				}),
				cache: "no-store",
				next: { revalidate: undefined },
			},
		);
	});

	it("should fetch a with custom headers", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{ cache: "force-cache", next: { revalidate: 900 } },
			{
				headers: {
					"x-custom-header": "foo",
				},
			},
		);

		const queryString = new URLSearchParams(
			pruneObject({
				op: "myQuery",
				variables: '{"myVar":"baz"}',
				extensions: `{"persistedQuery":{"version":1,"sha256Hash":"${hash}"}}`,
			}),
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenCalledWith(
			`https://localhost/graphql?${queryString}`,
			{
				method: "GET", // <- Note that for persisted queries, the method is 'GET'
				headers: new Headers({
					"Content-Type": "application/json",
					"x-custom-header": "foo",
				}),
				cache: "force-cache",
				next: { revalidate: 900 },
			},
		);
	});

	it("should disable cache when disableCache is set", async () => {
		const spy = spyOnFetch();
		server.use(
			http.post("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			dangerouslyDisableCache: true,
		});
		const gqlResponse = await gqlServerFetch(
			query,
			{ myVar: "baz" },
			// These don't have impact due to dangerouslyDisableCache
			{ cache: "force-cache", next: { revalidate: 900 } },
		);

		expect(gqlResponse).toEqual(response);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy).toHaveBeenCalledWith("https://localhost/graphql?op=myQuery", {
			method: "POST", // <- Note that when caching is disabled, the method is 'POST'
			body: JSON.stringify({
				query: query.toString(),
				variables: { myVar: "baz" },
			}),
			headers: new Headers({
				"Content-Type": "application/json",
			}),
			cache: "no-store",
		});
	});

	it("should not use a default timeout duration if not set", async () => {
		const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});

		await gqlServerFetch(query, { myVar: "baz" }, {});

		expect(timeoutSpy).toHaveBeenCalledTimes(0);
		expect(spy).toHaveBeenCalledTimes(1);
		timeoutSpy.mockRestore();
	});

	it("should use the provided timeout duration", async () => {
		// A signal that never fires, as a real 1 ms timeout races the request.
		const timeoutSpy = vi
			.spyOn(AbortSignal, "timeout")
			.mockReturnValue(new AbortController().signal);
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			defaultTimeout: 1,
			apq: true,
		});

		await gqlServerFetch(query, { myVar: "baz" }, {});

		expect(timeoutSpy).toHaveBeenCalledTimes(1);
		expect(timeoutSpy).toHaveBeenCalledWith(1);
		expect(spy).toHaveBeenCalledTimes(1);

		const queryString = new URLSearchParams(
			pruneObject({
				op: "myQuery",
				variables: '{"myVar":"baz"}',
				extensions: `{"persistedQuery":{"version":1,"sha256Hash":"${hash}"}}`,
			}),
		);

		expect(spy).toHaveBeenCalledWith(
			`https://localhost/graphql?${queryString}`,
			{
				method: "GET", // <- Note that for persisted queries, the method is 'GET'
				headers: new Headers({
					"Content-Type": "application/json",
				}),
				cache: undefined,
				next: {},
				signal: expect.any(AbortSignal),
			},
		);
		timeoutSpy.mockRestore();
	});

	// This seems as if we test fetch itself but we're actually testing whether the fetcher properly propagates the fetch errors to the package consumers
	it("should throw when JSON can't be parsed", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text("<p>Not JSON</p>"),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});

		await expect(() =>
			gqlServerFetch(query, { myVar: "baz" }, {}),
		).rejects.toThrow();

		// It should not try to POST the query if the persisted query cannot be parsed
		expect(spy).toHaveBeenCalledTimes(1);
	});

	it("should throw when the server response is not ok", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () => HttpResponse.error()),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});

		await expect(() =>
			gqlServerFetch(query, { myVar: "baz" }, {}),
		).rejects.toThrow();

		// It should not try to POST the query if the persisted query cannot be parsed
		expect(spy).toHaveBeenCalledTimes(1);
	});

	it("should use the provided signal", async () => {
		const spy = spyOnFetch();
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initServerFetcher("https://localhost/graphql", {
			apq: true,
		});

		const controller = new AbortController();
		await gqlServerFetch(
			query,
			{ myVar: "baz" },
			{},
			{ signal: controller.signal },
		);

		expect(spy).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining({
				signal: controller.signal,
			}),
		);

		// It should not try to POST the query if the persisted query cannot be parsed
		expect(spy).toHaveBeenCalledTimes(1);
	});
});

describe("initStrictServerFetcher", () => {
	it("should return the data directory if no error occurred", async () => {
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(successResponse),
			),
		);

		const gqlServerFetch = initStrictServerFetcher(
			"https://localhost/graphql",
			{
				apq: true,
			},
		);
		const gqlResponse = await gqlServerFetch(
			query as any,
			{ myVar: "baz" },
			{ cache: "force-cache", next: { revalidate: 900 } },
		);

		expect(gqlResponse).toEqual(data);
	});
	it("should throw an aggregate error if a generic one occurred", async () => {
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(errorResponse),
			),
			http.post("https://localhost/graphql", () =>
				HttpResponse.text(errorResponse),
			),
		);

		const gqlServerFetch = initStrictServerFetcher("https://localhost/graphql");
		const promise = gqlServerFetch(
			query as any,
			{ myVar: "baz" },
			{ cache: "force-cache", next: { revalidate: 900 } },
		);

		await expect(promise).rejects.toThrow();
	});
	it("should return a response with a nested error thrown", async () => {
		server.use(
			http.get("https://localhost/graphql", () =>
				HttpResponse.text(nestedErrorResponse),
			),
		);

		const gqlServerFetch = initStrictServerFetcher(
			"https://localhost/graphql",
			{
				apq: true,
			},
		);
		const result = await gqlServerFetch(
			query as any,
			{ myVar: "baz" },
			{ cache: "force-cache", next: { revalidate: 900 } },
		);

		expect(result).toBeTruthy();
		expect(result.firstShip).toBe("3001");
		expect(() => result.secondShip).toThrowError("Starship not found");
	});
});
