import { strFromU8, unzipSync } from 'fflate';
import { countWords } from './reading-time';

const WORDS_PER_PAGE = 300;
const OPS_NAMESPACE = 'http://www.idpf.org/2007/ops';
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink';
const TEXT_FILE = /\.(xml|opf|ncx|x?html?)$/i;
const ZIP_ROOT = 'http://epub/';
const ANCHOR_CLASS = 'epub-anchor-';

const IMAGE_TYPES: Record<string, string> = {
	gif: 'image/gif',
	jpeg: 'image/jpeg',
	jpg: 'image/jpeg',
	png: 'image/png',
	svg: 'image/svg+xml',
	webp: 'image/webp',
};

/** One of the files that the book is split into, in reading order. */
interface EpubSection {
	path: string;
	words: number;
	/** At least one, so that a saved page always tells its section. */
	pages: number;
}

export interface EpubTocEntry {
	title: string;
	depth: number;
	/** Title of the outermost entry that this one is under, if any. */
	part: string;
	section: number;
	anchor: string;
}

interface EpubSectionContent {
	title: string;
	/** Not sanitized: it comes from the file as it is. */
	html: string;
}

export interface Epub {
	language: string;
	sections: EpubSection[];
	toc: EpubTocEntry[];
	/** Gives a blob for each picture to `imageUrl`, which returns its address. */
	readSection(
		index: number,
		heading: { title: string; part: string },
		imageUrl: (image: Blob) => string,
	): EpubSectionContent;
}

export function anchorClass(anchor: string): string {
	return ANCHOR_CLASS + encodeURIComponent(anchor);
}

/** Reads the address that `readSection` gives to links inside the book. */
export function parseInternalLink(
	href: string,
): { section: number; anchor: string } | null {
	const match = /^#(\d+)\/(.*)$/.exec(href);
	return match
		? { section: Number(match[1]), anchor: decodeURIComponent(match[2]) }
		: null;
}

export function openEpub(data: Uint8Array): Epub {
	const texts = unzipSync(data, { filter: ({ name }) => isText(name) });
	const readText = (path: string) =>
		texts[path] ? strFromU8(texts[path]) : '';

	const packagePath = resolve(
		'',
		parseXml(readText('META-INF/container.xml'))
			.querySelector('rootfile')
			?.getAttribute('full-path') ?? '',
	)?.path;
	const packageXml = packagePath && readText(packagePath);
	if (!packageXml) throw new Error('EPUB without a package document');

	const packageDocument = parseXml(packageXml);
	const manifest = new Map(
		Array.from(
			packageDocument.querySelectorAll('manifest > item'),
			(item) => [
				item.getAttribute('id'),
				{
					path:
						resolve(packagePath, item.getAttribute('href') ?? '')
							?.path ?? '',
					properties: item.getAttribute('properties') ?? '',
				},
			],
		),
	);

	const sections = Array.from(
		packageDocument.querySelectorAll('spine > itemref'),
	)
		.filter((item) => item.getAttribute('linear') !== 'no')
		.map((item) => manifest.get(item.getAttribute('idref'))?.path ?? '')
		.filter((path) => texts[path])
		.map((path) => {
			const words = countWords(
				readText(path).replace(/^.*?<body/is, '<'),
			);
			return {
				path,
				words,
				pages: Math.max(1, Math.ceil(words / WORDS_PER_PAGE)),
			};
		});
	if (sections.length === 0) throw new Error('EPUB without content');

	const sectionOf = (path: string) =>
		sections.findIndex((section) => section.path === path);

	return {
		language:
			packageDocument
				.querySelector('metadata > language')
				?.textContent?.trim() ?? '',
		sections,
		toc: readToc(),
		readSection(index, heading, imageUrl) {
			const { path } = sections[index];
			// Out of XML, whose serialization is not valid HTML.
			const body = document.implementation
				.createHTMLDocument()
				.importNode(parsePage(readText(path)).body, true);

			moveAnchorsToClasses(body);
			replaceImages(body, path, imageUrl);
			rewriteLinks(body, path);
			return {
				title: takeHeadings(body, heading),
				html: body.innerHTML,
			};
		},
	};

	function readToc(): EpubTocEntry[] {
		const files = [...manifest.values()];
		const navigationPath = files.find(({ properties }) =>
			properties.split(' ').includes('nav'),
		)?.path;
		const ncxPath =
			manifest.get(
				packageDocument.querySelector('spine')?.getAttribute('toc') ??
					null,
			)?.path ?? files.find(({ path }) => path.endsWith('.ncx'))?.path;

		const entries = navigationPath
			? readNavigation(navigationPath)
			: ncxPath
				? readNcx(ncxPath)
				: [];
		return entries.length > 0
			? entries
			: sections.map((_, section) => ({
					title: `Trecho ${section + 1}`,
					depth: 0,
					part: '',
					section,
					anchor: '',
				}));
	}

	function readNavigation(path: string): EpubTocEntry[] {
		const navigations = Array.from(
			parsePage(readText(path)).querySelectorAll('nav'),
		);
		const navigation =
			navigations.find(
				(nav) =>
					(nav.getAttributeNS(OPS_NAMESPACE, 'type') ??
						nav.getAttribute('epub:type')) === 'toc',
			) ?? navigations[0];
		return readEntries(navigation, {
			items: ':scope > ol > li',
			label: ':scope > a, :scope > span',
			link: ':scope > a',
			address: 'href',
			path,
		});
	}

	function readNcx(path: string): EpubTocEntry[] {
		return readEntries(parseXml(readText(path)).querySelector('navMap'), {
			items: ':scope > navPoint',
			label: ':scope > navLabel > text',
			link: ':scope > content',
			address: 'src',
			path,
		});
	}

	function readEntries(
		parent: Element | null | undefined,
		format: {
			items: string;
			label: string;
			link: string;
			address: string;
			path: string;
		},
		depth = 0,
		part = '',
	): EpubTocEntry[] {
		return Array.from(parent?.querySelectorAll(format.items) ?? []).flatMap(
			(item) => {
				const title = collapse(
					item.querySelector(format.label)?.textContent ?? '',
				);
				const children = readEntries(
					item,
					format,
					depth + 1,
					part || title,
				);
				const target = resolve(
					format.path,
					item
						.querySelector(format.link)
						?.getAttribute(format.address) ?? '',
				);
				const section = target ? sectionOf(target.path) : -1;
				// A part may be only a name, without a page of its own.
				const place =
					target && section >= 0
						? { section, anchor: target.anchor }
						: children[0];
				if (!title || !place) return children;

				const { section: at, anchor } = place;
				return [
					{ title, depth, part, section: at, anchor },
					...children,
				];
			},
		);
	}

	function replaceImages(
		body: HTMLElement,
		path: string,
		imageUrl: (image: Blob) => string,
	): void {
		for (const svg of Array.from(body.querySelectorAll('svg'))) {
			svg.replaceWith(
				...Array.from(svg.querySelectorAll('image'), (image) => {
					const picture = body.ownerDocument.createElement('img');
					picture.setAttribute(
						'src',
						image.getAttributeNS(XLINK_NAMESPACE, 'href') ??
							image.getAttribute('href') ??
							'',
					);
					return picture;
				}),
			);
		}

		const images = Array.from(body.querySelectorAll('img'), (image) => ({
			image,
			path: resolve(path, image.getAttribute('src') ?? '')?.path,
		}));
		const wanted = new Set(images.map((image) => image.path));
		const files = unzipSync(data, {
			filter: ({ name }) => wanted.has(name),
		});
		const addresses = new Map(
			Object.entries(files).map(([name, content]) => {
				const extension = name.split('.').at(-1)?.toLowerCase() ?? '';
				const type = IMAGE_TYPES[extension];
				const bytes = new Uint8Array(content);
				return [name, imageUrl(new Blob([bytes], { type }))];
			}),
		);
		for (const { image, path: imagePath } of images) {
			const address = addresses.get(imagePath ?? '');
			// Also drops pictures from other sites, which could track the reader.
			if (!address) {
				image.remove();
				continue;
			}
			image.setAttribute('src', address);
			image.removeAttribute('srcset');
			if (!image.hasAttribute('alt')) image.setAttribute('alt', '');
		}
	}

	function rewriteLinks(body: HTMLElement, path: string): void {
		for (const link of Array.from(body.querySelectorAll('a[href]'))) {
			const href = link.getAttribute('href') ?? '';
			const target = resolve(path, href);
			if (!target) {
				link.setAttribute('target', '_blank');
				link.setAttribute('rel', 'noopener noreferrer');
				continue;
			}
			const section = sectionOf(target.path);
			if (section < 0) {
				link.removeAttribute('href');
				continue;
			}
			link.setAttribute(
				'href',
				`#${section}/${encodeURIComponent(target.anchor)}`,
			);
		}
	}
}

