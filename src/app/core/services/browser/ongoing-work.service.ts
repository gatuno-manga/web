import { Injectable } from '@angular/core';

/** Trabalhos em segundo plano que uma carga completa da página interromperia. */
@Injectable({
	providedIn: 'root',
})
export class OngoingWorkService {
	private running = 0;

	isWorking(): boolean {
		return this.running > 0;
	}

	/** Devolve a função que marca o fim do trabalho. */
	start(): () => void {
		this.running++;
		return () => {
			this.running--;
		};
	}

	async track<T>(work: () => Promise<T>): Promise<T> {
		const finish = this.start();
		try {
			return await work();
		} finally {
			finish();
		}
	}
}
