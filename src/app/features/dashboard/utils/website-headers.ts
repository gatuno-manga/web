export type HeadersText =
	| { headers: Record<string, string>; invalidLine: null }
	| { headers: null; invalidLine: string };

/** Reads one "Name: value" header per line. */
export function parseHeaders(text: string): HeadersText {
	const headers: Record<string, string> = {};
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		const separator = line.indexOf(':');
		const name = line.slice(0, separator).trim();
		if (separator < 0 || !/^[\w!#$%&'*+.^`|~-]+$/.test(name)) {
			return { headers: null, invalidLine: line.trim() };
		}
		headers[name] = line.slice(separator + 1).trim();
	}
	return { headers, invalidLine: null };
}

export function formatHeaders(headers: Record<string, string> | null): string {
	return Object.entries(headers ?? {})
		.map(([name, value]) => `${name}: ${value}`)
		.join('\n');
}
