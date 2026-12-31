import { strToU8, zipSync } from 'fflate';

const page = (body: string) =>
	`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title/></head><body>${body}</body></html>`;

const PAGES: Record<string, string> = {
	'text/prologue.xhtml': page('<h1>Prólogo</h1><p>Era noite.</p>'),
	'text/letter.xhtml': page(
		`<h1>1. A carta</h1><p>${'palavra '.repeat(900)}</p>`,
	),
	'text/salt.xhtml': page(
		`<h2>Parte II</h2><h1>3. Sal e ferrugem</h1>
		<p class="placeholder" style="color: red">O barco rangia.<a id="note-back"/></p>
		<p onclick="alert(1)"><a href="letter.xhtml#mark">voltar</a> <a href="https://example.com/">fora</a></p>
		<img src="../images/boat%20one.png"/><img src="https://example.com/track.png"/>
		<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../images/boat%20one.png"/></svg>
		<script>alert(1)</script>`,
	),
};

const NAVIGATION =
	page(`<nav epub:type="landmarks"><ol><li><a href="text/salt.xhtml">Início</a></li></ol></nav>
	<nav epub:type="toc"><ol>
		<li><a href="text/prologue.xhtml">Prólogo</a></li>
		<li><a href="text/letter.xhtml">1. A carta</a></li>
		<li><span>Parte II</span><ol>
			<li><a href="text/salt.xhtml">3. Sal e
				ferrugem</a></li>
		</ol></li>
	</ol></nav>`);

const NCX = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
	<navPoint><navLabel><text>1. A carta</text></navLabel><content src="text/letter.xhtml#mark"/>
		<navPoint><navLabel><text>3. Sal e ferrugem</text></navLabel><content src="text/salt.xhtml"/></navPoint>
	</navPoint></navMap></ncx>`;

/** A small book: a prologue, a chapter of three pages and one inside a part. */
export function createEpub(
	toc: 'navigation' | 'ncx' | 'none' = 'navigation',
	replaced: Record<string, string> = {},
): Uint8Array<ArrayBuffer> {
	const tocItem = {
		navigation: '<item id="toc" href="nav.xhtml" properties="nav"/>',
		ncx: '<item id="toc" href="toc.ncx"/>',
		none: '',
	}[toc];
	const files: Record<string, string> = {
		'META-INF/container.xml':
			'<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
		'OEBPS/book.opf': `<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">
			<metadata><dc:language>pt-BR</dc:language></metadata>
			<manifest>${tocItem}
				<item id="p" href="text/prologue.xhtml"/><item id="l" href="text/letter.xhtml"/>
				<item id="s" href="text/salt.xhtml"/><item id="n" href="text/notes.xhtml"/></manifest>
			<spine${toc === 'ncx' ? ' toc="toc"' : ''}><itemref idref="p"/><itemref idref="l"/>
				<itemref idref="s"/><itemref idref="n" linear="no"/></spine></package>`,
		'OEBPS/nav.xhtml': NAVIGATION,
		'OEBPS/toc.ncx': NCX,
		'OEBPS/images/boat one.png': 'png',
		'OEBPS/text/notes.xhtml': page('<p>Notas</p>'),
	};
	for (const [path, content] of Object.entries({ ...PAGES, ...replaced })) {
		files[`OEBPS/${path}`] = content;
	}
	return new Uint8Array(
		zipSync(
			Object.fromEntries(
				Object.entries(files).map(([path, content]) => [
					path,
					strToU8(content),
				]),
			),
		),
	);
}
