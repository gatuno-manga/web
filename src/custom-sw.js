/* eslint-disable no-undef */
importScripts('./ngsw-worker.js');

const DB_NAME = 'gatuno_db';
const PROGRESS_STORE = 'reading_progress';
const STAMP_STORE = 'progress_stamps';
const SYNC_STORE = 'sync_queue';
const SYNC_TAG = 'sync-reading-progress';
const PAGE_ANSWER_LIMIT_MS = 30_000;

self.addEventListener('sync', (event) => {
	if (event.tag === SYNC_TAG) {
		console.log(`[SW] Background Sync triggered: ${SYNC_TAG}`);
		event.waitUntil(syncReadingProgress());
	}
});

// O servidor troca o refresh token a cada uso e trata um segundo uso como roubo.
// Por isso o worker nunca renova a sessão: a página aberta faz o envio, e sem
// página só vai o que ainda tem token válido. O resto espera o site abrir.
async function syncReadingProgress() {
	await askPageToSync();

	const db = await openDatabase();
	try {
		// Só a página cria os stores; até ela abrir nesta versão, falta este.
		if (!db.objectStoreNames.contains(STAMP_STORE)) return;

		const items = await getSyncQueue(db);
		let failed = 0;

		for (const item of items.filter(canSend)) {
			try {
				// A mesma trava da página: cada envio de um capítulo parte da
				// resposta do anterior.
				const status = await navigator.locks.request(
					`gatuno-progress-${progressKey(item)}`,
					() => syncItem(db, item),
				);
				if (status === 429 || status >= 500) failed++;
				if (status === 429) break;
			} catch (err) {
				failed++;
				console.error(
					`[SW] Failed to sync chapter ${item.chapterId}:`,
					err,
				);
			}
		}

		// Uma rejeição faz o navegador tentar de novo mais tarde.
		if (failed > 0) throw new Error(`${failed} items not synced`);
	} finally {
		db.close();
	}
}

async function askPageToSync() {
	const pages = await self.clients.matchAll({
		type: 'window',
		includeUncontrolled: true,
	});
	const page =
		pages.find((client) => client.visibilityState === 'visible') ??
		pages[0];
	if (!page) return;

	await new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		// Uma aba congelada pelo sistema não responde.
		const limit = setTimeout(resolve, PAGE_ANSWER_LIMIT_MS);
		port1.onmessage = () => {
			clearTimeout(limit);
			resolve();
		};
		page.postMessage({ type: 'background-sync', tag: SYNC_TAG }, [port2]);
	});
}

// Como em ReadingProgressService.getUnsentProgress, vale o progresso gravado; a
// fila só diz com que token e para onde enviar.
async function syncItem(db, item) {
	const row = await getRecord(db, PROGRESS_STORE, progressKey(item));
	if (row && (row.syncedAt || row.refused)) return undefined;

	const sent = row
		? { ...item, ...row, timestamp: row.updatedAt.getTime() }
		: item;
	const stamp = await getRecord(db, STAMP_STORE, progressKey(item));
	const unansweredPages = row?.unansweredPages ?? [];
	await updateIfCurrent(db, sent, (local) => ({
		...local,
		unansweredPages: withPage(unansweredPages, sent.pageIndex),
	}));

	let response = await sendProgress(sent, stamp?.updatedAt);
	let data = await readServerRow(response);
	// No conflito vale a linha do servidor, que vem junto: quem estava lendo já
	// saiu, e repetir o envio passaria por cima do outro aparelho. A não ser que
	// ela seja um envio anterior daqui, cuja resposta se perdeu.
	if (
		response.status === 409 &&
		data &&
		!data.deleted &&
		unansweredPages.includes(data.pageIndex)
	) {
		if (!(await storeStamp(db, sent, data))) return response.status;
		response = await sendProgress(sent, data.updatedAt);
		data = await readServerRow(response);
	}

	if (data) await storeAnswer(db, sent, data, response.ok);
	// O capítulo já não existe.
	if (response.status === 404) await updateIfCurrent(db, sent, () => null);
	return response.status;
}

async function readServerRow(response) {
	if (!response.ok && response.status !== 409) return undefined;
	return (await response.json()).data;
}

function isSameVersion(local, sent) {
	return (
		local.pageIndex === sent.pageIndex &&
		local.updatedAt.getTime() === sent.timestamp
	);
}

// Só altera o progresso que está sendo enviado; `null` o descarta, com a fila.
function updateIfCurrent(db, sent, update) {
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(
			[PROGRESS_STORE, SYNC_STORE],
			'readwrite',
		);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);

		const id = progressKey(sent);
		const rows = transaction.objectStore(PROGRESS_STORE);
		const queue = transaction.objectStore(SYNC_STORE);
		const row = rows.get(id);
		const queued = queue.get(sent.chapterId);
		queued.onsuccess = () => {
			const local = row.result;
			if (local && !isSameVersion(local, sent)) return;
			const updated = update(local);
			if (updated && local) rows.put(updated);
			if (updated) return;
			rows.delete(id);
			if (queued.result?.userId === sent.userId) {
				queue.delete(sent.chapterId);
			}
		};
	});
}

