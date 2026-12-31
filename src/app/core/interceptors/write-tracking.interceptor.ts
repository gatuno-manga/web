import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { OngoingWorkService } from '@core/services/browser/ongoing-work.service';
import { finalize } from 'rxjs';

/** Um envio continua depois de trocar de página, mas não sobrevive a uma carga completa. */
export const writeTrackingInterceptor: HttpInterceptorFn = (request, next) => {
	if (request.method === 'GET') return next(request);

	return next(request).pipe(finalize(inject(OngoingWorkService).start()));
};
