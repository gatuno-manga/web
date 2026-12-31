import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { AuthSyncMessage, CrossTabSyncService } from './cross-tab-sync.service';

describe('CrossTabSyncService', () => {
	let service: CrossTabSyncService;

	// Mock do localStorage
	let mockLocalStorage: {
		[key: string]: string;
	} = {};
	let storageEventListeners: ((event: StorageEvent) => void)[] = [];

	describe('com fallback StorageEvent (sem BroadcastChannel)', () => {
		let originalBroadcastChannel: typeof BroadcastChannel;
		let addEventListenerSpy: Mock;
		let removeEventListenerSpy: Mock;

		beforeEach(() => {
			// Remove BroadcastChannel para forçar fallback
			originalBroadcastChannel = (window as any).BroadcastChannel;
			delete (window as any).BroadcastChannel;

			// Mock localStorage
			vi.spyOn(localStorage, 'setItem').mockImplementation(
				(key: string, value: string) => {
					mockLocalStorage[key] = value;
				},
			);
			vi.spyOn(localStorage, 'removeItem').mockImplementation(
				(key: string) => {
					delete mockLocalStorage[key];
				},
			);
			vi.spyOn(localStorage, 'getItem').mockImplementation(
				(key: string) => mockLocalStorage[key] || null,
			);

			// Mock addEventListener para storage
			storageEventListeners = [];
			addEventListenerSpy = vi
				.spyOn(window, 'addEventListener')
				.mockImplementation((type: string, listener: any) => {
					if (type === 'storage') {
						storageEventListeners.push(listener);
					}
				});
			removeEventListenerSpy = vi
				.spyOn(window, 'removeEventListener')
				.mockImplementation((type: string, listener: any) => {
					if (type === 'storage') {
						const index = storageEventListeners.indexOf(listener);
						if (index > -1) {
							storageEventListeners.splice(index, 1);
						}
					}
				});

			TestBed.configureTestingModule({
				providers: [
					CrossTabSyncService,
					{ provide: PLATFORM_ID, useValue: 'browser' },
				],
			});

			service = TestBed.inject(CrossTabSyncService);
		});

		afterEach(() => {
			service.ngOnDestroy();
			mockLocalStorage = {};
			// Restaura BroadcastChannel
			(window as any).BroadcastChannel = originalBroadcastChannel;
		});

		it('deve usar StorageEvent como fallback', () => {
			expect(service.isUsingBroadcastChannel).toBe(false);
		});

		it('deve registrar listener de storage event', () => {
			expect(addEventListenerSpy).toHaveBeenCalledWith(
				'storage',
				expect.any(Function),
			);
		});

		it('deve enviar mensagem via localStorage', () => {
			service.notifyTokenUpdate('token-via-storage');

			expect(localStorage.setItem).toHaveBeenCalledWith(
				'@gatuno/auth-sync',
				expect.any(String),
			);
			expect(localStorage.removeItem).toHaveBeenCalledWith(
				'@gatuno/auth-sync',
			);
		});

		it('deve emitir mensagens recebidas via StorageEvent', async () => {
			vi.useFakeTimers();
			const receivedMessages: AuthSyncMessage[] = [];
			service.messages$.subscribe((msg) => receivedMessages.push(msg));

			const testMessage: AuthSyncMessage = {
				type: 'TOKEN_REMOVE',
				accessToken: null,
				timestamp: Date.now(),
			};

			// Simula StorageEvent de outra aba
			const storageEvent = new StorageEvent('storage', {
				key: '@gatuno/auth-sync',
				newValue: JSON.stringify(testMessage),
				oldValue: null,
			});

			storageEventListeners.forEach((listener) => {
				listener(storageEvent);
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(receivedMessages.length).toBe(1);
			expect(receivedMessages[0].type).toBe('TOKEN_REMOVE');
		});

		it('deve ignorar StorageEvent com chave diferente', async () => {
			vi.useFakeTimers();
			const receivedMessages: AuthSyncMessage[] = [];
			service.messages$.subscribe((msg) => receivedMessages.push(msg));

			const storageEvent = new StorageEvent('storage', {
				key: 'outra-chave',
				newValue: '{"type": "TOKEN_UPDATE"}',
				oldValue: null,
			});

			storageEventListeners.forEach((listener) => {
				listener(storageEvent);
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(receivedMessages.length).toBe(0);
		});

		it('deve ignorar StorageEvent com valor inválido', async () => {
			vi.useFakeTimers();
			const receivedMessages: AuthSyncMessage[] = [];
			service.messages$.subscribe((msg) => receivedMessages.push(msg));

			const storageEvent = new StorageEvent('storage', {
				key: '@gatuno/auth-sync',
				newValue: 'json-invalido{{{',
				oldValue: null,
			});

			vi.spyOn(console, 'warn').mockReturnValue(undefined);

			// Simula StorageEvent
			storageEventListeners.forEach((listener) => {
				listener(storageEvent);
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(receivedMessages.length).toBe(0);
		});

		it('deve remover listener no ngOnDestroy', () => {
			service.ngOnDestroy();
			expect(removeEventListenerSpy).toHaveBeenCalledWith(
				'storage',
				expect.any(Function),
			);
		});
	});

	describe('em ambiente SSR (server)', () => {
		beforeEach(() => {
			TestBed.configureTestingModule({
				providers: [
					CrossTabSyncService,
					{ provide: PLATFORM_ID, useValue: 'server' },
				],
			});

			service = TestBed.inject(CrossTabSyncService);
		});

		afterEach(() => {
			service.ngOnDestroy();
		});

		it('deve criar o serviço sem erros', () => {
			expect(service).toBeTruthy();
		});

		it('deve ter isUsingBroadcastChannel como false', () => {
			expect(service.isUsingBroadcastChannel).toBe(false);
		});

		it('não deve lançar erro ao chamar notifyTokenUpdate', () => {
			expect(() => service.notifyTokenUpdate('token')).not.toThrow();
		});

		it('não deve lançar erro ao chamar notifyTokenRemove', () => {
			expect(() => service.notifyTokenRemove()).not.toThrow();
		});
	});

	describe('com BroadcastChannel disponível (comportamento real)', () => {
		// Testes usando o BroadcastChannel real do navegador
		// Estes testes verificam a integração real quando disponível

		beforeEach((context) => {
			// Usa o BroadcastChannel real se disponível
			if (typeof BroadcastChannel === 'undefined') {
				context.skip('BroadcastChannel não disponível neste ambiente');
			}

			TestBed.configureTestingModule({
				providers: [
					CrossTabSyncService,
					{ provide: PLATFORM_ID, useValue: 'browser' },
				],
			});

			service = TestBed.inject(CrossTabSyncService);
		});

		afterEach(() => {
			if (service) {
				service.ngOnDestroy();
			}
		});

		it('deve usar BroadcastChannel quando disponível', () => {
			expect(service.isUsingBroadcastChannel).toBe(true);
		});

		it('deve criar o serviço sem erros', () => {
			expect(service).toBeTruthy();
		});

		it('não deve lançar erro ao chamar notifyTokenUpdate', () => {
			expect(() => service.notifyTokenUpdate('token')).not.toThrow();
		});

		it('não deve lançar erro ao chamar notifyTokenRemove', () => {
			expect(() => service.notifyTokenRemove()).not.toThrow();
		});
	});
});