function isText(name: string): boolean {
	return TEXT_FILE.test(name);
}

function parseXml(xml: string): Document {
	return new DOMParser().parseFromString(xml, 'application/xml');
}

/** Many books have pages that are not valid XHTML. */
function parsePage(source: string): Document {
	const parser = new DOMParser();
	const page = parser.parseFromString(source, 'application/xhtml+xml');
	return page.body && !page.querySelector('parsererror')
		? page
		: parser.parseFromString(source, 'text/html');
}

/** Path inside the zip, or null for an address outside of the book. */
function resolve(
	from: string,
	href: string,
): { path: string; anchor: string } | null {
	try {
		const url = new URL(href, ZIP_ROOT + from);
		if (!url.href.startsWith(ZIP_ROOT)) return null;
		return {
			path: decodeURIComponent(url.pathname.slice(1)),
			anchor: decodeURIComponent(url.hash.slice(1)),
		};
	} catch {
		return null;
	}
}

/**
 * The sanitizer drops ids and the styles of the book are not used, so the
 * classes are free to carry the targets of the links.
 */
function moveAnchorsToClasses(body: HTMLElement): void {
	for (const element of Array.from(body.querySelectorAll('*'))) {
		const anchor = element.id || element.getAttribute('name');
		element.removeAttribute('class');
		if (anchor) element.setAttribute('class', anchorClass(anchor));
	}
}

/**
 * Removes the headings that repeat what the reader already shows above the
 * text, and returns the title in its most complete form.
 */
function takeHeadings(
	body: HTMLElement,
	{ title, part }: { title: string; part: string },
): string {
	const shown = normalize(`${part} ${title}`);
	const start = body.ownerDocument.createRange();
	start.setStart(body, 0);

	for (const heading of Array.from(
		body.querySelectorAll('h1, h2, h3, h4, h5, h6'),
	)) {
		start.setEndBefore(heading);
		if (!title || start.toString().trim()) break;

		const text = collapse(heading.textContent ?? '');
		if (!shown.includes(normalize(text))) {
			if (!normalize(text).includes(normalize(title))) break;
			title = text;
		}
		if (heading.querySelector('img')) break;
		heading.remove();
	}
	return title;
}

function collapse(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

function normalize(text: string): string {
	return collapse(text).toLowerCase();
}
