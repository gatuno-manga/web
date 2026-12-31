/* eslint-disable no-undef */
importScripts('./ngsw-worker.js');

const DB_NAME = 'gatuno_db';
const PROGRESS_STORE = 'reading_progress';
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
		const items = await getSyncQueue(db);
		let failed = 0;

		for (const item of items.filter(canSend)) {
			try {
				const status = await syncItem(db, item);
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
	const row = await getProgress(db, item);
	if (row && (row.syncedAt || row.refused)) return undefined;

	const sent = row
		? { ...item, ...row, timestamp: row.updatedAt.getTime() }
		: item;
	const response = await sendProgress(sent);
	if (response.ok) {
		const { data } = await response.json();
		await storeAccepted(db, sent, data);
	}
	return response.status;
}

function getProgress(db, item) {
	return new Promise((resolve, reject) => {
		const request = db
			.transaction([PROGRESS_STORE], 'readonly')
			.objectStore(PROGRESS_STORE)
			.get(progressKey(item));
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
function storeAccepted(db, sent, serverRow) {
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
			const isSent =
				!local ||
				(local.pageIndex === sent.pageIndex &&
					local.updatedAt.getTime() === sent.timestamp);
			if (isSent) {
				const serverDate = new Date(serverRow.updatedAt);
				rows.put({
					id,
					userId: sent.userId,
					chapterId: sent.chapterId,
					bookId: serverRow.bookId,
					pageIndex: serverRow.pageIndex,
					updatedAt: serverDate,
					syncedAt: serverDate,
				});
			}
			if (
				(isSent || local.syncedAt) &&
				queued.result?.userId === sent.userId
			) {
				queue.delete(sent.chapterId);
			}
		};
	});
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

function sendProgress(item) {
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
		}),
	});
}
