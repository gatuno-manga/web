import { Type } from '@angular/core';

export type NotificationType = 'success' | 'error' | 'info' | 'warning';

interface NotificationBase {
	type: NotificationType;
	component?: Type<unknown>;
	componentData?: Record<string, unknown>;
	useBackdrop?: boolean;
	backdropOpacity?: number;
	size?: 'small' | 'medium' | 'large' | 'extra-large' | 'full';
}

export interface ModalButton {
	label: string;
	callback?: () => void;
	type?: 'primary' | 'secondary' | 'danger';
}

export interface ModalNotification extends NotificationBase {
	title: string;
	description: string;
	buttons: ModalButton[];
	closeButton?: boolean;
}

interface NotificationText extends NotificationBase {
	message: string;
	image?: string;
	link?: string;
}

export interface ToastNotification extends NotificationText {
	id: string;
	title?: string;
	timeout: number;
}

export interface Notification extends NotificationText {}

export interface HistoryNotification {
	id: string;
	title: string;
	message: string;
	read: boolean;
	createdAt: Date;
	type: NotificationType;
}
