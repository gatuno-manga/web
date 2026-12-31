import {
	ChangeDetectionStrategy,
	ChangeDetectorRef,
	Component,
	computed,
	ElementRef,
	inject,
	signal,
	viewChild,
	viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { BookService } from '@features/books/services/book.service';
import { BookList } from '@models/book.models';
import { coverForWidth } from '@shared/utils/cover-size';
import { IconButtonComponent } from '@ui/atoms/icon-button/icon-button.component';
import { distinctUntilChanged, EMPTY, switchMap, tap, timer } from 'rxjs';

const SEARCH_DELAY_MS = 300;
/** The same as in the stylesheet. */
const MINI_COVER_WIDTH = 30;

@Component({
	selector: 'app-search',
	standalone: true,
	imports: [RouterModule, IconButtonComponent, ReactiveFormsModule],
	templateUrl: './search.molecule.html',
	styleUrl: './search.molecule.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchMoleculeComponent {
	private bookService = inject(BookService);
	private router = inject(Router);
	private route = inject(ActivatedRoute);
	private cdr = inject(ChangeDetectorRef);

	isSearchExpanded = signal(false);
	searchControl = new FormControl('', { nonNullable: true });
	searchResults = signal<BookList[]>([]);
	isSearching = signal(false);
	hasOpenResults = computed(
		() => this.isSearchExpanded() && this.searchResults().length > 0,
	);

	/** Índice do item de resultado com foco no teclado (-1 = input) */
	focusedIndex = signal(-1);

	searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
	openButton = viewChild<IconButtonComponent>('openButton');
	resultItems = viewChildren<ElementRef<HTMLAnchorElement>>('resultItem');

	constructor() {
		this.searchControl.valueChanges
			.pipe(
				distinctUntilChanged(),
				tap((term) => {
					this.isSearching.set(false);
					if (!term) {
						this.searchResults.set([]);
						this.focusedIndex.set(-1);
					}
				}),
				// A espera fica dentro do switchMap para que qualquer tecla já
				// descarte a busca anterior, inclusive ao limpar o campo.
				switchMap((term) =>
					term.length < 2
						? EMPTY
						: timer(SEARCH_DELAY_MS).pipe(
								tap(() => this.isSearching.set(true)),
								switchMap(() =>
									this.bookService.getBooks({
										search: term,
										limit: 5,
									}),
								),
							),
				),
				tap(() => this.isSearching.set(false)),
				takeUntilDestroyed(),
			)
			.subscribe((response) => {
				this.searchResults.set(response.data);
				this.focusedIndex.set(-1);
			});
	}

	protected miniCoverSrcset({ cover, coverVariants }: BookList): string {
		return [1, 2, 3]
			.map((density) => {
				const width = MINI_COVER_WIDTH * density;
				return `${coverForWidth(cover, coverVariants, width)} ${density}x`;
			})
			.join(', ');
	}

	openSearch() {
		this.isSearchExpanded.set(true);
		// Síncrono para o foco ocorrer dentro do gesto do usuário: fora dele o
		// iOS não abre o teclado.
		this.cdr.detectChanges();
		this.searchInput()?.nativeElement.focus();
	}

	closeSearch() {
		this.clearSearch();
		this.cdr.detectChanges();
		this.openButton()?.focus();
	}

	submitSearch() {
		if (this.searchControl.value.trim()) {
			this.navigateToSearch();
		} else {
			this.searchInput()?.nativeElement.focus();
		}
	}

	clearSearch() {
		this.isSearchExpanded.set(false);
		this.searchControl.setValue('');
		this.searchResults.set([]);
		this.focusedIndex.set(-1);
	}

	/** Recolhe a busca só quando o foco sai de todo o componente */
	onFocusOut(event: FocusEvent) {
		const container = event.currentTarget as HTMLElement;
		if (container.contains(event.relatedTarget as Node | null)) return;

		this.isSearchExpanded.set(false);
		this.focusedIndex.set(-1);
	}

	/** Impede o blur do input ao clicar nos botões ou no dropdown */
	preventBlur(event: MouseEvent) {
		event.preventDefault();
	}

	/**
	 * Navegação por teclado:
	 * - ArrowDown: desce nos resultados
	 * - ArrowUp: sobe nos resultados (volta ao input no topo)
	 * - Enter: navega para a página de busca (ou para o livro focado)
	 */
	onKeydown(event: KeyboardEvent) {
		const results = this.searchResults();
		const total = results.length;

		switch (event.key) {
			case 'ArrowDown': {
				event.preventDefault();
				if (total === 0) return;
				const next = Math.min(this.focusedIndex() + 1, total - 1);
				this.focusedIndex.set(next);
				this.focusResult(next);
				break;
			}

			case 'ArrowUp': {
				event.preventDefault();
				if (this.focusedIndex() <= 0) {
					this.focusedIndex.set(-1);
					this.searchInput()?.nativeElement.focus();
				} else {
					const prev = this.focusedIndex() - 1;
					this.focusedIndex.set(prev);
					this.focusResult(prev);
				}
				break;
			}

			case 'Enter': {
				event.preventDefault();
				const focused = this.focusedIndex();
				if (focused >= 0 && results[focused]) {
					// Navega para o livro em foco
					this.router.navigate(['/books', results[focused].id]);
					this.clearSearch();
				} else {
					// Navega para a página de busca preservando filtros ativos
					this.navigateToSearch();
				}
				break;
			}
		}
	}

	/** Navega para /books com o termo de busca, preservando filtros ativos */
	private navigateToSearch() {
		const term = this.searchControl.value.trim();
		if (!term) return;

		// Mantém filtros já ativos na URL (ex: type, tags, etc.) e sobrescreve search
		const currentParams = { ...this.route.snapshot.queryParams };
		this.router.navigate(['/books'], {
			queryParams: { ...currentParams, search: term, page: 1 },
		});
		this.clearSearch();
	}

	private focusResult(index: number) {
		const items = this.resultItems();
		items[index]?.nativeElement.scrollIntoView({ block: 'nearest' });
	}
}
