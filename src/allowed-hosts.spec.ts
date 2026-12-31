import {
	isHostAllowed,
	isPathTarget,
	parseAllowedHosts,
	validateRequestHost,
} from './allowed-hosts';

describe('parseAllowedHosts', () => {
	it('parses a single host', () => {
		expect(parseAllowedHosts('example.com')).toEqual(['example.com']);
		expect(parseAllowedHosts('localhost')).toEqual(['localhost']);
	});

	it('parses multiple comma-separated hosts', () => {
		expect(parseAllowedHosts('example.com,www.example.com')).toEqual([
			'example.com',
			'www.example.com',
		]);
	});

	it('trims whitespace around commas and entries', () => {
		expect(
			parseAllowedHosts('  example.com ,  *.example.com  , 127.0.0.1 '),
		).toEqual(['example.com', '*.example.com', '127.0.0.1']);
	});

	it('drops empty entries from leading, trailing, and consecutive commas', () => {
		expect(parseAllowedHosts(',example.com,,www.example.com,')).toEqual([
			'example.com',
			'www.example.com',
		]);
	});

	it('throws when ALLOWED_HOSTS is unset', () => {
		expect(() => parseAllowedHosts(undefined)).toThrowError(
			/ALLOWED_HOSTS/,
		);
	});

	it('throws when ALLOWED_HOSTS is an empty string', () => {
		expect(() => parseAllowedHosts('')).toThrowError(/ALLOWED_HOSTS/);
	});

	it('throws when ALLOWED_HOSTS contains only whitespace and commas', () => {
		expect(() => parseAllowedHosts('   ,  , ')).toThrowError(
			/ALLOWED_HOSTS/,
		);
	});

	it('rejects wildcard "*", bare "*.", single-label "*.tld", ports, schemes, paths, userinfo, and mixed invalid lists', () => {
		for (const invalid of [
			'*',
			'*.',
			'*.com',
			'example.com,*',
			'localhost:4000',
			'https://example.com',
			'example.com/path',
			'user@example.com',
			'bad host.com',
		]) {
			expect(() => parseAllowedHosts(invalid)).toThrowError(
				/Invalid ALLOWED_HOSTS entry/,
			);
		}
	});
});

describe('validateRequestHost', () => {
	it('accepts valid hostnames and ports', () => {
		expect(validateRequestHost('example.com')).toBe('example.com');
		expect(validateRequestHost('localhost:4000')).toBe('localhost:4000');
		expect(validateRequestHost('[::1]:4000')).toBeNull();
	});

	it('rejects missing, array, whitespace, and control-character Host headers', () => {
		expect(validateRequestHost(undefined)).toBeNull();
		expect(validateRequestHost('')).toBeNull();
		expect(validateRequestHost(['a.com', 'b.com'])).toBeNull();
		expect(validateRequestHost('example.com evil')).toBeNull();
		expect(validateRequestHost('example.com\nevil')).toBeNull();
		expect(validateRequestHost('example.com\tevil')).toBeNull();
		expect(validateRequestHost('example.com ')).toBeNull();
		expect(validateRequestHost('example.com\x00')).toBeNull();
		expect(validateRequestHost('example.com\x7f')).toBeNull();
	});

	it('rejects userinfo, path, query, fragment, and bare-delimiter injections', () => {
		expect(validateRequestHost('evil.com@example.com')).toBeNull();
		expect(validateRequestHost(':pass@example.com')).toBeNull();
		expect(validateRequestHost('@example.com')).toBeNull();
		expect(validateRequestHost('example.com/route')).toBeNull();
		expect(validateRequestHost('example.com/')).toBeNull();
		expect(validateRequestHost('example.com\\')).toBeNull();
		expect(validateRequestHost('example.com?q=1')).toBeNull();
		expect(validateRequestHost('example.com?')).toBeNull();
		expect(validateRequestHost('example.com#frag')).toBeNull();
		expect(validateRequestHost('example.com#')).toBeNull();
		expect(validateRequestHost('example.com:')).toBeNull();
	});

	it('rejects malformed URL syntax, invalid ports, and non-LDH/Unicode/encoded chars', () => {
		expect(validateRequestHost('example.com:abc')).toBeNull();
		expect(validateRequestHost('example.com:99999')).toBeNull();
		expect(validateRequestHost('[')).toBeNull();
		expect(
			validateRequestHost('"onmouseover="alert(1).example.com'),
		).toBeNull();
		expect(validateRequestHost('example%2ecom')).toBeNull();
		expect(validateRequestHost('.example.com')).toBeNull();
		expect(validateRequestHost('example\uff0ecom')).toBeNull();
	});
});

describe('isHostAllowed', () => {
	const allowedHosts = ['example.com', '*.example.org'];

	it('accepts listed hosts on any port and in any case', () => {
		expect(isHostAllowed('example.com', allowedHosts)).toBeTrue();
		expect(isHostAllowed('Example.com:4000', allowedHosts)).toBeTrue();
		expect(isHostAllowed('a.b.example.org', allowedHosts)).toBeTrue();
	});

	it('rejects hosts that only look like a listed one', () => {
		for (const host of [
			'evil.com',
			'www.example.com',
			'example.com.evil.com',
			'example.org',
			'evilexample.org',
			// Allowed by the build in angular.json, but ALLOWED_HOSTS has the last word.
			'localhost',
		]) {
			expect(isHostAllowed(host, allowedHosts))
				.withContext(host)
				.toBeFalse();
		}
	});
});

describe('isPathTarget', () => {
	it('accepts the address of a page', () => {
		for (const target of [
			'/',
			'/home',
			'/auth/login?returnUrl=//x',
			'/a//b',
		]) {
			expect(isPathTarget(target)).withContext(target).toBeTrue();
		}
	});

	it('rejects a target that brings its own host', () => {
		for (const target of [
			'http://evil.com/home',
			'//evil.com/home',
			'/\\evil.com/home',
			'*',
			'',
		]) {
			expect(isPathTarget(target)).withContext(target).toBeFalse();
		}
	});
});
