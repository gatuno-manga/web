import { createEpub } from '@testing/epub';
import { anchorClass, openEpub, parseInternalLink } from './epub';

describe('openEpub', () => {
	const read = (
		data: Uint8Array,
		index: number,
		title = '',
		part = '',
	): {
		title: string;
		body: HTMLElement;
		images: Blob[];
	} => {
		const images: Blob[] = [];
		const section = openEpub(data).readSection(
			index,
			{ title, part },
			(image) => {
				images.push(image);
				return `blob:${images.length}`;
			},
		);
		const body = document.implementation.createHTMLDocument().body;
		body.innerHTML = section.html;
		return { title: section.title, body, images };
	};
	const outline = (data: Uint8Array) =>
		openEpub(data).toc.map(({ title, depth, part, section }) => ({
			title,
			depth,
			part,
			section,
		}));

	it('follows the reading order, without the pages kept out of it', () => {
		const epub = openEpub(createEpub());

		expect(epub.language).toBe('pt-BR');
		expect(epub.sections.map(({ path }) => path)).toEqual([
			'OEBPS/text/prologue.xhtml',
			'OEBPS/text/letter.xhtml',
			'OEBPS/text/salt.xhtml',
		]);
	});

	it('counts at least one page for each section, so that a page tells its section', () => {
		expect(
			openEpub(createEpub()).sections.map(({ pages }) => pages),
		).toEqual([1, 4, 1]);
	});

	it('reads the table of contents, with parts that have no page of their own', () => {
		expect(outline(createEpub())).toEqual([
			{ title: 'Prólogo', depth: 0, part: '', section: 0 },
			{ title: '1. A carta', depth: 0, part: '', section: 1 },
			{ title: 'Parte II', depth: 0, part: '', section: 2 },
			{
				title: '3. Sal e ferrugem',
				depth: 1,
				part: 'Parte II',
				section: 2,
			},
		]);
	});

	it('reads the table of contents of EPUB 2', () => {
		const { toc } = openEpub(createEpub('ncx'));

		expect(toc[0].anchor).toBe('mark');
		expect(outline(createEpub('ncx'))).toEqual([
			{ title: '1. A carta', depth: 0, part: '', section: 1 },
			{
				title: '3. Sal e ferrugem',
				depth: 1,
				part: '1. A carta',
				section: 2,
			},
		]);
	});

	it('still lets the reader move in a book without a table of contents', () => {
		expect(outline(createEpub('none')).map(({ title }) => title)).toEqual([
			'Trecho 1',
			'Trecho 2',
			'Trecho 3',
		]);
	});

	it('does not repeat the headings shown above the text', () => {
		const { body } = read(createEpub(), 2, '3. Sal e ferrugem', 'Parte II');

		expect(body.querySelector('h1, h2')).toBeNull();
		expect(body.textContent).toContain('O barco rangia.');
	});

	it('takes the title of the page when it says more than the table of contents', () => {
		const { title, body } = read(
			createEpub(),
			2,
			'Sal e ferrugem',
			'Parte II',
		);

		expect(title).toBe('3. Sal e ferrugem');
		expect(body.querySelector('h1')).toBeNull();
	});

	it('keeps a heading that the reader does not show', () => {
		expect(
			read(createEpub(), 0, 'Abertura').body.querySelector('h1')
				?.textContent,
		).toBe('Prólogo');
		expect(read(createEpub(), 0).body.querySelector('h1')).not.toBeNull();
	});

	it('loads the pictures from the book and none from other sites', () => {
		const { body, images } = read(createEpub(), 2);

		expect(images.map(({ type }) => type)).toEqual(['image/png']);
		expect(
			Array.from(body.querySelectorAll('img'), (image) =>
				image.getAttribute('src'),
			),
		).toEqual(['blob:1', 'blob:1']);
	});

	it('turns links inside the book into places that the reader can open', () => {
		const { body } = read(createEpub(), 2);
		const [inside, outside] = Array.from(body.querySelectorAll('a[href]'));

		expect(
			parseInternalLink(inside.getAttribute('href') as string),
		).toEqual({ section: 1, anchor: 'mark' });
		expect(outside.getAttribute('href')).toBe('https://example.com/');
		expect(outside.getAttribute('rel')).toContain('noopener');
	});

	it('keeps the targets of links and none of the classes of the book', () => {
		const { body } = read(createEpub(), 2);

		expect(
			Array.from(body.querySelectorAll('[class]'), (e) => e.className),
		).toEqual([anchorClass('note-back')]);
		// An empty anchor must not take the text after it into the link.
		expect(
			body.getElementsByClassName(anchorClass('note-back'))[0]
				.textContent,
		).toBe('');
	});

	it('opens pages that are not valid XHTML', () => {
		const { body } = read(
			createEpub('navigation', {
				'text/prologue.xhtml':
					'<html><body><p>Era&nbsp;noite<br>e chovia</body></html>',
			}),
			0,
		);

		expect(body.querySelector('p')?.textContent).toBe(
			'Era\u00a0noitee chovia',
		);
	});

	it('refuses a file that is not an EPUB', () => {
		expect(() => openEpub(new Uint8Array([1, 2, 3]))).toThrow();
	});
});

describe('parseInternalLink', () => {
	it('ignores links that do not lead to a section', () => {
		expect(parseInternalLink('#top')).toBeNull();
		expect(parseInternalLink('https://example.com/#1/a')).toBeNull();
	});
});
