import { Pipe, PipeTransform } from '@angular/core';

const QUEUE_LABELS: Record<string, string> = {
	'book-update-queue': 'Atualização de livros',
	'chapter-scraping': 'Scraping de capítulos',
	'cover-image-queue': 'Imagens de capa',
	'fix-chapter-queue': 'Correção de capítulos',
	'text-processing-queue': 'Processamento de textos',
};

@Pipe({
	name: 'queueLabel',
	standalone: true,
})
export class QueueLabelPipe implements PipeTransform {
	transform(name: string): string {
		return QUEUE_LABELS[name] ?? name;
	}
}