// Como em ReadingProgressService.storeStamp: uma página virada daqui em diante já
// parte desta versão. Devolve se o progresso gravado ainda é o que foi enviado.
function storeStamp(db, sent, serverRow) {
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(
			[PROGRESS_STORE, STAMP_STORE],
			'readwrite',
		);
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);

		const id = progressKey(sent);
		const updatedAt = new Date(serverRow.updatedAt);
		const stamps = transaction.objectStore(STAMP_STORE);
		const rows = transaction.objectStore(PROGRESS_STORE);
		const row = rows.get(id);
		const stored = stamps.get(id);
		stored.onsuccess = () => {
			const local = row.result;
			if (!local?.syncedAt && !(stored.result?.updatedAt > updatedAt)) {
				stamps.put({ id, updatedAt });
				if (local) {
					rows.put({
						...local,
						unansweredPages: notesAfterAnswer(
							local,
							sent.pageIndex,
						),
					});
				}
			}
			transaction.oncomplete = () =>
				resolve(!local || isSameVersion(local, sent));
		};
	});
}

function getRecord(db, storeName, id) {
	return new Promise((resolve, reject) => {
		const request = db
			.transaction([storeName], 'readonly')
			.objectStore(storeName)
			.get(id);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => resolve(request.result);
	});
}

function progressKey(item) {
	return `${item.userId}_${item.chapterId}`;
}

function openDatabase() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME);
		request.onerror = () => reject(request.error);
		request.onsuccess = () => resolve(request.result);
	});
}

function getSyncQueue(db) {
	return new Promise((resolve, reject) => {
		const transaction = db.transaction([SYNC_STORE], 'readonly');
		const store = transaction.objectStore(SYNC_STORE);
		const request = store.getAll();
		request.onerror = () => reject(request.error);
		request.onsuccess = () => resolve(request.result);
	});
}

// Espelha ReadingProgressService.storeServerProgress: o que mudou durante o envio
// continua pendente.
function storeAnswer(db, sent, serverRow, isAccepted) {
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(
			[PROGRESS_STORE, STAMP_STORE, SYNC_STORE],
			'readwrite',
		);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);

		const id = progressKey(sent);
		const serverDate = new Date(serverRow.updatedAt);

		const rows = transaction.objectStore(PROGRESS_STORE);
		const stamps = transaction.objectStore(STAMP_STORE);
		const queue = transaction.objectStore(SYNC_STORE);
		const row = rows.get(id);
		const stored = stamps.get(id);
		const queued = queue.get(sent.chapterId);
		queued.onsuccess = () => {
			const local = row.result;
			// Uma página aberta pode ter recebido uma versão mais nova.
			const isStale = stored.result?.updatedAt > serverDate;
			const isKept = isStale || isUnsentMeanwhile(local, sent);
			if (!isStale && (!isKept || isAccepted)) {
				stamps.put({ id, updatedAt: serverDate });
			}
			if (!isKept && serverRow.deleted) {
				rows.delete(id);
			} else if (!isKept) {
				rows.put({
					id,
					userId: sent.userId,
					chapterId: sent.chapterId,
					bookId: serverRow.bookId,
					pageIndex: serverRow.pageIndex,
					updatedAt: serverDate,
					syncedAt: serverDate,
				});
			} else if (!isStale && isAccepted) {
				rows.put({
					...local,
					unansweredPages: notesAfterAnswer(local, sent.pageIndex),
				});
			}
			if (
				(!isKept || local?.syncedAt) &&
				queued.result?.userId === sent.userId
			) {
				queue.delete(sent.chapterId);
			}
		};
	});
}

// Uma página virada durante o envio, que ainda espera o seu.
function isUnsentMeanwhile(local, sent) {
	return local && !local.syncedAt && !isSameVersion(local, sent);
}

// Como em ReadingProgressService.asBasedOnServer.
function notesAfterAnswer(local, answeredPage) {
	const pages = local.unansweredPages ?? [];
	return withPage(
		pages.slice(pages.indexOf(answeredPage) + 1),
		local.pageIndex,
	);
}

// Como em ReadingProgressService.withPage.
function withPage(pages, pageIndex) {
	const last = pages.lastIndexOf(pageIndex);
	if (last >= 0 && last === pages.length - 1) return pages;
	const isRepeated = pages.indexOf(pageIndex) !== last;
	return [
		...pages.filter((_, index) => !isRepeated || index !== last),
		pageIndex,
	];
}

function canSend(item) {
	return Boolean(item.url && item.userId) && isTokenOf(item);
}

function isTokenOf({ userId, accessToken }) {
	try {
		const payload = accessToken.split('.')[1];
		const { sub, exp } = JSON.parse(
			atob(payload.replace(/-/g, '+').replace(/_/g, '/')),
		);
		return sub === userId && exp * 1000 > Date.now();
	} catch {
		return false;
	}
}

function sendProgress(item, baseUpdatedAt) {
	const headers = {
		'Content-Type': 'application/json',
		Authorization: `Bearer ${item.accessToken}`,
	};
	if (item.csrfToken) headers['x-csrf-token'] = item.csrfToken;

	return fetch(item.url, {
		method: 'POST',
		headers,
		body: JSON.stringify({
			chapterId: item.chapterId,
			bookId: item.bookId,
			pageIndex: item.pageIndex,
			totalPages: item.totalPages,
			completed: item.completed,
			baseUpdatedAt,
		}),
	});
}
