import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	Injector,
	inject,
	input,
	OnInit,
	signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NotificationService } from '@core/services/notification/notification.service';
import { SettingsPageComponent } from '@features/user/components/settings-page/settings-page.component';
import { SettingsRowComponent } from '@features/user/components/settings-row/settings-row.component';
import { SettingsSectionComponent } from '@features/user/components/settings-section/settings-section.component';
import { AccountSecurityService } from '@features/user/services/account-security.service';
import { ActiveSession, PasskeySummary } from '@models/account-security.models';
import {
	browserSupportsWebAuthn,
	PublicKeyCredentialCreationOptionsJSON,
	startRegistration,
} from '@simplewebauthn/browser';
import { IconsComponent } from '@ui/atoms/icons/icons.component';
import { MfaInputComponent } from '@ui/atoms/inputs/mfa-input/mfa-input.component';
import { SwitchComponent } from '@ui/atoms/inputs/switch/switch.component';
import { TextInputComponent } from '@ui/atoms/inputs/text-input/text-input.component';
import { firstValueFrom } from 'rxjs';
import { encode } from 'uqr';

const drawQrCode = (text: string) => {
	const { data, size } = encode(text, { border: 3 });
	const path = data
		.flatMap((row, y) =>
			row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : '')),
		)
		.join('');
	return { size, path };
};

