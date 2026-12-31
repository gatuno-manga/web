const ALLOWED_HOST_PATTERN =
	/^(\*\.[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+|[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*)$/;

const REQUEST_HOST_PATTERN = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*(:[0-9]{1,5})?$/;

/**
 * Parses a comma-separated list of allowed hosts for Angular SSR.
 *
 * Trims whitespace around entries, drops empty values, and rejects wildcards
 * (`*`, `*.`, `*.tld`), schemes, userinfo, paths, ports, or malformed
 * hostnames. Throws if unset or empty after filtering so misconfigured deploys
 * fail fast.
 */
export function parseAllowedHosts(raw: string | undefined): string[] {
	const hosts = (raw ?? '')
		.split(',')
		.map((host) => host.trim())
		.filter(Boolean);

	if (hosts.length === 0) {
		throw new Error(
			'ALLOWED_HOSTS environment variable must be set to at least one non-empty host',
		);
	}

	for (const host of hosts) {
		if (!ALLOWED_HOST_PATTERN.test(host)) {
			throw new Error(
				`Invalid ALLOWED_HOSTS entry "${host}": expected a hostname or "*.domain" without scheme, port, path, or wildcard "*"`,
			);
		}
	}

	return hosts;
}

/**
 * Validates an incoming HTTP `Host` header before interpolating it into an SSR URL.
 *
 * Enforces a strict hostname + optional port pattern (IPv6 literals are rejected, matching `parseAllowedHosts`) before URL parsing,
 * returning the validated host string or `null` when missing or malformed.
 */
export function validateRequestHost(
	hostHeader: string | string[] | undefined,
): string | null {
	if (
		typeof hostHeader !== 'string' ||
		!REQUEST_HOST_PATTERN.test(hostHeader)
	) {
		return null;
	}

	try {
		const parsed = new URL(`http://${hostHeader}`);
		return parsed.hostname === '' ? null : hostHeader;
	} catch {
		return null;
	}
}

/** Whether a host accepted by `validateRequestHost` matches an `ALLOWED_HOSTS` entry. */
export function isHostAllowed(host: string, allowedHosts: string[]): boolean {
	const { hostname } = new URL(`http://${host}`);
	return allowedHosts.some((allowed) =>
		allowed.startsWith('*.')
			? hostname.endsWith(allowed.slice(1))
			: hostname === allowed,
	);
}

/**
 * Whether the target of a request is a plain path. The server joins it to the
 * host to build the URL of the page, so `http://other/` or `//other/` would
 * carry a second host.
 */
export function isPathTarget(target: string): boolean {
	return /^\/(?![/\\])/.test(target);
}
