import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	OnInit,
	signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NotificationService } from '@core/services/notification/notification.service';
import {
	ProfileVisibilityService,
	VisibilityItem,
	VisibilityKind,
} from '@features/user/services/profile-visibility.service';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { firstValueFrom } from 'rxjs';
import { SettingsSectionComponent } from '../settings-section/settings-section.component';

const COLLAPSED_SIZE = 10;

const createList = (kind: VisibilityKind, label: string, empty: string) => {
	const items = signal<VisibilityItem[]>([]);
	const expanded = signal(false);
	return {
		kind,
		label,
		empty,
		items,
		expanded,
		state: signal<'loading' | 'ready' | 'error'>('loading'),
		visible: computed(() =>
			expanded() ? items() : items().slice(0, COLLAPSED_SIZE),
		),
	};
};

type VisibilityList = ReturnType<typeof createList>;

@Component({
	selector: 'app-profile-visibility',
	imports: [
		IconsComponent,
		RouterLink,
		SettingsSectionComponent,
		SwitchComponent,
	],
	templateUrl: './profile-visibility.component.html',
	styleUrl: './profile-visibility.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileVisibilityComponent implements OnInit {
	private readonly visibilityService = inject(ProfileVisibilityService);
	private readonly notificationService = inject(NotificationService);

	userId = input.required<string>();
	embedded = input<boolean>(false);

	readonly lists = [
		createList(
			'collections',
			'Coleções',
			'Você ainda não criou nenhuma coleção.',
		),
		createList(
			'saved-pages',
			'Páginas salvas',
			'Você ainda não salvou nenhuma página.',
		),
	];

	ngOnInit(): void {
		for (const list of this.lists) this.load(list);
	}

	async load(list: VisibilityList): Promise<void> {
		list.state.set('loading');
		try {
			list.items.set(
				await firstValueFrom(
					this.visibilityService.getItems(list.kind, this.userId()),
				),
			);
			list.state.set('ready');
		} catch {
			list.state.set('error');
		}
	}

	async setPublic(
		list: VisibilityList,
		item: VisibilityItem,
		isPublic: boolean,
	): Promise<void> {
		const show = (value: boolean) =>
			list.items.update((items) =>
				items.map((current) =>
					current.id === item.id
						? { ...current, isPublic: value }
						: current,
				),
			);

		show(isPublic);
		try {
			await firstValueFrom(
				this.visibilityService.setPublic(list.kind, item.id, isPublic),
			);
		} catch {
			show(!isPublic);
			this.notificationService.error(
				`Não foi possível mudar quem vê “${item.title}”.`,
			);
		}
	}

	async copyLink(): Promise<void> {
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}/users/${this.userId()}`,
			);
			this.notificationService.success('Link do perfil copiado.');
		} catch {
			this.notificationService.error('Não foi possível copiar o link.');
		}
	}
}
