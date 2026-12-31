export interface UrlConfig {
	isBrowser: boolean;
	apiUrl: string;
	apiUrlServer?: string;
	origin?: string;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const normalizeLoopbackHost = (baseUrl: string, origin?: string): string => {
	if (!origin) {
		return baseUrl;
	}

	try {
		const base = new URL(baseUrl);
		const browserOrigin = new URL(origin);
		const isBaseLoopback = LOOPBACK_HOSTS.has(base.hostname.toLowerCase());
		const isOriginLoopback = LOOPBACK_HOSTS.has(
			browserOrigin.hostname.toLowerCase(),
		);

		if (
			isBaseLoopback &&
			isOriginLoopback &&
			base.hostname !== browserOrigin.hostname
		) {
			base.hostname = browserOrigin.hostname;
			return base.toString();
		}
	} catch {
		return baseUrl;
	}

	return baseUrl;
};

const resolveSafeBrowserApiBaseUrl = (
	baseUrl: string,
	origin?: string,
): string => {
	if (!baseUrl?.trim()) {
		return `${origin || window.location.origin}/api`;
	}

	if (!baseUrl.startsWith('http')) {
		return baseUrl;
	}

	const resolvedOrigin = origin || window.location.origin;

	try {
		const parsedBaseUrl = new URL(baseUrl);
		const parsedOrigin = new URL(resolvedOrigin);
		const baseLoopback = LOOPBACK_HOSTS.has(
			parsedBaseUrl.hostname.toLowerCase(),
		);
		const originLoopback = LOOPBACK_HOSTS.has(
			parsedOrigin.hostname.toLowerCase(),
		);

		// Em ambiente publicado, nunca usar loopback do bundle.
		if (baseLoopback && !originLoopback) {
			return `${parsedOrigin.origin}/api`;
		}

		// Evita mixed content quando o app roda em HTTPS.
		if (
			parsedOrigin.protocol === 'https:' &&
			parsedBaseUrl.protocol === 'http:'
		) {
			return `${parsedOrigin.origin}/api`;
		}

		return normalizeLoopbackHost(baseUrl, resolvedOrigin);
	} catch {
		return baseUrl;
	}
};

type RuntimeProcess = {
	env?: {
		API_URL_SERVER?: string;
		API_URL?: string;
		HOSTNAME?: string;
		[key: string]: string | undefined;
	};
};

const resolveServerApiBaseUrlFromRuntime = (): string | null => {
	const runtimeProcess = (globalThis as { process?: RuntimeProcess }).process;
	const env = runtimeProcess?.env;
	const rawBaseUrl = env?.API_URL_SERVER || env?.API_URL;

	if (!rawBaseUrl?.trim()) {
		return null;
	}

	const cleanBaseUrl = rawBaseUrl.replace(/\/+$/, '');
	return cleanBaseUrl.endsWith('/api') ? cleanBaseUrl : `${cleanBaseUrl}/api`;
};

export function buildApiUrl(path: string, config: UrlConfig): string {
	const isAbsoluteUrl = /^https?:\/\//i.test(path);
	const requestExclude = ['/assets/', '/data/'];

	if (
		isAbsoluteUrl ||
		requestExclude.some((exclude) => path.includes(exclude))
	) {
		return path;
	}

	let baseUrl = config.apiUrl;

	if (!config.isBrowser) {
		const runtimeServerApiBaseUrl = resolveServerApiBaseUrlFromRuntime();
		baseUrl =
			runtimeServerApiBaseUrl ||
			config.apiUrlServer ||
			config.apiUrl ||
			'http://localhost:3000/api';

		const runtimeProcess = (globalThis as { process?: RuntimeProcess })
			.process;
		if (
			runtimeProcess?.env?.HOSTNAME &&
			(baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1'))
		) {
			baseUrl = baseUrl.replace(/localhost|127\.0\.0\.1/, 'api');
		}
	} else if (!baseUrl) {
		baseUrl = `${config.origin || ''}/api`;
	}

	if (config.isBrowser && baseUrl && !baseUrl.startsWith('http')) {
		const protocol = window.location.protocol;
		// Se a baseUrl começa com /, assumimos que é um caminho relativo ao host atual
		if (baseUrl.startsWith('/')) {
			baseUrl = `${protocol}//${window.location.host}${baseUrl}`;
		} else {
			baseUrl = `${protocol}//${baseUrl}`;
		}
	}

	if (config.isBrowser) {
		baseUrl = resolveSafeBrowserApiBaseUrl(baseUrl, config.origin);
	}

	const cleanBase = baseUrl.replace(/\/+$/, '');
	const cleanPath = path.replace(/^\/+/, '');

	return `${cleanBase}/${cleanPath}`;
}