@Component({
	selector: 'app-security',
	standalone: true,
	imports: [
		DatePipe,
		FormsModule,
		IconsComponent,
		MfaInputComponent,
		NgTemplateOutlet,
		SettingsPageComponent,
		SettingsRowComponent,
		SettingsSectionComponent,
		SwitchComponent,
		TextInputComponent,
	],
	templateUrl: './security.component.html',
	styleUrl: './security.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecurityComponent implements OnInit {
	private readonly securityService = inject(AccountSecurityService);
	private readonly notificationService = inject(NotificationService);
	private readonly injector = inject(Injector);

	isListView = input<boolean>(false);

	/** null while loading */
	readonly sessions = signal<ActiveSession[] | null>(null);
	readonly passkeys = signal<PasskeySummary[] | null>(null);
	readonly mfaEnabled = signal<boolean | null>(null);

	readonly hasOtherSessions = computed(
		() => this.sessions()?.some((session) => !session.isCurrent) ?? false,
	);

	readonly mfaSwitch = signal(false);
	readonly mfaSetup = signal<{
		secret: string;
		qr: { size: number; path: string };
	} | null>(null);
	readonly isDisablingMfa = signal(false);
	readonly backupCodes = signal<string[]>([]);
	readonly mfaSetupCode = signal('');
	readonly mfaDisableCode = signal('');
	readonly mfaError = signal('');
	readonly isMfaBusy = signal(false);

	readonly passkeyName = signal('');
	readonly isCreatingPasskey = signal(false);
	readonly canCreatePasskey = browserSupportsWebAuthn();

	ngOnInit(): void {
		this.loadSessions();
		this.loadPasskeys();
		this.loadMfaStatus();
	}

	describeSession(session: ActiveSession): string {
		const method =
			session.authMethod === 'passkey'
				? 'entrou com chave de acesso'
				: 'entrou com senha';
		return session.ipAddress
			? `IP ${session.ipAddress} · ${method}`
			: method;
	}

	async loadSessions(): Promise<void> {
		try {
			this.sessions.set(
				await firstValueFrom(this.securityService.getSessions()),
			);
		} catch {
			this.sessions.update((sessions) => sessions ?? []);
			this.notificationService.error(
				'Não foi possível carregar os aparelhos conectados.',
			);
		}
	}

	async loadPasskeys(): Promise<void> {
		try {
			this.passkeys.set(
				await firstValueFrom(this.securityService.listPasskeys()),
			);
		} catch {
			this.passkeys.update((passkeys) => passkeys ?? []);
			this.notificationService.error(
				'Não foi possível carregar as chaves de acesso.',
			);
		}
	}

	async loadMfaStatus(): Promise<void> {
		try {
			const { totpEnabled } = await firstValueFrom(
				this.securityService.getMfaStatus(),
			);
			this.setMfaEnabled(totpEnabled);
		} catch {
			this.mfaError.set(
				'Não foi possível saber se a verificação em 2 etapas está ligada.',
			);
		}
	}

	async revokeSession(sessionId: string): Promise<void> {
		try {
			await firstValueFrom(
				this.securityService.revokeSession(
					sessionId,
					'revogada pelo usuário',
				),
			);
			this.notificationService.success('Sessão encerrada.');
			await this.loadSessions();
		} catch {
			this.notificationService.error(
				'Não foi possível encerrar a sessão.',
			);
		}
	}

	async revokeOtherSessions(): Promise<void> {
		try {
			const { revokedSessions } = await firstValueFrom(
				this.securityService.revokeOtherSessions(),
			);
			this.notificationService.success(
				`Sessões encerradas: ${revokedSessions}.`,
			);
			await this.loadSessions();
		} catch {
			this.notificationService.error(
				'Não foi possível encerrar as outras sessões.',
			);
		}
	}

	/** The switch only opens the panel: it changes for good after the code is accepted. */
	async onMfaSwitch(isOn: boolean): Promise<void> {
		this.mfaSwitch.set(isOn);
		afterNextRender(() => this.mfaSwitch.set(this.mfaEnabled() ?? false), {
			injector: this.injector,
		});

		if (this.mfaEnabled()) {
			const wasOpen = this.isDisablingMfa();
			this.closeMfaPanel();
			this.isDisablingMfa.set(!wasOpen);
		} else if (this.mfaSetup()) {
			this.closeMfaPanel();
		} else {
			await this.beginTotpSetup();
		}
	}

	private async beginTotpSetup(): Promise<void> {
		await this.runMfaStep(async () => {
			const { secret, otpauthUri } = await firstValueFrom(
				this.securityService.beginTotpSetup(),
			);
			this.mfaSetup.set({
				secret: secret.match(/.{1,4}/g)?.join(' ') ?? secret,
				qr: drawQrCode(otpauthUri),
			});
		}, 'Não foi possível começar. Tente de novo.');
	}

	async confirmTotpSetup(): Promise<void> {
		const code = this.mfaSetupCode();
		if (code.length < 6) return;

		await this.runMfaStep(async () => {
			const { backupCodes } = await firstValueFrom(
				this.securityService.verifyTotpSetup(code),
			);
			this.closeMfaPanel();
			this.backupCodes.set(backupCodes ?? []);
			this.setMfaEnabled(true);
		}, 'O código não foi aceito. Confira no app e tente de novo.');
	}

	async confirmDisableTotp(): Promise<void> {
		const code = this.mfaDisableCode().replace(/\s/g, '');
		if (!code) return;

		await this.runMfaStep(async () => {
			await firstValueFrom(this.securityService.disableTotp(code));
			this.closeMfaPanel();
			this.setMfaEnabled(false);
			this.notificationService.success(
				'Verificação em 2 etapas desligada.',
			);
		}, 'O código não foi aceito. Confira e tente de novo.');
	}

	closeMfaPanel(): void {
		this.mfaSetup.set(null);
		this.mfaSetupCode.set('');
		this.mfaDisableCode.set('');
		this.backupCodes.set([]);
		this.isDisablingMfa.set(false);
		this.mfaError.set('');
	}

	async copyBackupCodes(): Promise<void> {
		try {
			await navigator.clipboard.writeText(this.backupCodes().join('\n'));
			this.notificationService.success('Códigos copiados.');
		} catch {
			this.notificationService.error(
				'Não foi possível copiar. Anote os códigos.',
			);
		}
	}

	async registerPasskey(): Promise<void> {
		if (this.isCreatingPasskey()) return;
		this.isCreatingPasskey.set(true);
		try {
			const options = await firstValueFrom(
				this.securityService.beginPasskeyRegistration(),
			);
			const registration = await startRegistration({
				optionsJSON:
					options as unknown as PublicKeyCredentialCreationOptionsJSON,
			});
			await firstValueFrom(
				this.securityService.verifyPasskeyRegistration(
					registration as unknown as Record<
						string,
						object | string | number | boolean | null | undefined
					>,
					this.passkeyName().trim() || undefined,
				),
			);
			this.passkeyName.set('');
			this.notificationService.success('Chave criada.');
			await this.loadPasskeys();
		} catch {
			this.notificationService.error('Não foi possível criar a chave.');
		} finally {
			this.isCreatingPasskey.set(false);
		}
	}

	async removePasskey(passkeyId: string): Promise<void> {
		try {
			await firstValueFrom(this.securityService.deletePasskey(passkeyId));
			this.notificationService.success('Chave removida.');
			await this.loadPasskeys();
		} catch {
			this.notificationService.error('Não foi possível remover a chave.');
		}
	}

	private setMfaEnabled(enabled: boolean): void {
		this.mfaEnabled.set(enabled);
		this.mfaSwitch.set(enabled);
	}

	private async runMfaStep(
		step: () => Promise<void>,
		errorMessage: string,
	): Promise<void> {
		this.mfaError.set('');
		this.isMfaBusy.set(true);
		try {
			await step();
		} catch {
			// The error may carry the request with the code: it is not logged.
			this.mfaError.set(errorMessage);
		} finally {
			this.isMfaBusy.set(false);
		}
	}
}
